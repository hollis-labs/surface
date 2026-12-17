package agent

import (
	"context"
	"time"

	"github.com/hollis-labs/surface/module"
)

// eventQueueSize bounds the app events waiting for the event worker. Handling an event reads
// the desk, the situation and the reflexes, so a burst larger than this is already far behind.
const eventQueueSize = 1024

// dropLogEvery is the shortest gap between two warnings about dropped events.
const dropLogEvery = time.Second

// enqueue hands an app event to the event worker without blocking the publisher (the bus calls
// subscribers on the publisher's goroutine). The queue is FIFO. When it is full, the oldest
// waiting event is dropped to make room, so the newest events are the ones handled: the
// reflexes act on the app as it is now, and the last event of a burst is never the one lost.
// Every drop is counted (eventDrops) and logged at most once per dropLogEvery.
func (s *Service) enqueue(ev module.Event) {
	for {
		select {
		case s.events <- ev:
			return
		default:
		}
		select {
		case <-s.events:
			s.dropped(1)
		default: // the worker took one meanwhile; try again
		}
	}
}

func (s *Service) dropped(n uint64) {
	total := s.eventDrops.Add(n)
	now := time.Now().UnixNano()
	last := s.dropLogged.Load()
	if now-last < int64(dropLogEvery) || !s.dropLogged.CompareAndSwap(last, now) {
		return
	}
	s.log.Warn("app events arrive faster than the agent handles them; the oldest waiting were dropped",
		"dropped_total", total, "queue", eventQueueSize)
}

// startEvents runs the event worker until ctx ends. One worker means onEvent never runs
// concurrently with itself, and an event that publishes another (a Describe or Knowledge that
// runs a command, which they must not) costs one queue slot rather than a new goroutine.
func (s *Service) startEvents(ctx context.Context) {
	s.launchEvent(func() {
		for {
			select {
			case <-ctx.Done():
				if n := len(s.events); n > 0 {
					s.log.Info("app events left unhandled at shutdown", "count", n)
				}
				return
			case ev := <-s.events:
				if s.eventGate != nil {
					s.eventGate(ev)
				}
				s.handleEvent(ev)
			}
		}
	})
}

// handleEvent is one app event's work, in order: the trace's signal, then the reflexes.
func (s *Service) handleEvent(ev module.Event) {
	s.traceEvent(ev)
	s.onEvent(ev)
}
