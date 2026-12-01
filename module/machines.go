package module

import (
	"regexp"
	"strings"
)

// Machines are the machines the owner works across, as the Cite config file names them
// (machines) with this one from the setting surface.this_machine. A file reference names its machine
// ("<machine>:/absolute/path"); a module resolves the name here, at the moment of use, and never
// takes an unknown machine for this one.
type Machines interface {
	// This is this app's machine, by its canonical name; "" when the settings do not say.
	This() string
	// Lookup gives the canonical name of a machine name or alias (case does not matter) and
	// whether it is one the settings list. This machine is always known when it is named.
	Lookup(name string) (string, bool)
}

// MachinesOf is the Host's machines, or none when the Host does not offer them (a test Host).
func MachinesOf(h Host) Machines {
	if m, ok := h.(interface{ Machines() Machines }); ok {
		if ms := m.Machines(); ms != nil {
			return ms
		}
	}
	return ParseMachines("", "")
}

// MachineName is what a machine's name or alias may look like.
var MachineName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$`)

// ParseMachines reads the settings: spec lists machines separated by commas or new lines, each
// "name" or "name=alias|alias"; this names this machine (a name or an alias, or a new name).
// Entries that are not valid names are left out; an alias claimed by two machines is dropped.
func ParseMachines(spec, this string) Machines {
	ms := machineTable{names: map[string]string{}}
	claimed := map[string]string{}
	dup := map[string]bool{}
	add := func(key, canon string) {
		k := strings.ToLower(key)
		if prior, ok := claimed[k]; ok && prior != canon {
			dup[k] = true
			return
		}
		claimed[k] = canon
	}
	for _, entry := range strings.FieldsFunc(spec, func(r rune) bool { return r == ',' || r == '\n' || r == ';' }) {
		name, aliases, _ := strings.Cut(strings.TrimSpace(entry), "=")
		name = strings.TrimSpace(name)
		if !MachineName.MatchString(name) {
			continue
		}
		add(name, name)
		for _, a := range strings.Split(aliases, "|") {
			if a = strings.TrimSpace(a); MachineName.MatchString(a) {
				add(a, name)
			}
		}
	}
	for k, v := range claimed {
		if !dup[k] {
			ms.names[k] = v
		}
	}
	if this = strings.TrimSpace(this); MachineName.MatchString(this) {
		if canon, ok := ms.names[strings.ToLower(this)]; ok {
			ms.this = canon
		} else {
			ms.this = this
			ms.names[strings.ToLower(this)] = this
		}
	}
	return ms
}

type machineTable struct {
	this  string
	names map[string]string
}

func (m machineTable) This() string { return m.this }

func (m machineTable) Lookup(name string) (string, bool) {
	c, ok := m.names[strings.ToLower(strings.TrimSpace(name))]
	return c, ok
}
