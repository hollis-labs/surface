package kernel

import (
	"context"
	"errors"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"gopkg.in/yaml.v3"
)

// The Cite config file: the values Cite needs that are the same across apps, kept out of the
// code and out of each app's settings. One setting per app names it (surface.cite_config_file),
// so apps share one file or keep their own. It is read again when the setting or the file
// changes, without a restart; a missing or unreadable file is logged once and read as empty.
// Per app, only surface.this_machine and the token files are settings.

// CiteConfig is the file's content. YAML (JSON is YAML too):
//
//	repo_shortcuts: [example-org/app, other-org/tool]
//	machines:
//	  store: [st]
//	  box-2: []
//	artifacts_url: https://artifacts.example
//	storage_machine: store
//	preview_domain: preview.example
type CiteConfig struct {
	// RepoShortcuts are owner/name repositories whose bare name#N is read as a pull request.
	RepoShortcuts []string `json:"repo_shortcuts" yaml:"repo_shortcuts"`
	// Machines are the machines files are cited on, each with its aliases.
	Machines map[string][]string `json:"machines" yaml:"machines"`
	// ArtifactsURL is the artifacts service's public URL.
	ArtifactsURL string `json:"artifacts_url" yaml:"artifacts_url"`
	// StorageMachine is the machine whose storage the artifacts service reads.
	StorageMachine string `json:"storage_machine" yaml:"storage_machine"`
	// PreviewDomain is the parent domain of the service's live previews.
	PreviewDomain string `json:"preview_domain" yaml:"preview_domain"`
}

// citeConfigLimit bounds the file: it is a short list, not data.
const citeConfigLimit = 256 << 10

// citeConfigPoll is how often the file is looked at for a change, to tell the page.
const citeConfigPoll = 3 * time.Second

type citeConfigCache struct {
	mu     sync.Mutex
	key    string // path, size and time of the file read, or the error
	cfg    CiteConfig
	logged string
}

// MachineSpec is the machines as module.ParseMachines reads them: "name=alias|alias, …".
func (c CiteConfig) MachineSpec() string {
	names := make([]string, 0, len(c.Machines))
	for n := range c.Machines {
		names = append(names, n)
	}
	sort.Strings(names)
	parts := make([]string, 0, len(names))
	for _, n := range names {
		if as := c.Machines[n]; len(as) > 0 {
			parts = append(parts, n+"="+strings.Join(as, "|"))
		} else {
			parts = append(parts, n)
		}
	}
	return strings.Join(parts, ", ")
}

// citeConfigFile is the file the setting names, "" when none.
func (a *App) citeConfigFile() string {
	v, _ := a.cfg.Get("surface.cite_config_file")
	s, _ := v.(string)
	return strings.TrimSpace(s)
}

// fingerprint says which file, as it is now, would be read: it changes when the setting or the
// file does.
func (a *App) citeConfigFingerprint() (path, key string, err error) {
	path = a.citeConfigFile()
	if path == "" {
		return "", "", nil
	}
	fi, err := os.Stat(path)
	if err != nil {
		return path, path + "\x00" + err.Error(), err
	}
	return path, path + "\x00" + fi.ModTime().UTC().Format(time.RFC3339Nano) + "\x00" + strconv.FormatInt(fi.Size(), 10), nil
}

// CiteConfig is the Cite config as the file says now; empty when there is none or it cannot be
// read (logged once per file and error).
func (a *App) CiteConfig() CiteConfig {
	path, key, err := a.citeConfigFingerprint()
	c := &a.citeConf
	c.mu.Lock()
	defer c.mu.Unlock()
	if key == c.key && key != "" {
		return c.cfg
	}
	c.key, c.cfg = key, CiteConfig{}
	if path == "" {
		return c.cfg
	}
	fail := func(what string, err error) CiteConfig {
		if msg := path + what + err.Error(); msg != c.logged {
			c.logged = msg
			a.log.Warn("the Cite config file cannot be "+what+"; Cite runs without it", "file", path, "err", err)
		}
		return c.cfg
	}
	if err != nil {
		return fail("found", err)
	}
	raw, err := os.ReadFile(path) //nolint:gosec // the owner names the file in live settings
	if err != nil {
		return fail("read", err)
	}
	if len(raw) > citeConfigLimit {
		return fail("read", errTooLarge)
	}
	var cfg CiteConfig
	if err := yaml.Unmarshal(raw, &cfg); err != nil {
		return fail("parsed", err)
	}
	cfg.ArtifactsURL = strings.TrimRight(strings.TrimSpace(cfg.ArtifactsURL), "/")
	cfg.StorageMachine = strings.TrimSpace(cfg.StorageMachine)
	cfg.PreviewDomain = strings.Trim(strings.TrimSpace(cfg.PreviewDomain), ".")
	c.cfg, c.logged = cfg, ""
	return cfg
}

var errTooLarge = errors.New("it is larger than 256 KB")

// watchCiteConfig tells the page ("cite.config") when the file or the setting changes, so a
// page detects references with the new values without a reload.
func (a *App) watchCiteConfig(ctx context.Context) {
	_, last, _ := a.citeConfigFingerprint()
	t := time.NewTicker(citeConfigPoll)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if _, key, _ := a.citeConfigFingerprint(); key != last {
				last = key
				a.CiteConfig()
				a.bus.Publish("cite.config", map[string]any{})
			}
		}
	}
}
