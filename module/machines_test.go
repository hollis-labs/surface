package module

import "testing"

func TestParseMachines(t *testing.T) {
	m := ParseMachines("store=st|s, worker-1\nworker-2=w2|s; bad name, laptop", "ST")
	if m.This() != "store" {
		t.Fatalf("this: %q", m.This())
	}
	for in, want := range map[string]string{"store": "store", "St": "store", "WORKER-1": "worker-1", "w2": "worker-2", "laptop": "laptop"} {
		if got, ok := m.Lookup(in); !ok || got != want {
			t.Fatalf("lookup %q: %q %v", in, got, ok)
		}
	}
	// An alias claimed by two machines names neither; an unlisted or invalid name is unknown.
	for _, in := range []string{"s", "bad name", "elsewhere", ""} {
		if got, ok := m.Lookup(in); ok {
			t.Fatalf("%q should be unknown, got %q", in, got)
		}
	}
	// This machine is known even when the list does not name it.
	if got, ok := ParseMachines("", "box").Lookup("BOX"); !ok || got != "box" {
		t.Fatalf("this machine unlisted: %q %v", got, ok)
	}
	if ParseMachines("", "").This() != "" {
		t.Fatal("no setting, no machine")
	}
}
