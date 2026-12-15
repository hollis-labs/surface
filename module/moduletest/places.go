package moduletest

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/hollis-labs/surface/module"
)

// Places is an in-memory place registry backed by real local directories for unit-testing
// modules that call module.PlacesOf(h).
type Places struct {
	bus   *Bus
	mu    sync.RWMutex
	order []string
	items map[string]module.Place
}

var placeNotSlug = regexp.MustCompile(`[^a-z0-9]+`)

func (p *Places) ensure() {
	if p.items == nil {
		p.items = map[string]module.Place{}
	}
}

func (p *Places) List(_ context.Context) ([]module.Place, error) {
	p.mu.RLock()
	defer p.mu.RUnlock()
	out := make([]module.Place, 0, len(p.order))
	for _, id := range p.order {
		if pl, ok := p.items[id]; ok {
			out = append(out, pl)
		}
	}
	return out, nil
}

func (p *Places) Get(_ context.Context, id string) (module.Place, error) {
	p.mu.RLock()
	defer p.mu.RUnlock()
	pl, ok := p.items[id]
	if !ok {
		return module.Place{}, fmt.Errorf("%w: no place %q", module.ErrPlaceNotFound, id)
	}
	return pl, nil
}

func (p *Places) Add(_ context.Context, req module.PlaceAdd) (module.Place, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.ensure()
	host := strings.TrimSpace(req.Host)
	dir := strings.TrimSpace(req.Path)
	name := strings.TrimSpace(req.Name)
	if host == "" {
		if !filepath.IsAbs(dir) {
			return module.Place{}, errors.New("places: local path must be absolute")
		}
		dir = filepath.Clean(dir)
		if fi, err := os.Stat(dir); err != nil || !fi.IsDir() {
			return module.Place{}, fmt.Errorf("%w: %s is not a directory", module.ErrPlaceNotFound, dir)
		}
		if name == "" {
			name = filepath.Base(dir)
		}
	} else if name == "" {
		name = host + ":" + dir
	}
	id := strings.Trim(placeNotSlug.ReplaceAllString(strings.ToLower(strings.TrimSpace(req.ID)), "-"), "-")
	if id != "" {
		if _, exists := p.items[id]; exists {
			return module.Place{}, fmt.Errorf("%w: place %q", module.ErrPlaceExists, id)
		}
	} else {
		base := strings.Trim(placeNotSlug.ReplaceAllString(strings.ToLower(name), "-"), "-")
		if base == "" {
			base = "place"
		}
		id = base
		for n := 2; ; n++ {
			if _, exists := p.items[id]; !exists {
				break
			}
			id = fmt.Sprintf("%s-%d", base, n)
		}
	}
	pl := module.Place{
		ID:      id,
		Name:    name,
		Path:    dir,
		Host:    host,
		Remote:  host != "",
		Created: time.Now().UTC().Format(time.RFC3339Nano),
	}
	p.items[id] = pl
	p.order = append(p.order, id)
	if p.bus != nil {
		p.bus.Publish(module.PlacesEventTopic, map[string]any{"action": "added", "id": id})
	}
	return pl, nil
}

func (p *Places) Remove(_ context.Context, id string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if _, ok := p.items[id]; !ok {
		return fmt.Errorf("%w: no place %q", module.ErrPlaceNotFound, id)
	}
	delete(p.items, id)
	next := p.order[:0]
	for _, x := range p.order {
		if x != id {
			next = append(next, x)
		}
	}
	p.order = next
	if p.bus != nil {
		p.bus.Publish(module.PlacesEventTopic, map[string]any{"action": "removed", "id": id})
	}
	return nil
}

func (p *Places) resolveLocal(ctx context.Context, id, rel string) (string, string, error) {
	pl, err := p.Get(ctx, id)
	if err != nil {
		return "", "", err
	}
	if pl.Remote {
		return "", "", fmt.Errorf("%w: moduletest.Places only supports local places for filesystem I/O", module.ErrPlaceRemote)
	}
	clean := ""
	if rel != "" && rel != "." && rel != "/" {
		if strings.HasPrefix(rel, "/") {
			return "", "", fmt.Errorf("%w: %q is absolute", module.ErrPlaceOutside, rel)
		}
		c := path.Clean(rel)
		if c != "." {
			if !filepath.IsLocal(filepath.FromSlash(c)) {
				return "", "", fmt.Errorf("%w: %q leaves the place", module.ErrPlaceOutside, rel)
			}
			clean = c
		}
	}
	abs := pl.Path
	if clean != "" {
		abs = filepath.Join(pl.Path, filepath.FromSlash(clean))
	}
	return clean, abs, nil
}

func (p *Places) LocalPath(ctx context.Context, id, rel string) (string, error) {
	_, abs, err := p.resolveLocal(ctx, id, rel)
	return abs, err
}

func (p *Places) Stat(ctx context.Context, id, rel string) (module.PlaceStat, error) {
	clean, abs, err := p.resolveLocal(ctx, id, rel)
	if err != nil {
		return module.PlaceStat{}, err
	}
	fi, err := os.Stat(abs)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return module.PlaceStat{}, fmt.Errorf("%w: %s", module.ErrPlaceNotFound, clean)
		}
		return module.PlaceStat{}, err
	}
	return module.PlaceStat{
		Path:     clean,
		Dir:      fi.IsDir(),
		Size:     fi.Size(),
		Modified: fi.ModTime().UTC().Format(time.RFC3339),
	}, nil
}

func (p *Places) ReadDir(ctx context.Context, id, rel string, showHidden bool) ([]module.PlaceEntry, error) {
	clean, abs, err := p.resolveLocal(ctx, id, rel)
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(abs)
	if err != nil {
		return nil, err
	}
	out := make([]module.PlaceEntry, 0, len(entries))
	for _, e := range entries {
		if !showHidden && strings.HasPrefix(e.Name(), ".") {
			continue
		}
		info, infoErr := e.Info()
		if infoErr != nil {
			continue
		}
		child := e.Name()
		if clean != "" {
			child = clean + "/" + child
		}
		out = append(out, module.PlaceEntry{
			Name:     e.Name(),
			Path:     child,
			Dir:      info.IsDir(),
			Size:     info.Size(),
			Modified: info.ModTime().UTC().Format(time.RFC3339),
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Dir != out[j].Dir {
			return out[i].Dir
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	return out, nil
}

func (p *Places) ReadFile(ctx context.Context, id, rel string, opts module.PlaceReadOptions) ([]byte, bool, error) {
	clean, abs, err := p.resolveLocal(ctx, id, rel)
	if err != nil {
		return nil, false, err
	}
	limit := opts.MaxBytes
	if limit <= 0 {
		limit = 2 << 20
	}
	f, err := os.Open(abs) //nolint:gosec // test helper reads files inside the registered local place
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil, false, fmt.Errorf("%w: %s", module.ErrPlaceNotFound, clean)
		}
		return nil, false, err
	}
	defer func() { _ = f.Close() }()
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil {
		return nil, false, err
	}
	if int64(len(data)) > limit {
		return data[:limit], true, nil
	}
	return data, false, nil
}

func (p *Places) WriteFile(ctx context.Context, id, rel string, data []byte, opts module.PlaceWriteOptions) (bool, error) {
	clean, abs, err := p.resolveLocal(ctx, id, rel)
	if err != nil {
		return false, err
	}
	_, statErr := os.Stat(abs)
	exists := statErr == nil
	if exists && opts.CreateOnly {
		return false, fmt.Errorf("%w: %s", module.ErrPlaceExists, clean)
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o750); err != nil { //nolint:gosec // test helper writes inside the registered place
		return false, err
	}
	if err := os.WriteFile(abs, data, 0o600); err != nil {
		return false, err
	}
	return !exists, nil
}

func (p *Places) Mkdir(ctx context.Context, id, rel string) error {
	_, abs, err := p.resolveLocal(ctx, id, rel)
	if err != nil {
		return err
	}
	return os.MkdirAll(abs, 0o750) //nolint:gosec // test helper
}

func (p *Places) Rename(ctx context.Context, id, fromRel, toRel string) error {
	_, fromAbs, err := p.resolveLocal(ctx, id, fromRel)
	if err != nil {
		return err
	}
	_, toAbs, err := p.resolveLocal(ctx, id, toRel)
	if err != nil {
		return err
	}
	return os.Rename(fromAbs, toAbs)
}

func (p *Places) Delete(ctx context.Context, id, rel string) error {
	_, abs, err := p.resolveLocal(ctx, id, rel)
	if err != nil {
		return err
	}
	return os.Remove(abs)
}

func (p *Places) Grep(ctx context.Context, id, rel string, opts module.PlaceGrepOptions) (module.PlaceGrepResult, error) {
	_, abs, err := p.resolveLocal(ctx, id, rel)
	if err != nil {
		return module.PlaceGrepResult{}, err
	}
	pl, err := p.Get(ctx, id)
	if err != nil {
		return module.PlaceGrepResult{}, err
	}
	res := module.PlaceGrepResult{Matches: []module.PlaceGrepMatch{}}
	q := opts.Query
	if opts.CaseInsensitive {
		q = strings.ToLower(q)
	}
	_ = filepath.WalkDir(abs, func(cur string, d fs.DirEntry, werr error) error {
		if werr != nil || d.IsDir() {
			return nil //nolint:nilerr // skip unreadable test entries
		}
		res.Scanned++
		raw, rerr := os.ReadFile(cur) //nolint:gosec // test helper
		if rerr != nil || bytes.IndexByte(raw, 0) >= 0 {
			return nil //nolint:nilerr // skip unreadable or binary files
		}
		relPath, _ := filepath.Rel(pl.Path, cur)
		sc := bufio.NewScanner(bytes.NewReader(raw))
		lineNo := 0
		for sc.Scan() {
			lineNo++
			line := sc.Text()
			hay := line
			if opts.CaseInsensitive {
				hay = strings.ToLower(hay)
			}
			if strings.Contains(hay, q) {
				res.Matches = append(res.Matches, module.PlaceGrepMatch{
					Path: filepath.ToSlash(relPath),
					Line: lineNo,
					Text: line,
				})
			}
		}
		return nil
	})
	return res, nil
}

var _ module.Places = (*Places)(nil)
