// Package generate writes a Surface app's generated files from an explicit description of the
// app: its name, the modules it is made of (already resolved to Go import paths and page
// entries, in start order) and the page's app metadata (home view, menu, developer-only views).
//
// It is the library behind `surface generate`, which reads surface.yaml and resolves each
// module before calling [Generate]. Another tool may describe an app its own way and call
// [Generate] with the result: this package never decides which modules an app has or where
// they come from.
//
// For an app in appDir of the repository at root, [Generate] writes:
//
//	<appDir>/substrate.yaml           Substrate's manifest; then runs `substrate generate`,
//	                                  which writes <appDir>/substrate_wiring.go
//	<appDir>/surface_wiring.go        the modules' blank imports and start order
//	<appDir>/main.go                  the app's main (app.Main)
//	<appDir>/webui/embed.go           the embedded page (and webui/dist/.gitkeep)
//	<root>/web/src/generated/<app>.ts the page's app, module list and app metadata (meta)
//
// The same inputs always give the same bytes, and a file whose content is unchanged is not
// rewritten.
package generate

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"

	"gopkg.in/yaml.v3"
)

// Module is one module compiled into the app. Every field is resolved by the caller.
type Module struct {
	// ID is the module's id: lower case letters, digits and dashes, starting with a letter.
	ID string
	// Import is the module's Go package path, blank-imported by surface_wiring.go.
	Import string
	// Web is the module's page entry, or "" when the module has no views of its own. It is a
	// path relative to the repository root (for example "modules/notes/web/index.tsx"), or a
	// bare package specifier starting with "@" (for example "@example/notes"), which is
	// imported as it is.
	Web string
}

// Menu is the app's declaration of its desk menu: groups, where each view goes, and pins.
//
// A declared menu is the whole menu. It replaces the page's built-in groups (the page's
// DEFAULT_NAV_GROUPS: workspace, knowledge, operations, previews, system and their subgroups),
// which apply only to an app that declares no menu; so a group an item or a group's Parent
// names must be one of Groups, built-in ids included. A view the declaration does not place is
// not in the menu (it keeps its palette command), unless its module's View.Group hint names a
// declared group. Generate refuses an item in an undeclared group, a group whose parent is not
// declared, and groups whose parents make a cycle.
type Menu struct {
	Groups []MenuGroup
	Items  []MenuItem
	Pins   []MenuPin
}

// MenuGroup is a group of the menu. Parent is another group's ID, or "" for a top-level group.
type MenuGroup struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Parent string `json:"parent,omitempty"`
	Order  int    `json:"order"`
}

// MenuItem places a view in the menu: in Group (a group's ID, or "" for the top level), at
// Order, optionally Hidden, optionally under another Title.
type MenuItem struct {
	View   string `json:"view"`
	Group  string `json:"group,omitempty"`
	Order  int    `json:"order"`
	Hidden bool   `json:"hidden,omitempty"`
	Title  string `json:"title,omitempty"`
}

// MenuPin is a pinned entry of the menu: a view opened with Args, drawn with Icon and Label.
// Args must encode as JSON.
type MenuPin struct {
	View  string         `json:"view"`
	Args  map[string]any `json:"args,omitempty"`
	Icon  string         `json:"icon,omitempty"`
	Label string         `json:"label,omitempty"`
}

// App describes the app to generate.
type App struct {
	// Name is the binary's name: lower case letters, digits and dashes, starting with a letter.
	// Title is how a person reads it ("" = Name).
	Name, Title string
	// Addr is the default listen address ("" = 127.0.0.1:8190).
	Addr string
	// Auth is "" or "off" (one owner, loopback only) or "identity" (people sign in through
	// Substrate's identity module).
	Auth string
	// Log is Substrate's logging block (nil = level info, text format).
	Log map[string]any
	// Modules are the modules compiled in, in start order. Empty builds the core alone; ids are unique.
	Modules []Module
	// Home is the view the page opens on an empty desk ("" = none).
	Home string
	// Menu is the app's menu declaration. Nil means the app declares none, and the page keeps
	// its own defaults.
	Menu *Menu
	// DevOnly are the ids of views shown only in developer mode.
	DevOnly []string
}

// Options are how the files are written, not what is in the app.
type Options struct {
	// Source names the file the app was described in, in each generated file's header
	// ("" = "surface.yaml").
	Source string
	// Command names the command that generates, in substrate.yaml's header
	// ("" = "surface generate").
	Command string
	// SkipSubstrate skips running `substrate generate` after writing substrate.yaml, for a
	// caller that runs it itself (or a test with no Substrate to run).
	SkipSubstrate bool
	// Stdout and Stderr receive `substrate generate`'s output. Nil discards it; on failure its
	// error output is part of the returned error.
	Stdout, Stderr io.Writer
}

// DefaultAddr is the listen address of an app that names none.
const DefaultAddr = "127.0.0.1:8190"

var idRe = regexp.MustCompile(`^[a-z][a-z0-9-]{0,39}$`)

// ValidID reports whether id is a valid app or module id.
func ValidID(id string) bool { return idRe.MatchString(id) }

// Generate writes the app's generated files for the app in appDir (absolute, or relative to
// root) of the Go module whose go.mod is in root, and runs `substrate generate` unless
// opts.SkipSubstrate. It checks the app first and writes nothing when it is not valid.
func Generate(ctx context.Context, root, appDir string, a App, opts Options) error {
	if err := Normalize(&a); err != nil {
		return err
	}
	for _, m := range a.Modules {
		if m.Import == "" {
			return fmt.Errorf("app %s: module %q has no import path", a.Name, m.ID)
		}
	}
	if opts.Source == "" {
		opts.Source = "surface.yaml"
	}
	if opts.Command == "" {
		opts.Command = "surface generate"
	}
	root, err := filepath.Abs(root)
	if err != nil {
		return err
	}
	if !filepath.IsAbs(appDir) {
		appDir = filepath.Join(root, appDir)
	}
	appDir = filepath.Clean(appDir)
	rel, err := filepath.Rel(root, appDir)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return fmt.Errorf("app directory %s is not inside %s", appDir, root)
	}
	modPath, err := ModulePath(root)
	if err != nil {
		return err
	}
	pkg := appPackage(modPath, filepath.ToSlash(rel))

	sub, err := substrateManifest(a, opts)
	if err != nil {
		return err
	}
	webTS, err := pageSource(root, a, opts)
	if err != nil {
		return err
	}

	subFile := filepath.Join(appDir, "substrate.yaml")
	if err := write(subFile, sub); err != nil {
		return err
	}
	if !opts.SkipSubstrate {
		if err := substrateGenerate(ctx, root, subFile, opts); err != nil {
			return err
		}
	}
	if err := write(filepath.Join(appDir, "surface_wiring.go"), wiringSource(a, opts)); err != nil {
		return err
	}
	if err := write(filepath.Join(appDir, "main.go"), mainSource(a.Name, pkg, opts.Source)); err != nil {
		return err
	}
	if err := write(filepath.Join(appDir, "webui", "embed.go"), embedSource(opts)); err != nil {
		return err
	}
	keep := filepath.Join(appDir, "webui", "dist", ".gitkeep")
	if _, err := os.Stat(keep); err != nil { //nolint:gosec // a generated file inside the app's directory
		if err := write(keep, ""); err != nil {
			return err
		}
	}
	return write(filepath.Join(root, "web", "src", "generated", a.Name+".ts"), webTS)
}

// Normalize checks a and fills its defaults (Title, Addr; Auth "off" becomes ""), as Generate
// does first. It needs only the modules' ids, not their resolution: a caller that resolves
// modules itself (surface generate) calls it before using an id, then fills Import and Web.
// Generate also refuses a module with no Import. Normalizing twice changes nothing.
func Normalize(a *App) error {
	if !idRe.MatchString(a.Name) {
		return fmt.Errorf("app name %q: must be lower case letters, digits and dashes, starting with a letter", a.Name)
	}
	if a.Title == "" {
		a.Title = a.Name
	}
	if a.Addr == "" {
		a.Addr = DefaultAddr
	}
	switch a.Auth {
	case "", "off":
		a.Auth = ""
	case "identity":
	default:
		return fmt.Errorf("app %s: auth %q: must be off or identity", a.Name, a.Auth)
	}
	seen := map[string]bool{}
	for _, m := range a.Modules {
		if !idRe.MatchString(m.ID) {
			return fmt.Errorf("app %s: module id %q is not valid", a.Name, m.ID)
		}
		if seen[m.ID] {
			return fmt.Errorf("app %s: module %q is listed twice", a.Name, m.ID)
		}
		seen[m.ID] = true
	}
	return checkMeta(a)
}

// checkMeta checks the app metadata's own consistency. View ids are not checked against the
// modules: views are declared by the modules (and the core) at run time.
func checkMeta(a *App) error {
	fail := func(format string, args ...any) error {
		return fmt.Errorf("app %s: "+format, append([]any{a.Name}, args...)...)
	}
	if strings.TrimSpace(a.Home) != a.Home {
		return fail("home %q has surrounding spaces", a.Home)
	}
	seen := map[string]bool{}
	for _, v := range a.DevOnly {
		if v == "" {
			return fail("an empty dev-only view id")
		}
		if seen[v] {
			return fail("dev-only view %q is listed twice", v)
		}
		seen[v] = true
	}
	if a.Menu == nil {
		return nil
	}
	groups := map[string]bool{}
	for _, g := range a.Menu.Groups {
		if g.ID == "" {
			return fail("a menu group has no id")
		}
		if groups[g.ID] {
			return fail("menu group %q is declared twice", g.ID)
		}
		groups[g.ID] = true
	}
	parent := map[string]string{}
	for _, g := range a.Menu.Groups {
		if g.Parent == g.ID {
			return fail("menu group %q is its own parent", g.ID)
		}
		if g.Parent != "" && !groups[g.Parent] {
			return fail("menu group %q: its parent %q is not a declared group", g.ID, g.Parent)
		}
		parent[g.ID] = g.Parent
	}
	for _, g := range a.Menu.Groups {
		seen := map[string]bool{g.ID: true}
		for p := parent[g.ID]; p != ""; p = parent[p] {
			if seen[p] {
				return fail("menu group %q: its parents make a cycle (%s)", g.ID, cyclePath(g.ID, parent))
			}
			seen[p] = true
		}
	}
	items := map[string]bool{}
	for _, it := range a.Menu.Items {
		if it.View == "" {
			return fail("a menu item has no view")
		}
		if items[it.View] {
			return fail("menu item %q is placed twice", it.View)
		}
		items[it.View] = true
		if it.Group != "" && !groups[it.Group] {
			return fail("menu item %q: group %q is not a declared group", it.View, it.Group)
		}
	}
	for _, p := range a.Menu.Pins {
		if p.View == "" {
			return fail("a menu pin has no view")
		}
	}
	return nil
}

// cyclePath names the groups from id round its parent cycle, for an error ("a › b › a").
func cyclePath(id string, parent map[string]string) string {
	path := []string{id}
	seen := map[string]bool{id: true}
	for p := parent[id]; p != ""; p = parent[p] {
		path = append(path, p)
		if seen[p] {
			break
		}
		seen[p] = true
	}
	return strings.Join(path, " › ")
}

// appPackage is the Go import path of the app's directory, rel (slash-separated, relative to the
// root of the Go module modPath): the module path itself when the app sits beside go.mod
// (rel "."), never "<module>/.".
func appPackage(modPath, rel string) string {
	if rel == "." || rel == "" {
		return modPath
	}
	return modPath + "/" + rel
}

// ModulePath is the module path in root's go.mod.
func ModulePath(root string) (string, error) {
	raw, err := os.ReadFile(filepath.Join(root, "go.mod")) //nolint:gosec // the repository's own go.mod
	if err != nil {
		return "", err
	}
	for _, line := range strings.Split(string(raw), "\n") {
		if strings.HasPrefix(line, "module ") {
			return strings.TrimSpace(strings.TrimPrefix(line, "module ")), nil
		}
	}
	return "", errors.New("no module line in " + filepath.Join(root, "go.mod"))
}

func substrateManifest(a App, opts Options) (string, error) {
	logging := a.Log
	if logging == nil {
		logging = map[string]any{"level": "info", "format": "text"}
	}
	// telemetry is off until its setting (or HOLLIS_OTEL_ENABLED / <APP>_OTEL_ENABLED) turns it
	// on; its settings are in the app's Settings, under Integrations.
	subModules := []string{"database", "cli", "telemetry"}
	subConfig := map[string]any{
		"logging":  logging,
		"httphost": map[string]any{"addr": a.Addr},
		// Relative: the binary joins it onto the app's data directory at boot.
		"database": map[string]any{"sqlite": map[string]any{"path": "surface.db"}},
	}
	if a.Auth == "identity" {
		subModules = append(subModules, "auth", "identity")
		subConfig["auth"] = map[string]any{"mode": "enforce"}
		// key_file is relative, joined onto the data directory at boot like the database.
		subConfig["identity"] = map[string]any{"key_file": "identity-signing.key", "setup": "offline"}
	}
	sub := map[string]any{
		"app": a.Name, "variant": "app-host", "profiles": []string{"minimal"},
		"modules": map[string]any{"add": subModules},
		"config":  subConfig,
	}
	y, err := yaml.Marshal(sub)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("# Generated by `%s` from %s; DO NOT EDIT.\n# Substrate supplies the shell (config, logging, health, HTTP host, database, CLI skeleton).\n# The app's own settings are not here: they live in its database and change live.\n", opts.Command, opts.Source) + string(y), nil
}

func substrateGenerate(ctx context.Context, root, file string, opts Options) error {
	c := exec.CommandContext(ctx, "go", "run", "github.com/hollis-labs/substrate/cmd/substrate", "generate", "-f", file) //nolint:gosec // fixed arguments and the app's own substrate.yaml
	var errOut bytes.Buffer
	c.Dir, c.Stdout, c.Stderr = root, opts.Stdout, opts.Stderr
	if c.Stderr == nil {
		c.Stderr = &errOut
	}
	if err := c.Run(); err != nil {
		if msg := strings.TrimSpace(errOut.String()); msg != "" {
			return fmt.Errorf("substrate generate: %w: %s", err, msg)
		}
		return fmt.Errorf("substrate generate: %w", err)
	}
	return nil
}

func wiringSource(a App, opts Options) string {
	var imports, ids strings.Builder
	for _, m := range a.Modules {
		fmt.Fprintf(&imports, "\t_ %q\n", m.Import)
		fmt.Fprintf(&ids, "%q, ", m.ID)
	}
	return fmt.Sprintf(`// Code generated by surface from %s; DO NOT EDIT.

package main

import (
%s)

const (
	surfaceApp   = %q
	surfaceTitle = %q
	surfaceAuth  = %q
)

// surfaceModules is the start order.
var surfaceModules = []string{%s}
`, opts.Source, imports.String(), a.Name, a.Title, a.Auth, strings.TrimSuffix(ids.String(), ", "))
}

// mainSource is the app's generated main.go for the app name whose directory is the Go
// package pkg: it imports the app's own webui package.
func mainSource(name, pkg, source string) string {
	return fmt.Sprintf(`// Code generated by surface from %s; DO NOT EDIT.

// Command %s is a Surface app: the Surface core plus the modules %s lists.
package main

import (
	"github.com/hollis-labs/surface/app"

	"%s/webui"
)

func main() {
	assets, _ := webui.Assets()
	app.Main(app.Config{
		Name: surfaceApp, Title: surfaceTitle, Modules: surfaceModules, Auth: surfaceAuth,
		SubstrateModules: substrateModules, SubstrateConfigJSON: substrateConfigJSON,
		Assets: assets,
	})
}
`, source, name, source, pkg)
}

func embedSource(opts Options) string {
	return `// Code generated by surface from ` + opts.Source + `; DO NOT EDIT.

// Package webui embeds the app's built page (dist/).
package webui

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var embedded embed.FS

// Assets returns the built page rooted at dist/, or nil when the page was not built: an
// unbuilt tree holds only dist/.gitkeep, which still compiles.
func Assets() (fs.FS, error) {
	sub, err := fs.Sub(embedded, "dist")
	if err != nil {
		return nil, err
	}
	if _, err := fs.Stat(sub, "index.html"); err != nil {
		return nil, nil
	}
	return sub, nil
}
`
}

// pageMeta is the page's app metadata as web/src/generated/<app>.ts exports it (AppMeta in
// the page SDK).
type pageMeta struct {
	Home    *string   `json:"home"`
	Menu    *pageMenu `json:"menu"`
	DevOnly []string  `json:"devOnly"`
}

type pageMenu struct {
	Groups []MenuGroup `json:"groups"`
	Items  []MenuItem  `json:"items"`
	Pins   []MenuPin   `json:"pins"`
}

// metaJSON is the app metadata as indented JSON: null or empty where the app declares nothing.
func metaJSON(a App) (string, error) {
	m := pageMeta{DevOnly: a.DevOnly}
	if m.DevOnly == nil {
		m.DevOnly = []string{}
	}
	if a.Home != "" {
		m.Home = &a.Home
	}
	if a.Menu != nil {
		m.Menu = &pageMenu{Groups: a.Menu.Groups, Items: a.Menu.Items, Pins: a.Menu.Pins}
		if m.Menu.Groups == nil {
			m.Menu.Groups = []MenuGroup{}
		}
		if m.Menu.Items == nil {
			m.Menu.Items = []MenuItem{}
		}
		if m.Menu.Pins == nil {
			m.Menu.Pins = []MenuPin{}
		}
	}
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(m); err != nil {
		return "", fmt.Errorf("app %s: metadata: %w", a.Name, err)
	}
	return strings.TrimSuffix(b.String(), "\n"), nil
}

// pageSource is web/src/generated/<app>.ts: which modules' views are compiled into the app's
// page, and the app's metadata.
func pageSource(root string, a App, opts Options) (string, error) {
	var web strings.Builder
	fmt.Fprintf(&web, "// Code generated by surface from %s; DO NOT EDIT.\nimport type { AppMeta, ModuleWeb } from \"@hollis-labs/surface-page/sdk\"\n", opts.Source)
	var entries []string
	genDir := filepath.Join(root, "web", "src", "generated")
	for i, m := range a.Modules {
		if m.Web == "" {
			continue
		}
		spec := m.Web
		if !strings.HasPrefix(spec, "@") {
			rel, err := filepath.Rel(genDir, filepath.Join(root, strings.TrimSuffix(m.Web, filepath.Ext(m.Web))))
			if err != nil {
				return "", err
			}
			spec = filepath.ToSlash(rel)
		}
		fmt.Fprintf(&web, "import m%d from %q\n", i, spec)
		entries = append(entries, fmt.Sprintf("  %q: m%d,", m.ID, i))
	}
	meta, err := metaJSON(a)
	if err != nil {
		return "", err
	}
	fmt.Fprintf(&web, "\nexport const app = { name: %q, title: %q }\n\nexport const modules: Record<string, ModuleWeb> = {\n%s\n}\n", a.Name, a.Title, strings.Join(entries, "\n"))
	fmt.Fprintf(&web, "\nexport const meta: AppMeta = %s\n", meta)
	return web.String(), nil
}

func write(path, body string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil { //nolint:gosec // source directories in the developer's repository
		return err
	}
	if old, err := os.ReadFile(path); err == nil && string(old) == body { //nolint:gosec // a generated file inside the app's directory
		return nil
	}
	return os.WriteFile(path, []byte(body), 0o644) //nolint:gosec // generated source files are world-readable like the rest of the repository
}
