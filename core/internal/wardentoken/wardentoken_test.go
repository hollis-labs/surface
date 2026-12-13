package wardentoken

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// fakeWarden is a rotate-on-use token endpoint with Warden's mint-retry rules: each parent
// may be presented once; presenting a spent parent revokes the family, unless it is a retry
// with the same mint id, within the window, of a rotation whose successor was never used. Its
// discovery document advertises the window (window < 0: a Warden from before mint ids).
type fakeWarden struct {
	mu         sync.Mutex
	current    string
	rotations  map[string]*rotation // spent parent -> the rotation that spent it
	issuedBy   map[string]string    // successor -> the parent whose rotation issued it
	superseded map[string]bool
	revoked    bool
	n          int
	retries    int
	mintIDs    []string // mint_id of every token request, in order
	calls      atomic.Int32
	discovery  atomic.Int32
	busyMu     sync.Mutex
	busyCond   *sync.Cond
	busyN      int // handlers running; settled waits for them
	window     int64
	ttl        time.Duration
	mode       atomic.Value // "", "5xx", "4xx", "proxy4xx", "cut", "hang"
	now        func() time.Time
}

type rotation struct {
	mintID, successor string
	at                time.Time
}

func newFake(t *testing.T, first string) (*fakeWarden, *httptest.Server) {
	f := &fakeWarden{current: first, rotations: map[string]*rotation{}, issuedBy: map[string]string{}, superseded: map[string]bool{},
		window: 259200, ttl: time.Hour, now: time.Now}
	f.busyCond = sync.NewCond(&f.busyMu)
	f.mode.Store("")
	srv := httptest.NewServer(http.HandlerFunc(f.serve))
	t.Cleanup(srv.Close)
	return f, srv
}

func oauthErr(w http.ResponseWriter, status int, code string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = fmt.Fprintf(w, `{"error":%q}`, code)
}

func (f *fakeWarden) serve(w http.ResponseWriter, r *http.Request) {
	f.busyMu.Lock()
	f.busyN++
	f.busyMu.Unlock()
	defer func() {
		f.busyMu.Lock()
		f.busyN--
		f.busyCond.Broadcast()
		f.busyMu.Unlock()
	}()
	if r.URL.Path == "/.well-known/oauth-authorization-server" {
		f.discovery.Add(1)
		md := map[string]any{"issuer": "warden", "token_endpoint": "/v1/token"}
		if f.window >= 0 {
			md["mint_retry_window_seconds"] = f.window
		}
		_ = json.NewEncoder(w).Encode(md)
		return
	}
	f.calls.Add(1)
	r.Body = http.MaxBytesReader(w, r.Body, 1<<16)
	if r.URL.Path != "/v1/token" || r.ParseForm() != nil || r.Form.Get("grant_type") != "refresh_token" || r.Form.Get("audience") != "llm-gateway" {
		oauthErr(w, http.StatusBadRequest, "invalid_request")
		return
	}
	mintID := r.Form.Get("mint_id")
	switch f.mode.Load().(string) {
	case "4xx":
		oauthErr(w, http.StatusBadRequest, "invalid_scope")
		return
	case "proxy4xx":
		w.WriteHeader(http.StatusTooManyRequests)
		return
	case "hang":
		time.Sleep(300 * time.Millisecond)
	}
	parent := r.Form.Get("refresh_token")
	f.mu.Lock()
	f.mintIDs = append(f.mintIDs, mintID)
	rot := f.rotations[parent]
	switch {
	case f.revoked:
	case parent == f.current:
		delete(f.issuedBy, parent) // presenting a successor uses it: its rotation can no longer be retried
		rot = &rotation{mintID: mintID, at: f.now()}
		f.rotations[parent] = rot
	case rot != nil && mintID != "" && mintID == rot.mintID && f.window > 0 &&
		f.now().Before(rot.at.Add(time.Duration(f.window)*time.Second)) && rot.successor == f.current && f.issuedBy[f.current] == parent:
		f.superseded[rot.successor] = true // the lost successor is spent
		delete(f.issuedBy, rot.successor)
		f.retries++
	default:
		f.revoked = true // reuse, a superseded successor, or a retry that does not qualify
	}
	if f.revoked {
		f.mu.Unlock()
		oauthErr(w, http.StatusBadRequest, "invalid_grant")
		return
	}
	f.n++
	next := fmt.Sprintf("parent-%d-SECRETPARENT", f.n)
	tok := fmt.Sprintf("token-%d-SECRETTOKEN", f.n)
	rot.successor = next
	f.issuedBy[next] = parent
	f.current = next
	f.mu.Unlock()
	switch f.mode.Load().(string) {
	case "5xx":
		w.WriteHeader(http.StatusBadGateway)
		return
	case "cut":
		hj, ok := w.(http.Hijacker)
		if ok {
			c, _, _ := hj.Hijack()
			_ = c.Close()
		}
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]any{"access_token": tok, "expires_at": f.now().Add(f.ttl), "refresh_token": next})
}

// settled waits, after each round trip, until the fake's handlers have returned, so a test
// reading the fake's state or moving the clock never races a handler that is still finishing
// (one that cut the connection, or whose answer a proxy dropped). A mutex, not a WaitGroup: the
// next request reaches the handler over TCP, which the race detector cannot see, so a reused
// WaitGroup's Wait and the next Add look concurrent.
type settled struct{ f *fakeWarden }

func (st settled) RoundTrip(r *http.Request) (*http.Response, error) {
	res, err := http.DefaultTransport.RoundTrip(r)
	st.f.busyMu.Lock()
	for st.f.busyN > 0 {
		st.f.busyCond.Wait()
	}
	st.f.busyMu.Unlock()
	return res, err
}

func setup(t *testing.T) (*fakeWarden, *Source, *bytes.Buffer, *time.Time) {
	t.Helper()
	dir := t.TempDir()
	file := filepath.Join(dir, "warden.token")
	if err := os.WriteFile(file, []byte("parent-0-SECRETPARENT\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	f, srv := newFake(t, "parent-0-SECRETPARENT")
	now := time.Date(2026, 11, 19, 12, 0, 0, 0, time.UTC)
	f.now = func() time.Time { return now }
	var buf bytes.Buffer
	s := &Source{URL: srv.URL, CredentialFile: file, Audience: "llm-gateway", Log: slog.New(slog.NewTextHandler(&buf, &slog.HandlerOptions{Level: slog.LevelDebug})),
		HTTP: &http.Client{Timeout: 30 * time.Second, Transport: settled{f}}}
	s.now = func() time.Time { return now }
	return f, s, &buf, &now
}

// noSecrets fails when a parent, a token or a mint id (the fake's, or the one in the marker)
// reached the log.
func noSecrets(t *testing.T, buf *bytes.Buffer, s *Source, ids ...string) {
	t.Helper()
	if raw, err := os.ReadFile(s.CredentialFile + ".inflight"); err == nil {
		var mk marker
		_ = json.Unmarshal(raw, &mk)
		ids = append(ids, mk.MintID)
	}
	if strings.Contains(buf.String(), "SECRET") || strings.Contains(buf.String(), mintIDPrefix) {
		t.Fatalf("a secret reached the log:\n%s", buf.String())
	}
	for _, id := range ids {
		if id != "" && strings.Contains(buf.String(), id) {
			t.Fatalf("a mint id reached the log:\n%s", buf.String())
		}
	}
}

func readMarker(t *testing.T, s *Source) marker {
	t.Helper()
	raw, err := os.ReadFile(s.CredentialFile + ".inflight")
	if err != nil {
		t.Fatalf("marker: %v", err)
	}
	var mk marker
	if err := json.Unmarshal(raw, &mk); err != nil {
		t.Fatalf("marker %q: %v", raw, err)
	}
	return mk
}

func TestRotationSavedBeforeUse(t *testing.T) {
	_, s, buf, _ := setup(t)
	tok, err := s.Token(t.Context())
	if err != nil || tok != "token-1-SECRETTOKEN" {
		t.Fatalf("token %q err %v", tok, err)
	}
	raw, _ := os.ReadFile(s.CredentialFile)
	if strings.TrimSpace(string(raw)) != "parent-1-SECRETPARENT" {
		t.Fatalf("parent not rotated: %q", raw)
	}
	st, _ := os.Stat(s.CredentialFile)
	if st.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v", st.Mode().Perm())
	}
	if _, err := os.Stat(s.CredentialFile + ".inflight"); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("marker left behind: %v", err)
	}
	noSecrets(t, buf, s)
}

func TestRenewsAtTwoThirds(t *testing.T) {
	f, s, buf, now := setup(t)
	if _, err := s.Token(t.Context()); err != nil {
		t.Fatal(err)
	}
	*now = now.Add(39 * time.Minute)
	if tok, _ := s.Token(t.Context()); tok != "token-1-SECRETTOKEN" || f.calls.Load() != 1 {
		t.Fatalf("renewed early: %q after %d calls", tok, f.calls.Load())
	}
	*now = now.Add(2 * time.Minute) // 41 minutes
	if tok, _ := s.Token(t.Context()); tok != "token-2-SECRETTOKEN" || f.calls.Load() != 2 {
		t.Fatalf("not renewed at 2/3: %q after %d calls", tok, f.calls.Load())
	}
	noSecrets(t, buf, s)
}

func TestConcurrentCallersShareOneMint(t *testing.T) {
	f, s, _, _ := setup(t)
	var wg sync.WaitGroup
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := s.Token(t.Context()); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if f.calls.Load() != 1 {
		t.Fatalf("%d mints for 20 callers", f.calls.Load())
	}
}

// Against a Warden that does not answer retries (it predates mint ids, or turned them off), a
// lost answer is never replayed: the retry probes discovery and sends nothing.
func TestOldWardenNeverReplays(t *testing.T) {
	for _, window := range []int64{-1, 0} {
		for _, mode := range []string{"5xx", "cut"} {
			t.Run(fmt.Sprintf("window=%d/%s", window, mode), func(t *testing.T) {
				f, s, buf, now := setup(t)
				f.window = window
				f.mode.Store(mode)
				if _, err := s.Token(t.Context()); !errors.Is(err, ErrUncertain) {
					t.Fatalf("want ErrUncertain, got %v", err)
				}
				if _, err := os.Stat(s.CredentialFile + ".inflight"); err != nil {
					t.Fatalf("marker missing: %v", err)
				}
				f.mode.Store("")
				*now = now.Add(2 * retryAfter)
				_, err := s.Token(t.Context())
				var ue *UncertainError
				if !errors.As(err, &ue) || ue.Retrying {
					t.Fatalf("want a non-retrying UncertainError, got %v", err)
				}
				if f.calls.Load() != 1 || f.revoked || f.discovery.Load() != 1 {
					t.Fatalf("replayed: %d token calls, %d probes, revoked %v", f.calls.Load(), f.discovery.Load(), f.revoked)
				}
				if mk := readMarker(t, s); mk.Attempts != 2 {
					t.Fatalf("the probe was not counted: %+v", mk)
				}
				noSecrets(t, buf, s)
			})
		}
	}
}

func TestTimeoutIsUncertain(t *testing.T) {
	f, s, _, _ := setup(t)
	f.mode.Store("hang")
	s.HTTP = &http.Client{Timeout: 50 * time.Millisecond}
	if _, err := s.Token(t.Context()); err == nil {
		t.Fatal("no error")
	}
	if _, err := os.Stat(s.CredentialFile + ".inflight"); err != nil {
		t.Fatalf("a timeout must leave the marker: %v", err)
	}
}

func TestRefusalIsCertainAndCurrentTokenKept(t *testing.T) {
	f, s, buf, now := setup(t)
	if _, err := s.Token(t.Context()); err != nil {
		t.Fatal(err)
	}
	f.mode.Store("4xx")
	*now = now.Add(45 * time.Minute)
	tok, err := s.Token(t.Context())
	if err != nil || tok != "token-1-SECRETTOKEN" {
		t.Fatalf("current token not kept: %q %v", tok, err)
	}
	if _, err := os.Stat(s.CredentialFile + ".inflight"); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("a definite refusal must not leave the marker")
	}
	*now = now.Add(20 * time.Minute) // past expiry, past retryAfter
	if _, err := s.Token(t.Context()); err == nil {
		t.Fatal("an expired token was handed out")
	}
	f.mode.Store("")
	*now = now.Add(2 * retryAfter)
	if tok, err := s.Token(t.Context()); err != nil || tok != "token-2-SECRETTOKEN" {
		t.Fatalf("no recovery: %q %v", tok, err)
	}
	noSecrets(t, buf, s)
}

// A 4xx without Warden's OAuth error body (a proxy's) proves nothing: the marker stays.
func TestForeign4xxIsUncertain(t *testing.T) {
	f, s, _, _ := setup(t)
	f.mode.Store("proxy4xx")
	if _, err := s.Token(t.Context()); !errors.Is(err, ErrUncertain) {
		t.Fatalf("want ErrUncertain, got %v", err)
	}
	if mk := readMarker(t, s); mk.MintID == "" {
		t.Fatalf("marker without a retry key: %+v", mk)
	}
}

func TestDialFailureIsCertain(t *testing.T) {
	_, s, _, _ := setup(t)
	s.URL = "http://127.0.0.1:1"
	if _, err := s.Token(t.Context()); err == nil {
		t.Fatal("no error")
	}
	if _, err := os.Stat(s.CredentialFile + ".inflight"); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("a request that was never sent must not leave the marker")
	}
}

func TestTransportSetsBearer(t *testing.T) {
	_, s, _, _ := setup(t)
	var got string
	gw := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { got = r.Header.Get("Authorization") }))
	defer gw.Close()
	hc := &http.Client{Transport: &Transport{Source: s}}
	res, err := hc.Get(gw.URL)
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	if got != "Bearer token-1-SECRETTOKEN" {
		t.Fatalf("header %q", got)
	}
}

// Two processes minting from one parent file must never present the same parent.
func TestTwoProcessesShareOneFile(t *testing.T) {
	if os.Getenv("WARDENTOKEN_HELPER") != "" {
		t.Skip("helper")
	}
	dir := t.TempDir()
	file := filepath.Join(dir, "warden.token")
	if err := os.WriteFile(file, []byte("parent-0-SECRETPARENT\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	f, srv := newFake(t, "parent-0-SECRETPARENT")
	const procs, each = 2, 15
	var cmds []*exec.Cmd
	for range procs {
		c := exec.Command(os.Args[0], //nolint:gosec // G204: re-runs this test binary
			"-test.run=^TestHelperMint$", "-test.count=1")
		c.Env = append(os.Environ(), "WARDENTOKEN_HELPER=1", "WARDENTOKEN_URL="+srv.URL, "WARDENTOKEN_FILE="+file, "WARDENTOKEN_N="+strconv.Itoa(each))
		var out bytes.Buffer
		c.Stdout, c.Stderr = &out, &out
		if err := c.Start(); err != nil {
			t.Fatal(err)
		}
		cmds = append(cmds, c)
		t.Cleanup(func() {
			if t.Failed() {
				t.Log(out.String())
			}
		})
	}
	for _, c := range cmds {
		if err := c.Wait(); err != nil {
			t.Fatalf("helper: %v", err)
		}
	}
	if f.revoked || f.n != procs*each {
		t.Fatalf("revoked %v, %d good mints of %d", f.revoked, f.n, procs*each)
	}
}

func TestHelperMint(t *testing.T) {
	if os.Getenv("WARDENTOKEN_HELPER") == "" {
		t.Skip("run by TestTwoProcessesShareOneFile")
	}
	n, _ := strconv.Atoi(os.Getenv("WARDENTOKEN_N"))
	for range n {
		// A fresh Source each time, so every call mints.
		s := &Source{URL: os.Getenv("WARDENTOKEN_URL"), CredentialFile: os.Getenv("WARDENTOKEN_FILE"), Audience: "llm-gateway"}
		if _, err := s.Token(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
}
