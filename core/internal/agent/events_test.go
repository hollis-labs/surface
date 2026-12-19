package agent

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"runtime"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/hollis-labs/surface/core/internal/kernel"
	"github.com/hollis-labs/surface/module"
)

// A burst of app events costs a bounded queue, not a goroutine each. With the worker held on
// the first event, exactly the newest eventQueueSize wait; the rest are dropped and counted,
// the survivors are handled in order, and the last event of the burst is among them.
func TestEventBurstStaysBoundedAndKeepsTheNewest(t *testing.T) {
	const burst = 10_000
	release := make(chan struct{})
	held := make(chan struct{})
	var once sync.Once
	seen := make(chan int, burst)
	gate := func(ev module.Event) {
		if ev.Topic != "test.burst" {
			return
		}
		once.Do(func() { close(held); <-release })
		var d struct{ I int }
		_ = json.Unmarshal(ev.Data, &d)
		seen <- d.I
	}
	s, k, _, _ := setupWith(t, Options{eventGate: gate}, nil)

	k.bus.Publish("test.burst", map[string]int{"i": 0})
	<-held // the worker holds event 0
	base := runtime.NumGoroutine()
	for i := 1; i < burst; i++ {
		k.bus.Publish("test.burst", map[string]int{"i": i})
	}
	if n := runtime.NumGoroutine(); n > base+50 { // noise is a few; the old launch made one per event
		t.Fatalf("%d events started %d goroutines", burst, n-base)
	}
	wantDrops := uint64(burst - 1 - eventQueueSize)
	if got := s.eventDrops.Load(); got != wantDrops {
		t.Fatalf("dropped %d, want %d", got, wantDrops)
	}
	close(release)

	want := append([]int{0}, make([]int, 0, eventQueueSize)...)
	for i := burst - eventQueueSize; i < burst; i++ {
		want = append(want, i)
	}
	deadline := time.After(30 * time.Second)
	for j, w := range want {
		select {
		case got := <-seen:
			if got != w {
				t.Fatalf("handled #%d = event %d, want %d (FIFO, oldest dropped)", j, got, w)
			}
		case <-deadline:
			t.Fatalf("handled %d of %d events; the last (%d) not reached", j, len(want), burst-1)
		}
	}
}

// loopKernel's situation runs a command, as a View.Describe that calls Host.RunCommand does:
// the kernel publishes command.ran, which the agent handles by reading the situation again.
type loopKernel struct {
	*fakeKernel
	describes atomic.Int64
}

func (k *loopKernel) Situation(ctx context.Context) module.Situation {
	k.describes.Add(1)
	k.bus.Publish("command.ran", map[string]any{"id": "studio.describe"})
	return k.fakeKernel.Situation(ctx)
}

// The feedback loop that hung an app (Describe → RunCommand → command.ran → onEvent →
// Describe) stays one worker deep: the goroutine count does not grow, and Close still returns.
// It still spins, which is why docs/writing-a-module.md says Describe and Knowledge only read.
func TestDescribeRunningACommandDoesNotGrowGoroutines(t *testing.T) {
	// NumGoroutine counts the entire process. Re-run this test alone so workers
	// started by earlier tests cannot change either sample of the feedback loop.
	const child = "SURFACE_TEST_EVENT_LOOP_CHILD"
	if os.Getenv(child) != "1" {
		cmd := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^"+t.Name()+"$", "-test.timeout=1m") //nolint:gosec // Re-run this test binary.
		cmd.Env = append(os.Environ(), child+"=1")
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("isolated event loop: %v\n%s", err, out)
		}
		return
	}

	var lk *loopKernel
	s, k, _, _ := setupWith(t, Options{}, func(f *fakeKernel) kernel.Kernel { lk = &loopKernel{fakeKernel: f}; return lk })
	base := runtime.NumGoroutine()
	k.bus.Publish("desk.focus", map[string]string{"window": "w2", "view": "scratch"})

	// Bound both the peak and its growth between the two sampling windows.
	// The unbounded implementation launched thousands of goroutines per second.
	peak := func(d time.Duration) int {
		p := 0
		for end := time.Now().Add(d); time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
			p = max(p, runtime.NumGoroutine())
		}
		return p
	}
	first, second := peak(time.Second), peak(time.Second)
	if first > base+200 || second > base+200 {
		t.Fatalf("goroutines grew from %d to %d, then %d", base, first, second)
	}
	if second > first+25 {
		t.Fatalf("goroutines keep climbing: %d, then %d (base %d)", first, second, base)
	}
	if lk.describes.Load() < 50 {
		t.Fatalf("the loop ran %d times; the test did not exercise it", lk.describes.Load())
	}
	closed := make(chan struct{})
	go func() { _ = s.Close(context.Background()); close(closed) }()
	select {
	case <-closed:
	case <-time.After(15 * time.Second):
		t.Fatal("Close did not return while the loop was running")
	}
}
