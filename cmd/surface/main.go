// Command surface generates and builds Surface apps.
//
// A Surface app is a directory with a surface.yaml: the app's name, the modules it is made
// of and where it listens. From it `surface generate` writes the Substrate manifest and
// wiring, the Surface wiring (which modules are compiled in, and in what order), a main
// and the page's module list; `surface build` then builds the page and the binary. The
// writing is the generate package's (github.com/hollis-labs/surface/generate); this command
// reads surface.yaml and resolves each module for it.
//
//	surface generate -f examples/demo/surface.yaml
//	surface build    -f examples/demo/surface.yaml
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"gopkg.in/yaml.v3"

	gen "github.com/hollis-labs/surface/generate"
)

// manifest is surface.yaml.
type manifest struct {
	// App is the binary's name; Title is how a person reads it.
	App   string `yaml:"app"`
	Title string `yaml:"title"`
	// Addr is the default listen address. It must be loopback.
	Addr string `yaml:"addr"`
	// Modules are the modules compiled in, in start order. An entry is a module id from
	// this repository's modules/ directory, or a mapping for one that lives elsewhere.
	Modules []moduleRef `yaml:"modules"`
	// Log is Substrate's logging block.
	Log map[string]any `yaml:"log"`
	// Auth is "off" (the default: one owner, loopback only) or "identity": people sign in
	// through Substrate's identity module (users, sessions, roles, API keys), and the app may
	// serve beyond loopback. The owner is made with a setup link ("<app> identity setup-link").
	Auth string `yaml:"auth"`
}

// moduleRef names a module: its id, its Go import path and its web entry.
type moduleRef struct {
	ID     string `yaml:"id"`
	Import string `yaml:"import"`
	// Web is the module's page entry. Empty means the module has no views of its own. It is
	// either a file path relative to the repository root ("modules/notes/web/index.tsx"), or
	// a package specifier starting with "@", which the generated page imports exactly as
	// written ("@acme/notes-web"). A Surface module used by an app in another repository and
	// named by id gets "@surface/modules/<id>" here: surfacePage()
	// (@hollis-labs/surface-page/vite) resolves it from the Surface module on disk.
	Web string `yaml:"web"`
}

// surfaceSpecifier is the page import of a Surface module's views in an app outside the
// Surface repository. It is not a path, so the generated file is the same on every machine.
const surfaceSpecifier = "@surface/modules/"

func (m *moduleRef) UnmarshalYAML(n *yaml.Node) error {
	if n.Kind == yaml.ScalarNode {
		m.ID = n.Value
		return nil
	}
	type plain moduleRef
	return n.Decode((*plain)(m))
}

const surfaceModule = "github.com/hollis-labs/surface"

func main() {
	if len(os.Args) < 2 {
		usage()
	}
	cmd := os.Args[1]
	fs := flag.NewFlagSet(cmd, flag.ExitOnError)
	file := fs.String("f", "surface.yaml", "the app's surface.yaml")
	skipWeb := fs.Bool("skip-web", false, "build: do not rebuild the page")
	_ = fs.Parse(os.Args[2:])
	var err error
	switch cmd {
	case "generate":
		_, err = generate(*file)
	case "build":
		err = build(*file, *skipWeb)
	default:
		usage()
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "surface:", err)
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, "usage: surface generate|build -f <app>/surface.yaml [-skip-web]")
	os.Exit(2)
}

// app is a loaded manifest with its paths resolved.
type app struct {
	manifest
	dir  string // the app's directory
	root string // the repository root (where go.mod is)
	rel  string // the app's directory, relative to the root
}

func load(file string) (*app, error) {
	raw, err := os.ReadFile(file) //nolint:gosec // the manifest path is the developer's own argument
	if err != nil {
		return nil, err
	}
	var m manifest
	dec := yaml.NewDecoder(strings.NewReader(string(raw)))
	dec.KnownFields(true)
	if err = dec.Decode(&m); err != nil {
		return nil, fmt.Errorf("%s: %w", file, err)
	}
	// The library's checks and defaults (app id, title, address, auth, module ids), before any
	// module id is used in a path below: one set of rules for this command and other callers.
	if err = m.normalize(); err != nil {
		return nil, fmt.Errorf("%s: %w", file, err)
	}
	dir, err := filepath.Abs(filepath.Dir(file))
	if err != nil {
		return nil, err
	}
	root := dir
	for {
		if _, statErr := os.Stat(filepath.Join(root, "go.mod")); statErr == nil { //nolint:gosec // walks up from the developer's manifest to the repository root
			break
		}
		up := filepath.Dir(root)
		if up == root {
			return nil, errors.New("no go.mod above " + dir)
		}
		root = up
	}
	modPath, err := gen.ModulePath(root)
	if err != nil {
		return nil, err
	}
	rel, _ := filepath.Rel(root, dir)
	a := &app{manifest: m, dir: dir, root: root, rel: filepath.ToSlash(rel)}
	for i := range a.Modules {
		r := &a.Modules[i]
		if r.Import == "" {
			// A module of this repository (or, in another repository, of Surface itself).
			local := filepath.Join(root, "modules", r.ID)
			if _, err := os.Stat(local); err == nil { //nolint:gosec // a module directory of the developer's repository; the id is checked above
				r.Import = modPath + "/modules/" + r.ID
				if r.Web == "" {
					if _, err := os.Stat(filepath.Join(local, "web", "index.tsx")); err == nil { //nolint:gosec // same module directory
						r.Web = "modules/" + r.ID + "/web/index.tsx"
					}
				}
			} else {
				r.Import = surfaceModule + "/modules/" + r.ID
				if modPath != surfaceModule && r.Web == "" {
					dir, err := surfaceDir(root)
					if err != nil {
						return nil, err
					}
					if _, err := os.Stat(filepath.Join(dir, "modules", r.ID, "web", "index.tsx")); err == nil { //nolint:gosec // the Surface module in the Go module cache; the id is checked above
						r.Web = surfaceSpecifier + r.ID
					}
				}
			}
		}
	}
	return a, nil
}

// surfaceDir is where the Surface module the app requires is on disk (the Go module cache, or a
// replace target), as `go list -m` reports it from the app's repository.
var surfaceDirs = map[string]string{}

func surfaceDir(root string) (string, error) {
	if d, ok := surfaceDirs[root]; ok {
		return d, nil
	}
	list := func() (string, error) {
		c := exec.Command("go", "list", "-m", "-f", "{{.Dir}}", surfaceModule) //nolint:gosec // fixed arguments
		c.Dir, c.Stderr = root, os.Stderr
		out, err := c.Output()
		if err != nil {
			return "", fmt.Errorf("find %s from %s (is it in go.mod?): %w", surfaceModule, root, err)
		}
		return strings.TrimSpace(string(out)), nil
	}
	d, err := list()
	if err != nil {
		return "", err
	}
	if d == "" { // required but not downloaded yet (a fresh CI checkout)
		if err = run(root, "go", "mod", "download", surfaceModule); err != nil {
			return "", fmt.Errorf("go mod download %s: %w", surfaceModule, err)
		}
		if d, err = list(); err != nil {
			return "", err
		}
		if d == "" {
			return "", fmt.Errorf("go list -m %s: no directory after go mod download", surfaceModule)
		}
	}
	surfaceDirs[root] = d
	return d, nil
}

func run(dir string, name string, args ...string) error {
	c := exec.Command(name, args...) //nolint:gosec // only go, npm and npx, with fixed arguments
	c.Dir, c.Stdout, c.Stderr = dir, os.Stdout, os.Stderr
	return c.Run()
}

// generate writes everything that follows from surface.yaml: it resolves the modules (load)
// and hands the app to the generate package.
func generate(file string) (*app, error) {
	a, err := load(file)
	if err != nil {
		return nil, err
	}
	err = gen.Generate(context.Background(), a.root, a.dir, a.spec(), gen.Options{Stdout: os.Stdout, Stderr: os.Stderr})
	if err != nil {
		return nil, fmt.Errorf("%s: %w", file, err)
	}
	fmt.Printf("generated %s: %d modules\n", a.App, len(a.Modules))
	return a, nil
}

// spec is the app as the generate package takes it: surface.yaml's fields with every module
// resolved (Import and Web empty before load resolves them). surface.yaml declares no app
// metadata, so the page keeps its defaults.
func (m *manifest) spec() gen.App {
	mods := make([]gen.Module, len(m.Modules))
	for i, r := range m.Modules {
		mods[i] = gen.Module{ID: r.ID, Import: r.Import, Web: r.Web}
	}
	return gen.App{Name: m.App, Title: m.Title, Addr: m.Addr, Auth: m.Auth, Log: m.Log, Modules: mods}
}

// normalize checks the manifest with the generate package's rules and takes its defaults.
func (m *manifest) normalize() error {
	s := m.spec()
	if err := gen.Normalize(&s); err != nil {
		return err
	}
	m.Title, m.Addr, m.Auth = s.Title, s.Addr, s.Auth
	return nil
}

// viteConfigs are where an app's Vite config may be, relative to the repository root, in the
// order they are tried: web/vite.config.ts (this repository, Basalisk, Studio) or the root's
// vite.config.ts (the page at the root, as the surface-desk preset lays an app out). Either
// must honor SURFACE_OUT, the directory the binary embeds.
var viteConfigs = []string{"web/vite.config.ts", "vite.config.ts"}

// viteConfig is the app's Vite config, relative to root.
func viteConfig(root string) (string, error) {
	for _, c := range viteConfigs {
		if _, err := os.Stat(filepath.Join(root, c)); err == nil { //nolint:gosec // fixed names under the developer's repository
			return c, nil
		}
	}
	return "", fmt.Errorf("build the page: no %s in %s", strings.Join(viteConfigs, " or "), root)
}

// build generates, builds the page into the app's webui/dist, then builds the binary.
func build(file string, skipWeb bool) error {
	a, err := generate(file)
	if err != nil {
		return err
	}
	if !skipWeb {
		// The page's packages are installed at the repository root, so that a module's web
		// code (modules/<id>/web) resolves them as the core's (web/) does.
		if _, err := os.Stat(filepath.Join(a.root, "node_modules")); err != nil {
			if err := run(a.root, "npm", "ci"); err != nil {
				return fmt.Errorf("npm ci: %w", err)
			}
		}
		config, err := viteConfig(a.root)
		if err != nil {
			return err
		}
		c := exec.Command("npx", "vite", "build", "--config", config) //nolint:gosec // one of two fixed config paths
		c.Dir, c.Stdout, c.Stderr = a.root, os.Stdout, os.Stderr
		c.Env = append(os.Environ(), "SURFACE_APP="+a.App, "SURFACE_OUT="+filepath.Join(a.dir, "webui", "dist"))
		if err := c.Run(); err != nil {
			return fmt.Errorf("build the page: %w", err)
		}
	}
	out := filepath.Join(a.root, "bin", a.App)
	if err := run(a.root, "go", "build", "-o", out, "./"+a.rel); err != nil {
		return fmt.Errorf("go build: %w", err)
	}
	fmt.Println("built", out)
	return nil
}
