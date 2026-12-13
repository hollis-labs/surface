// Package wardentoken mints short-lived bearer tokens for one audience from a Warden parent
// credential kept in a file, and hands them to HTTP clients.
//
// Warden's parent credentials are rotate-on-use: every mint answers a new parent, and
// presenting a parent that was already spent revokes the whole family. This package follows
// Warden's mint-retry contract (the warden repository's docs/mint-retry-contract.md; its Go
// client.Minter is the reference implementation):
//   - It holds an exclusive lock on <file>.lock around read, mint and save, so two processes (or
//     two apps) sharing one parent file never present the same parent. Waiting for the lock ends
//     with the caller's context, before anything is written or sent.
//   - Before it sends a parent it durably writes <file>.inflight: Warden's JSON marker, naming a
//     fingerprint of the parent and a fresh random mint id, which goes with the refresh.
//   - It saves the new parent (temp file, fsync, rename, mode 0600) before the token is used, then
//     removes the marker. A definite refusal on a first attempt removes it too.
//   - When the answer is lost (a 5xx, a cut connection, a timeout, a failed save) the marker
//     stays, and a later mint retries that same rotation with the same parent and mint id: paced
//     (5s doubling to 5m), and only after Warden's discovery document answers and advertises a
//     mint retry window. Warden answers such a retry without revoking the family, so no operator
//     is needed once Warden is reachable again.
//   - Warden refusing the parent itself (invalid_grant) marks the file dead. A dead marker, and a
//     marker without a mint id (written before mint ids, or by another tool), block until an
//     operator installs a new parent.
//
// Tokens are renewed at two thirds of their life. When a renewal fails, the current token is
// used until it expires. Neither the parent, the mint id nor any token is ever logged.
package wardentoken

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// ErrUncertain means an earlier mint's outcome is unknown, so the parent on file may be spent.
// The error is an *UncertainError, which says whether this package retries by itself.
var ErrUncertain = errors.New("wardentoken: an earlier mint's outcome is unknown")

// ErrParentDead means Warden refused the parent on file (spent, revoked, expired, or its
// principal disabled). The error is a *DeadError.
var ErrParentDead = errors.New("wardentoken: Warden refused the parent credential")

// UncertainError says a parent file's last rotation has an unknown outcome. It names files,
// never a credential.
type UncertainError struct {
	CredentialFile, Marker string
	// Cause is why, credential-free ("" when the marker was found on disk).
	Cause string
	// Retrying: the marker carries a mint id, and a mint at or after NextAttempt retries the
	// rotation by itself. False: an operator has to recover the file.
	Retrying    bool
	NextAttempt time.Time
}

func (e *UncertainError) Error() string {
	var b strings.Builder
	b.WriteString("wardentoken: the outcome of the last parent rotation is unknown")
	if e.Cause != "" {
		fmt.Fprintf(&b, " (%s)", e.Cause)
	}
	if e.Retrying {
		b.WriteString("; it is retried by itself with the mint id in " + e.Marker)
		if !e.NextAttempt.IsZero() {
			b.WriteString(" (next attempt at or after " + e.NextAttempt.UTC().Format(time.RFC3339) + ")")
		}
		b.WriteString(". Do not delete the marker: it holds the retry key")
		return b.String()
	}
	fmt.Fprintf(&b, "; the parent in %s may be spent and presenting it again could revoke its family, so minting is stopped. "+
		"Re-enroll and install a new parent in %s (which clears %s), or delete %s only if you verified the request never reached Warden",
		e.CredentialFile, e.CredentialFile, e.Marker, e.Marker)
	return b.String()
}

// Is makes errors.Is(err, ErrUncertain) true.
func (e *UncertainError) Is(target error) bool { return target == ErrUncertain }

// DeadError says Warden refused the parent in a file; no mint presents it again until a new
// parent is installed.
type DeadError struct {
	CredentialFile, Marker string
}

func (e *DeadError) Error() string {
	return fmt.Sprintf("wardentoken: Warden refused the parent credential in %s (spent, revoked, expired or its principal disabled); "+
		"minting is stopped. Re-enroll and install a new parent in %s, which clears %s", e.CredentialFile, e.CredentialFile, e.Marker)
}

// Is makes errors.Is(err, ErrParentDead) true.
func (e *DeadError) Is(target error) bool { return target == ErrParentDead }

// retryAfter is how long a failed mint is not retried.
const retryAfter = time.Minute

// Retry pacing for one marker: after the n-th attempt, wait retryBase * 2^(n-1), at most retryMax.
const (
	retryBase = 5 * time.Second
	retryMax  = 5 * time.Minute
)

// sendTimeout bounds a rotation once its marker is written, when HTTP sets no timeout.
const sendTimeout = 30 * time.Second

// Source mints and caches tokens. The zero value is not usable: set URL, CredentialFile and
// Audience.
type Source struct {
	// URL is Warden's base URL; the token endpoint is <URL>/v1/token and discovery is
	// <URL>/.well-known/oauth-authorization-server.
	URL string
	// CredentialFile holds the parent credential. It is rewritten on every mint.
	CredentialFile string
	// Audience is the token's audience ("llm-gateway").
	Audience string
	// Scopes narrows the token; empty asks for what the grant allows.
	Scopes []string
	// HTTP is the client for Warden; default a 30s-timeout client. It must not retry by itself
	// (that would present a parent twice). Redirects are never followed on the token call.
	HTTP *http.Client
	// Log gets operator messages (never secrets); default slog.Default().
	Log *slog.Logger

	now func() time.Time

	mu       sync.Mutex
	token    string
	issued   time.Time
	expires  time.Time
	failedAt time.Time
	lastErr  error
}

func (s *Source) clock() time.Time {
	if s.now != nil {
		return s.now()
	}
	return time.Now()
}

func (s *Source) log() *slog.Logger {
	if s.Log != nil {
		return s.Log
	}
	return slog.Default()
}

// Token answers a valid token, minting one when there is none or the current one is past two
// thirds of its life. Callers are serialized, so concurrent callers share one mint.
func (s *Source) Token(ctx context.Context) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.clock()
	if s.token != "" && now.Before(s.issued.Add(s.expires.Sub(s.issued)*2/3)) {
		return s.token, nil
	}
	if !s.failedAt.IsZero() && now.Sub(s.failedAt) < retryAfter {
		if s.token != "" && now.Before(s.expires) {
			return s.token, nil
		}
		return "", s.lastErr
	}
	tok, exp, err := s.mint(ctx)
	if err != nil {
		s.failedAt, s.lastErr = now, err
		if s.token != "" && now.Before(s.expires) {
			s.log().Warn("wardentoken: renewal failed; using the current token until it expires", "audience", s.Audience, "expires", s.expires, "err", err)
			return s.token, nil
		}
		s.log().Error("wardentoken: no token", "audience", s.Audience, "err", err)
		return "", err
	}
	s.token, s.issued, s.expires, s.failedAt, s.lastErr = tok, now, exp, time.Time{}, nil
	return tok, nil
}

type answer struct {
	AccessToken  string    `json:"access_token"`
	ExpiresAt    time.Time `json:"expires_at"`
	TTL          int       `json:"ttl_seconds"`
	RefreshToken string    `json:"refresh_token"`
}

// marker is the in-flight marker, Warden's format: no credential, only a fingerprint of the
// parent that was presented, and the mint id (the parent's trust level: never logged).
type marker struct {
	Version       int       `json:"version"`
	State         string    `json:"state,omitempty"` // inflight (outcome unknown) or dead (Warden refused the parent)
	StartedAt     time.Time `json:"started_at"`
	Audience      string    `json:"audience,omitempty"`
	Parent        string    `json:"parent_fingerprint"`
	PID           int       `json:"pid"`
	MintID        string    `json:"mint_id,omitempty"`
	Attempts      int       `json:"attempts,omitempty"`
	LastAttemptAt time.Time `json:"last_attempt_at,omitzero"`
}

const (
	markerVersion = 1
	stateInflight = "inflight"
	stateDead     = "dead"
	mintIDPrefix  = "wdn_m_"
)

var (
	fingerprintRe = regexp.MustCompile(`^sha256:[0-9a-f]{16}$`)
	mintIDRe      = regexp.MustCompile(`^[A-Za-z0-9_-]{22,128}$`)
)

// fingerprint is not a credential: 64 bits of the parent's SHA-256, enough to notice it was replaced.
func fingerprint(parent string) string {
	sum := sha256.Sum256([]byte(parent))
	return "sha256:" + hex.EncodeToString(sum[:8])
}

// newMintID is a fresh mint id: the prefix and 256 random bits, base64url.
func newMintID() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return mintIDPrefix + base64.RawURLEncoding.EncodeToString(b), nil
}

func retryDelay(attempts int) time.Duration {
	d := retryBase
	for i := 1; i < attempts && d < retryMax; i++ {
		d *= 2
	}
	return min(d, retryMax)
}

// nextAttempt is when a retry of mk may go out. A clock that went backwards never pushes it
// past retryMax from now.
func nextAttempt(mk *marker, now time.Time) time.Time {
	last := mk.LastAttemptAt
	if last.IsZero() {
		last = mk.StartedAt
	}
	next := last.Add(retryDelay(max(mk.Attempts, 1)))
	if next.After(now.Add(retryMax)) {
		next = now.Add(retryMax)
	}
	return next
}

func writeMarker(path string, mk marker) error {
	b, err := json.Marshal(mk)
	if err != nil {
		return err
	}
	return writeFile(path, append(b, '\n'))
}

// checkMarker fails fast while a marker covers the parent in the file, except for a retry: an
// in-flight marker in Warden's format naming this parent and carrying a mint id is returned for
// mint to retry. A marker in that format naming ANOTHER parent is stale (an operator installed
// a new parent) and removed. Anything else blocks: a dead marker, one without a mint id, or one
// in another format (Surface's markers from before mint ids were a bare timestamp).
func (s *Source) checkMarker(mark, parent string) (*marker, error) {
	raw, err := os.ReadFile(mark) //nolint:gosec // G304: beside the configured parent file
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("wardentoken: read the in-flight marker: %w", err)
	}
	var mk marker
	own := json.Unmarshal(raw, &mk) == nil && mk.Version == markerVersion && fingerprintRe.MatchString(mk.Parent) &&
		(mk.State == stateInflight || mk.State == stateDead || mk.State == "")
	switch {
	case own && mk.Parent != fingerprint(parent):
		if err := removeFile(mark); err != nil {
			return nil, fmt.Errorf("wardentoken: remove the stale in-flight marker: %w", err)
		}
		s.log().Info("wardentoken: the parent credential was replaced since the last mint; cleared its marker", "marker", mark)
		return nil, nil
	case own && mk.State == stateDead:
		return nil, &DeadError{CredentialFile: s.CredentialFile, Marker: mark}
	case own && mintIDRe.MatchString(mk.MintID):
		return &mk, nil
	}
	s.log().Error("wardentoken: refusing to mint: an earlier mint's outcome is unknown and its marker carries no retry key, so the parent may be spent and presenting it again could revoke the credential family. Re-enroll and install a new parent.", "marker", mark)
	return nil, &UncertainError{CredentialFile: s.CredentialFile, Marker: mark}
}

// probe asks Warden's discovery document whether it is up and answers mint retries, before a
// retry presents the parent. It sends no credential. A cause of "" means go ahead; anything else
// is the credential-free reason not to, and retrying says whether a later attempt can still
// settle it without an operator (false: this Warden does not answer retries; it keeps being
// probed, paced, in case it is upgraded).
func (s *Source) probe(ctx context.Context, hc *http.Client) (cause string, retrying bool) {
	pctx, cancel := context.WithTimeout(ctx, s.sendTimeout())
	defer cancel()
	req, err := http.NewRequestWithContext(pctx, http.MethodGet, strings.TrimRight(s.URL, "/")+"/.well-known/oauth-authorization-server", nil) //nolint:gosec // G704: the operator's configured Warden URL
	if err != nil {
		return "Warden's discovery URL is invalid", false
	}
	req.Header.Set("Accept", "application/json")
	res, err := hc.Do(req) //nolint:gosec // G704: the operator's configured Warden URL
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err // never echo the URL
		}
		return "Warden is not answering yet: " + err.Error(), true
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return fmt.Sprintf("Warden is not answering yet: discovery answered %d", res.StatusCode), true
	}
	var md struct {
		Window int64 `json:"mint_retry_window_seconds"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&md); err != nil {
		return "Warden's discovery document is unreadable", true
	}
	if md.Window <= 0 {
		return "this Warden does not answer mint retries (it predates them, or they are turned off)", false
	}
	return "", true
}

func (s *Source) httpClient() *http.Client {
	if s.HTTP != nil {
		return s.HTTP
	}
	return &http.Client{Timeout: sendTimeout}
}

func (s *Source) sendTimeout() time.Duration {
	if s.HTTP != nil && s.HTTP.Timeout > 0 {
		return s.HTTP.Timeout
	}
	return sendTimeout
}

// wardenRefusals are the OAuth error codes Warden's /v1/token answers when it refused before
// rotating. Any other 4xx (a proxy's) proves nothing.
var wardenRefusals = map[string]bool{"invalid_grant": true, "invalid_scope": true, "invalid_request": true, "unsupported_grant_type": true}

func (s *Source) mint(ctx context.Context) (string, time.Time, error) {
	if err := ctx.Err(); err != nil {
		return "", time.Time{}, fmt.Errorf("wardentoken: mint not started: %w", err)
	}
	unlock, err := lockFile(ctx, s.CredentialFile+".lock")
	if err != nil {
		return "", time.Time{}, fmt.Errorf("wardentoken: lock the parent credential (nothing was sent): %w", err)
	}
	defer unlock()
	mark := s.CredentialFile + ".inflight"
	raw, err := os.ReadFile(s.CredentialFile)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("wardentoken: read the parent credential: %w", err)
	}
	parent := strings.TrimSpace(string(raw))
	if parent == "" {
		return "", time.Time{}, errors.New("wardentoken: the parent credential file is empty")
	}
	retry, err := s.checkMarker(mark, parent)
	if err != nil {
		return "", time.Time{}, err
	}
	if err = ctx.Err(); err != nil {
		return "", time.Time{}, fmt.Errorf("wardentoken: mint not started: %w", err)
	}
	hc := *s.httpClient()
	hc.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	now := s.clock().UTC()
	mk := marker{Version: markerVersion, State: stateInflight, StartedAt: now, Audience: s.Audience, Parent: fingerprint(parent),
		PID: os.Getpid(), Attempts: 1, LastAttemptAt: now}
	if retry != nil {
		mk.StartedAt, mk.MintID, mk.Attempts = retry.StartedAt, retry.MintID, retry.Attempts+1
		if next := nextAttempt(retry, now); now.Before(next) {
			// Paced: nothing is sent, nothing is written.
			return "", time.Time{}, &UncertainError{CredentialFile: s.CredentialFile, Marker: mark, Retrying: true, NextAttempt: next,
				Cause: fmt.Sprintf("waiting to retry it, attempt %d", mk.Attempts)}
		}
		if cause, retrying := s.probe(ctx, &hc); cause != "" {
			if err = ctx.Err(); err != nil {
				return "", time.Time{}, fmt.Errorf("wardentoken: mint not started: %w", err)
			}
			// Not sent. Count the attempt so the pacing backs off.
			if werr := writeMarker(mark, mk); werr != nil {
				return "", time.Time{}, fmt.Errorf("wardentoken: update the in-flight marker (nothing was sent): %w", werr)
			}
			return "", time.Time{}, &UncertainError{CredentialFile: s.CredentialFile, Marker: mark, Retrying: retrying,
				NextAttempt: nextAttempt(&mk, now), Cause: cause}
		}
	} else if mk.MintID, err = newMintID(); err != nil {
		return "", time.Time{}, fmt.Errorf("wardentoken: mint id (nothing was sent): %w", err)
	}
	if err = writeMarker(mark, mk); err != nil {
		return "", time.Time{}, fmt.Errorf("wardentoken: write the in-flight marker (nothing was sent): %w", err)
	}
	secrets := []string{parent, mk.MintID}
	uncertain := func(cause string) error {
		cause = redact(cause, secrets...)
		e := &UncertainError{CredentialFile: s.CredentialFile, Marker: mark, Retrying: true, NextAttempt: nextAttempt(&mk, now), Cause: cause}
		if retry == nil {
			s.log().Error("wardentoken: the mint's outcome is unknown; minting waits until a retry of the same rotation settles it, which needs no operator once Warden answers",
				"audience", s.Audience, "marker", mark, "cause", cause, "next_attempt", e.NextAttempt)
		} else {
			s.log().Warn("wardentoken: retrying a mint with an unknown outcome did not settle it; it will be retried",
				"audience", s.Audience, "marker", mark, "attempt", mk.Attempts, "cause", cause, "next_attempt", e.NextAttempt)
		}
		return e
	}

	form := url.Values{"grant_type": {"refresh_token"}, "refresh_token": {parent}, "mint_id": {mk.MintID}}
	if s.Audience != "" {
		form.Set("audience", s.Audience)
	}
	if len(s.Scopes) > 0 {
		form.Set("scope", strings.Join(s.Scopes, " "))
	}
	// From here the caller's cancellation no longer applies: the rotation runs to its own deadline
	// and is saved either way, so a caller giving up does not leave the outcome unknown.
	sctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), s.sendTimeout())
	defer cancel()
	req, err := http.NewRequestWithContext(sctx, http.MethodPost, strings.TrimRight(s.URL, "/")+"/v1/token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", time.Time{}, s.definite(mark, retry != nil, uncertain, errors.New("wardentoken: mint: invalid Warden URL"))
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	res, err := hc.Do(req)
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err // never echo the URL
		}
		if notSent(err) {
			return "", time.Time{}, s.definite(mark, retry != nil, uncertain, fmt.Errorf("wardentoken: mint: %s", redact(err.Error(), secrets...)))
		}
		return "", time.Time{}, uncertain("mint: " + err.Error())
	}
	defer func() { _ = res.Body.Close() }()
	body, rerr := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode != http.StatusOK {
		code := oauthCode(body)
		switch {
		case res.StatusCode == http.StatusBadRequest && code == "invalid_grant":
			// Warden refused the parent itself: it will never work again.
			if werr := writeMarker(mark, marker{Version: markerVersion, State: stateDead, StartedAt: mk.StartedAt, Audience: s.Audience,
				Parent: fingerprint(parent), PID: os.Getpid()}); werr != nil {
				return "", time.Time{}, uncertain("Warden refused the parent but the marker could not be updated: " + werr.Error())
			}
			s.log().Error("wardentoken: Warden refused the parent credential; minting is stopped until a new parent is installed", "audience", s.Audience, "marker", mark)
			return "", time.Time{}, &DeadError{CredentialFile: s.CredentialFile, Marker: mark}
		case res.StatusCode >= 300 && res.StatusCode < 400, res.StatusCode >= 400 && res.StatusCode < 500 && wardenRefusals[code]:
			// Warden refused before rotating (redirects are never followed, so a 3xx went nowhere).
			return "", time.Time{}, s.definite(mark, retry != nil, uncertain, fmt.Errorf("wardentoken: mint: Warden answered %d: %s", res.StatusCode, errorCode(body)))
		}
		return "", time.Time{}, uncertain(fmt.Sprintf("Warden answered %d: %s", res.StatusCode, errorCode(body)))
	}
	if rerr != nil {
		return "", time.Time{}, uncertain("the answer was cut off")
	}
	var a answer
	if err := json.Unmarshal(body, &a); err != nil || a.AccessToken == "" || a.RefreshToken == "" {
		return "", time.Time{}, uncertain("the answer has no token or no next parent credential")
	}
	if err := saveParent(s.CredentialFile, []byte(a.RefreshToken+"\n")); err != nil {
		// The old parent is spent and the new one is not saved: the marker stays, and a retry
		// with the same mint id recovers while the lost successor is unused.
		return "", time.Time{}, uncertain("the rotated parent credential could not be saved: " + redact(err.Error(), a.RefreshToken))
	}
	if err := removeFile(mark); err != nil {
		// The successor is installed: the next mint sees a new fingerprint and clears the marker.
		s.log().Warn("wardentoken: could not remove the in-flight marker after a successful mint", "marker", mark, "err", err)
	}
	if retry != nil {
		s.log().Info("wardentoken: a mint with an unknown outcome was retried and settled; minting resumes", "audience", s.Audience, "attempt", mk.Attempts)
	}
	exp := a.ExpiresAt
	if exp.IsZero() && a.TTL > 0 {
		exp = s.clock().Add(time.Duration(a.TTL) * time.Second)
	}
	if exp.IsZero() {
		exp = s.clock().Add(time.Hour)
	}
	s.log().Info("wardentoken: minted", "audience", s.Audience, "expires", exp)
	return a.AccessToken, exp, nil
}

// definite handles a refusal that certainly did not rotate the parent. On a first attempt the
// parent is unspent, so the marker goes. On a retry the first attempt's outcome is still
// unknown, so the marker and its mint id stay.
func (s *Source) definite(mark string, retrying bool, uncertain func(string) error, err error) error {
	if retrying {
		return uncertain("the retry was refused before rotating: " + err.Error())
	}
	if rerr := removeFile(mark); rerr != nil {
		return uncertain("the refusal was definite but the marker could not be removed: " + rerr.Error())
	}
	return err
}

// oauthCode is the exact error code of a Warden answer: {"error":"…"}, {"error":{"code":"…"}}
// or {"code":"…"}; "" when there is none.
func oauthCode(body []byte) string {
	var e struct {
		Error any    `json:"error"`
		Code  string `json:"code"`
	}
	if json.Unmarshal(body, &e) != nil {
		return ""
	}
	switch v := e.Error.(type) {
	case string:
		return v
	case map[string]any:
		if c, ok := v["code"].(string); ok {
			return c
		}
	}
	return e.Code
}

// notSent: the request certainly did not reach Warden (it could not be dialed, or TLS refused it).
func notSent(err error) bool {
	var op *net.OpError
	if errors.As(err, &op) && op.Op == "dial" {
		return true
	}
	var dns *net.DNSError
	if errors.As(err, &dns) {
		return true
	}
	// A refused TLS certificate: the request body was never written.
	var unk x509.UnknownAuthorityError
	var host x509.HostnameError
	var inv x509.CertificateInvalidError
	var cv *tls.CertificateVerificationError
	return errors.As(err, &unk) || errors.As(err, &host) || errors.As(err, &inv) || errors.As(err, &cv)
}

// redact removes secrets, and anything that looks like a Warden credential or mint id, from msg.
func redact(msg string, secrets ...string) string {
	for _, s := range secrets {
		if s != "" {
			msg = strings.ReplaceAll(msg, s, "[redacted]")
		}
	}
	for _, prefix := range []string{"wdn_p_", "wdn_e_", "wdn_d_", mintIDPrefix} {
		for i := strings.Index(msg, prefix); i >= 0; i = strings.Index(msg, prefix) {
			j := i + len(prefix)
			for j < len(msg) && (msg[j] == '-' || msg[j] == '_' || msg[j] >= '0' && msg[j] <= '9' || msg[j] >= 'a' && msg[j] <= 'z' || msg[j] >= 'A' && msg[j] <= 'Z') {
				j++
			}
			msg = msg[:i] + "[redacted]" + msg[j:]
		}
	}
	return msg
}

// errorCode keeps only Warden's error code, never echoing a body that might carry a secret.
func errorCode(body []byte) string {
	var e struct {
		Error string `json:"error"`
		Code  string `json:"code"`
	}
	_ = json.Unmarshal(body, &e)
	switch {
	case e.Code != "":
		return e.Code
	case e.Error != "" && len(e.Error) < 64 && !strings.ContainsAny(e.Error, " ."):
		return e.Error
	}
	return "(no code)"
}

// saveParent stores a successor parent; tests replace it to simulate a crash before the save.
var saveParent = writeFile

// writeFile replaces path atomically with mode 0600: temp file, fsync, rename, fsync dir.
func writeFile(path string, data []byte) error {
	dir := filepath.Dir(path)
	b := make([]byte, 6)
	if _, err := rand.Read(b); err != nil {
		return err
	}
	tmp := filepath.Join(dir, "."+filepath.Base(path)+".tmp-"+hex.EncodeToString(b))
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600) //nolint:gosec // G304: beside the operator's configured file
	if err != nil {
		return err
	}
	if _, err = f.Write(data); err == nil {
		err = f.Sync()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Rename(tmp, path)
	}
	if err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return syncDir(dir)
}

// removeFile removes path (absent is fine) and fsyncs its directory.
func removeFile(path string) error {
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) { //nolint:gosec // G703: the marker beside the configured parent file
		return err
	}
	return syncDir(filepath.Dir(path))
}

func syncDir(dir string) error {
	d, err := os.Open(dir) //nolint:gosec // G304: the configured file's directory
	if err != nil {
		return err
	}
	err = d.Sync()
	if cerr := d.Close(); err == nil {
		err = cerr
	}
	return err
}

// Transport sets each request's bearer token from a Source.
type Transport struct {
	Source *Source
	Base   http.RoundTripper
}

// RoundTrip implements http.RoundTripper.
func (t *Transport) RoundTrip(req *http.Request) (*http.Response, error) {
	tok, err := t.Source.Token(req.Context())
	if err != nil {
		if req.Body != nil {
			_ = req.Body.Close()
		}
		return nil, err
	}
	r := req.Clone(req.Context())
	r.Header.Set("Authorization", "Bearer "+tok)
	base := t.Base
	if base == nil {
		base = http.DefaultTransport
	}
	return base.RoundTrip(r)
}
