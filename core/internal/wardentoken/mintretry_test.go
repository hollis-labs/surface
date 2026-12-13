package wardentoken

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// proxy stands in front of the fake Warden, as Caddy does. Modes: "" forwards; "down" answers
// 502 without reaching Warden (Warden restarting); "drop" forwards the token call, so Warden
// commits, then answers 502 instead of Warden's 200 (the answer is lost).
type proxy struct {
	mode    atomic.Value
	reached atomic.Int32 // requests forwarded to Warden
}

func setupProxied(t *testing.T) (*fakeWarden, *proxy, *Source, *bytes.Buffer, *time.Time) {
	t.Helper()
	f, s, buf, now := setup(t)
	target, err := url.Parse(s.URL)
	if err != nil {
		t.Fatal(err)
	}
	p := &proxy{}
	p.mode.Store("")
	rp := httputil.NewSingleHostReverseProxy(target)
	rp.ErrorLog = nil
	rp.ModifyResponse = func(res *http.Response) error {
		if p.mode.Load() == "drop" && res.Request.URL.Path == "/v1/token" {
			return errors.New("answer lost")
		}
		return nil
	}
	rp.ErrorHandler = func(w http.ResponseWriter, _ *http.Request, _ error) { w.WriteHeader(http.StatusBadGateway) }
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if p.mode.Load() == "down" {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		p.reached.Add(1)
		rp.ServeHTTP(w, r)
	}))
	t.Cleanup(srv.Close)
	s.URL = srv.URL
	return f, p, s, buf, now
}

// Done-check 1: the proxy answers 502 and Warden is never reached. The marker keeps the mint
// id, and a later mint retries that rotation by itself and succeeds: no operator.
func TestLostRequestRecoversWithoutOperator(t *testing.T) {
	f, p, s, buf, now := setupProxied(t)
	p.mode.Store("down")
	_, err := s.Token(t.Context())
	var ue *UncertainError
	if !errors.As(err, &ue) || !ue.Retrying || !errors.Is(err, ErrUncertain) {
		t.Fatalf("want a retrying UncertainError, got %v", err)
	}
	if p.reached.Load() != 0 || f.calls.Load() != 0 {
		t.Fatal("Warden was reached")
	}
	first := readMarker(t, s)
	if !mintIDRe.MatchString(first.MintID) || !strings.HasPrefix(first.MintID, mintIDPrefix) || first.State != stateInflight ||
		first.Version != 1 || first.Parent != fingerprint("parent-0-SECRETPARENT") || first.Attempts != 1 {
		t.Fatalf("marker %+v", first)
	}
	if st, _ := os.Stat(s.CredentialFile + ".inflight"); st.Mode().Perm() != 0o600 {
		t.Fatalf("marker mode %v", st.Mode().Perm())
	}

	// Still down: the retry probes discovery, fails, and sends nothing.
	*now = now.Add(2 * retryAfter)
	if _, err = s.Token(t.Context()); !errors.As(err, &ue) || !ue.Retrying {
		t.Fatalf("want a retrying UncertainError, got %v", err)
	}
	if p.reached.Load() != 0 {
		t.Fatal("Warden was reached while the proxy was down")
	}
	if mk := readMarker(t, s); mk.Attempts != 2 || mk.MintID != first.MintID {
		t.Fatalf("attempt not counted, or the mint id changed: %+v", mk)
	}

	// Warden is back.
	p.mode.Store("")
	*now = now.Add(2 * retryAfter)
	tok, err := s.Token(t.Context())
	if err != nil || tok != "token-1-SECRETTOKEN" {
		t.Fatalf("no recovery: %q %v", tok, err)
	}
	if f.revoked || f.retries != 0 || len(f.mintIDs) != 1 || f.mintIDs[0] != first.MintID {
		t.Fatalf("revoked %v, retries %d, mint ids %d (same as the marker's: %v)", f.revoked, f.retries, len(f.mintIDs), len(f.mintIDs) == 1 && f.mintIDs[0] == first.MintID)
	}
	if _, err := os.Stat(s.CredentialFile + ".inflight"); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("marker left behind")
	}
	if raw, _ := os.ReadFile(s.CredentialFile); strings.TrimSpace(string(raw)) != "parent-1-SECRETPARENT" {
		t.Fatal("successor not saved")
	}
	noSecrets(t, buf, s, first.MintID)
}

// Done-check 2: Warden rotates and answers 200, but the answer is lost (a proxy 502, or the
// connection is cut). A later mint retries with the same mint id; Warden answers it with a
// fresh successor, and the lost one is superseded.
func TestLostAnswerRecoveredBySameMintID(t *testing.T) {
	for _, mode := range []string{"proxy-502", "cut"} {
		t.Run(mode, func(t *testing.T) {
			f, p, s, buf, now := setupProxied(t)
			if mode == "cut" {
				f.mode.Store("cut")
			} else {
				p.mode.Store("drop")
			}
			if _, err := s.Token(t.Context()); !errors.Is(err, ErrUncertain) {
				t.Fatalf("want ErrUncertain, got %v", err)
			}
			if f.n != 1 || f.current != "parent-1-SECRETPARENT" {
				t.Fatalf("Warden did not commit the first rotation: n=%d", f.n)
			}
			first := readMarker(t, s)
			if raw, _ := os.ReadFile(s.CredentialFile); strings.TrimSpace(string(raw)) != "parent-0-SECRETPARENT" {
				t.Fatal("the parent changed without an answer")
			}

			f.mode.Store("")
			p.mode.Store("")
			*now = now.Add(2 * retryAfter)
			tok, err := s.Token(t.Context())
			if err != nil || tok != "token-2-SECRETTOKEN" {
				t.Fatalf("no recovery: %q %v", tok, err)
			}
			if f.revoked || f.retries != 1 || len(f.mintIDs) != 2 || f.mintIDs[0] != first.MintID || f.mintIDs[1] != first.MintID {
				t.Fatalf("revoked %v, retries %d, %d requests, same mint id %v", f.revoked, f.retries, len(f.mintIDs),
					len(f.mintIDs) == 2 && f.mintIDs[0] == f.mintIDs[1])
			}
			if !f.superseded["parent-1-SECRETPARENT"] {
				t.Fatal("the lost successor is not superseded")
			}
			if raw, _ := os.ReadFile(s.CredentialFile); strings.TrimSpace(string(raw)) != "parent-2-SECRETPARENT" {
				t.Fatalf("successor not saved: %q", raw)
			}
			if _, err := os.Stat(s.CredentialFile + ".inflight"); !errors.Is(err, os.ErrNotExist) {
				t.Fatal("marker left behind")
			}
			// Minting carries on normally from the recovered parent, with a fresh mint id.
			*now = now.Add(time.Hour)
			if tok, err := s.Token(t.Context()); err != nil || tok != "token-3-SECRETTOKEN" || f.revoked {
				t.Fatalf("next mint: %q %v revoked %v", tok, err, f.revoked)
			}
			if f.mintIDs[2] == first.MintID || !mintIDRe.MatchString(f.mintIDs[2]) {
				t.Fatal("a new rotation reused the old mint id")
			}
			noSecrets(t, buf, s, f.mintIDs...)
		})
	}
}

// A failed save after Warden answered is a lost answer too: recovered the same way.
func TestFailedSaveRecoveredByRetry(t *testing.T) {
	f, s, buf, now := setup(t)
	saveParent = func(string, []byte) error { return errors.New("disk full") }
	t.Cleanup(func() { saveParent = writeFile })
	if _, err := s.Token(t.Context()); !errors.Is(err, ErrUncertain) {
		t.Fatalf("want ErrUncertain, got %v", err)
	}
	saveParent = writeFile
	*now = now.Add(2 * retryAfter)
	if tok, err := s.Token(t.Context()); err != nil || tok != "token-2-SECRETTOKEN" || f.retries != 1 || f.revoked {
		t.Fatalf("no recovery: %q %v retries %d revoked %v", tok, err, f.retries, f.revoked)
	}
	noSecrets(t, buf, s)
}

// Retries are paced from the marker, across Sources (another process on the same file).
func TestRetryIsPaced(t *testing.T) {
	f, p, s, _, now := setupProxied(t)
	p.mode.Store("down")
	if _, err := s.Token(t.Context()); !errors.Is(err, ErrUncertain) {
		t.Fatal(err)
	}
	other := &Source{URL: s.URL, CredentialFile: s.CredentialFile, Audience: s.Audience, Log: s.Log, now: s.now}
	*now = now.Add(time.Second)
	_, err := other.Token(t.Context())
	var ue *UncertainError
	if !errors.As(err, &ue) || !ue.Retrying || ue.NextAttempt.IsZero() || !ue.NextAttempt.After(*now) {
		t.Fatalf("want a paced retry, got %v", err)
	}
	if f.discovery.Load() != 0 || readMarker(t, s).Attempts != 1 {
		t.Fatal("a paced retry probed or counted an attempt")
	}
	for i, want := range []time.Duration{5 * time.Second, 10 * time.Second, 20 * time.Second} {
		if got := retryDelay(i + 1); got != want {
			t.Fatalf("delay after attempt %d: %v, want %v", i+1, got, want)
		}
	}
	if retryDelay(30) != 5*time.Minute {
		t.Fatal("delay not capped at 5 minutes")
	}
}

// A retry Warden refuses before rotating changes nothing: the marker and its mint id stay.
func TestRefusedRetryKeepsTheMarker(t *testing.T) {
	f, p, s, _, now := setupProxied(t)
	p.mode.Store("drop")
	if _, err := s.Token(t.Context()); !errors.Is(err, ErrUncertain) {
		t.Fatal(err)
	}
	first := readMarker(t, s)
	p.mode.Store("")
	f.mode.Store("4xx")
	*now = now.Add(2 * retryAfter)
	if _, err := s.Token(t.Context()); !errors.Is(err, ErrUncertain) {
		t.Fatalf("want ErrUncertain, got %v", err)
	}
	if mk := readMarker(t, s); mk.MintID != first.MintID || mk.Attempts != 2 {
		t.Fatalf("marker %+v", mk)
	}
	f.mode.Store("")
	*now = now.Add(2 * retryAfter)
	if _, err := s.Token(t.Context()); err != nil || f.revoked {
		t.Fatalf("no recovery: %v revoked %v", err, f.revoked)
	}
}

// Warden refusing the parent itself marks the file dead: no mint presents it again until a new
// parent is installed, which clears the marker.
func TestDeadParentStopsUntilReplaced(t *testing.T) {
	f, s, buf, now := setup(t)
	f.current = "someone-else-SECRETPARENT"
	if _, err := s.Token(t.Context()); !errors.Is(err, ErrParentDead) {
		t.Fatalf("want ErrParentDead, got %v", err)
	}
	if mk := readMarker(t, s); mk.State != stateDead || mk.MintID != "" {
		t.Fatalf("marker %+v", mk)
	}
	calls := f.calls.Load()
	*now = now.Add(2 * retryAfter)
	if _, err := s.Token(t.Context()); !errors.Is(err, ErrParentDead) || f.calls.Load() != calls || f.discovery.Load() != 0 {
		t.Fatalf("a dead parent was presented again: %v", err)
	}
	// The operator re-enrolls.
	f.mu.Lock()
	f.revoked, f.current = false, "fresh-SECRETPARENT"
	f.mu.Unlock()
	if err := os.WriteFile(s.CredentialFile, []byte("fresh-SECRETPARENT\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	*now = now.Add(2 * retryAfter)
	if _, err := s.Token(t.Context()); err != nil {
		t.Fatalf("no recovery after re-enrolling: %v", err)
	}
	if _, err := os.Stat(s.CredentialFile + ".inflight"); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("stale marker not cleared")
	}
	noSecrets(t, buf, s)
}

// Markers this package cannot retry keep today's behavior: they block, send nothing, and are
// not removed.
func TestUnretryableMarkersBlock(t *testing.T) {
	cases := map[string]string{
		"legacy timestamp": "2026-12-12T06:32:41Z\n",
		"no mint id":       `{"version":1,"state":"inflight","started_at":"2026-12-12T06:32:41Z","parent_fingerprint":"` + fingerprint("parent-0-SECRETPARENT") + `","pid":1}`,
		"bad mint id":      `{"version":1,"state":"inflight","started_at":"2026-12-12T06:32:41Z","parent_fingerprint":"` + fingerprint("parent-0-SECRETPARENT") + `","pid":1,"mint_id":"short"}`,
		"other tool":       `{"version":2,"parent_fingerprint":"x"}`,
	}
	for name, content := range cases {
		t.Run(name, func(t *testing.T) {
			f, s, _, _ := setup(t)
			mark := s.CredentialFile + ".inflight"
			if err := os.WriteFile(mark, []byte(content), 0o600); err != nil {
				t.Fatal(err)
			}
			_, err := s.Token(t.Context())
			var ue *UncertainError
			if !errors.As(err, &ue) || ue.Retrying {
				t.Fatalf("want a blocking UncertainError, got %v", err)
			}
			if f.calls.Load() != 0 || f.discovery.Load() != 0 {
				t.Fatal("sent something")
			}
			if raw, _ := os.ReadFile(mark); string(raw) != content { //nolint:gosec // G304: the test's own temp file
				t.Fatal("the marker changed")
			}
		})
	}
}

// A caller giving up while waiting for the lock leaves nothing behind.
func TestCanceledWhileWaitingForTheLock(t *testing.T) {
	f, s, _, _ := setup(t)
	unlock, err := lockFile(t.Context(), s.CredentialFile+".lock")
	if err != nil {
		t.Fatal(err)
	}
	defer unlock()
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	other := &Source{URL: s.URL, CredentialFile: s.CredentialFile, Audience: s.Audience, Log: slog.New(slog.DiscardHandler)}
	if _, err := other.Token(ctx); err == nil {
		t.Fatal("no error")
	}
	if _, err := os.Stat(s.CredentialFile + ".inflight"); !errors.Is(err, os.ErrNotExist) || f.calls.Load() != 0 {
		t.Fatal("wrote a marker or sent while the lock was held")
	}
}

func TestRedact(t *testing.T) {
	got := redact("a wdn_m_abcDEF-123_x and wdn_p_zzz and SECRET", "SECRET")
	if strings.Contains(got, "abcDEF") || strings.Contains(got, "zzz") || strings.Contains(got, "SECRET") {
		t.Fatal(got)
	}
}
