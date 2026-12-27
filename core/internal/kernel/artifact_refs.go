package kernel

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/hollis-labs/surface/module"
)

// The artifacts service (module.Artifacts), from the Cite config file (artifacts_url,
// storage_machine, preview_domain) and the token file setting, read at each use. Cite resolves artifact
// URLs and ids and live preview addresses through it, and Files resolves paths on the storage
// machine through it. Nothing here is a literal host: every address comes from the settings.

const artifactsTimeout = 8 * time.Second

var (
	// artifactIDRe is an artifact id, its version and file: what "artifact:<id>" carries.
	artifactIDRe = regexp.MustCompile(`^(?:seat|project)/[a-z0-9][a-z0-9-]{0,63}/\d{4}-\d{2}-\d{2}-[a-z0-9][a-z0-9-]{0,79}(?:/(?:v[1-9][0-9]{0,6}|latest)(?:/[^\x00\n]*)?)?$|^shared/\d{4}-\d{2}-\d{2}-[a-z0-9][a-z0-9-]{0,79}(?:/(?:v[1-9][0-9]{0,6}|latest)(?:/[^\x00\n]*)?)?$`)
	// seatTokenRe is an artifacts seat token; the seat is its middle part.
	seatTokenRe = regexp.MustCompile(`^art1_([a-z0-9][a-z0-9-]{0,63})_[A-Za-z0-9_-]{43}$`)
	// previewRefRe is a live preview reference: its name (the first label of its address), then
	// the page cited on it, if any: path, query and fragment as the page writes them
	// (myapp/folio/?a=1#b). The bare name is the preview's root.
	previewRefRe = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?(?:/[\x21-\x7e]{0,1000})?$`)
)

type artifactsClient struct {
	app    *App
	client *http.Client
}

func (a *App) artifactsClient() *artifactsClient {
	if a.artifacts == nil {
		a.artifacts = &artifactsClient{app: a, client: &http.Client{Timeout: artifactsTimeout}}
	}
	return a.artifacts
}

func (c *artifactsClient) setting(key string) string {
	v, _ := c.app.cfg.Get("surface." + key)
	s, _ := v.(string)
	return strings.TrimSpace(s)
}

// service is the configured service, or nil.
func (c *artifactsClient) service() module.Artifacts {
	conf := c.app.CiteConfig()
	base := conf.ArtifactsURL
	if u, err := url.Parse(base); base == "" || err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil
	}
	ms := module.ParseMachines(conf.MachineSpec(), c.setting("this_machine"))
	machine := conf.StorageMachine
	if canon, ok := ms.Lookup(machine); ok {
		machine = canon
	}
	return artifactsService{c: c, base: base, machine: machine}
}

type artifactsService struct {
	c       *artifactsClient
	base    string
	machine string
}

func (s artifactsService) URL() string { return s.base }

// token is the seat token from surface.artifacts_token_file, read at each use: one line,
// art1_<seat>_<secret>. "" when there is none or it is not one.
func (s artifactsService) token() (tok, seat string) {
	file := s.c.setting("artifacts_token_file")
	if file == "" {
		return "", ""
	}
	raw, err := os.ReadFile(file) //nolint:gosec // the owner names the token file in live settings
	if err != nil {
		return "", ""
	}
	tok = strings.TrimSpace(string(raw))
	m := seatTokenRe.FindStringSubmatch(tok)
	if m == nil {
		return "", ""
	}
	return tok, m[1]
}

func (s artifactsService) Seat() string {
	_, seat := s.token()
	return seat
}

func (s artifactsService) Publish(ctx context.Context, p module.Publish) (module.Published, error) {
	tok, seat := s.token()
	if seat == "" {
		return module.Published{}, errors.New("this app has no seat token for the artifacts service (the surface.artifacts_token_file setting)")
	}
	q := url.Values{"scope": {"seat"}, "slug": {p.Slug}, "filename": {p.Filename}}
	for k, v := range map[string]string{"title": p.Title, "note": p.Note, "source_host": p.SourceHost, "source_path": p.SourcePath} {
		if v != "" {
			q.Set(k, v)
		}
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.base+"/api/publish?"+q.Encode(), bytes.NewReader(p.Body))
	if err != nil {
		return module.Published{}, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/octet-stream")
	res, err := (&http.Client{Timeout: 2 * time.Minute}).Do(req)
	if err != nil {
		return module.Published{}, fmt.Errorf("the artifacts service did not answer: %w", err)
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusCreated && res.StatusCode != http.StatusOK {
		var e struct {
			Error string `json:"error"`
		}
		_ = json.NewDecoder(res.Body).Decode(&e)
		return module.Published{}, fmt.Errorf("the artifacts service refused the publish (%s): %s", res.Status, e.Error)
	}
	var out module.Published
	return out, json.NewDecoder(res.Body).Decode(&out)
}
func (s artifactsService) Machine() string { return s.machine }

func (s artifactsService) get(ctx context.Context, path string, q url.Values, out any) error {
	u := s.base + path
	if len(q) > 0 {
		u += "?" + q.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	res, err := s.c.client.Do(req)
	if err != nil {
		return fmt.Errorf("the artifacts service did not answer: %w", err)
	}
	defer func() { _ = res.Body.Close() }()
	switch res.StatusCode {
	case http.StatusOK:
		return json.NewDecoder(res.Body).Decode(out)
	case http.StatusNotFound:
		return module.ErrRefNotFound
	case http.StatusForbidden:
		return module.ErrNotServed
	}
	var e struct {
		Error string `json:"error"`
	}
	_ = json.NewDecoder(res.Body).Decode(&e)
	return fmt.Errorf("the artifacts service answered %s %s", res.Status, e.Error)
}

func (s artifactsService) Resolve(ctx context.Context, ref, lines string) (module.Resolved, error) {
	q := url.Values{"ref": {ref}}
	if lines != "" {
		q.Set("lines", lines)
	}
	var r module.Resolved
	err := s.get(ctx, "/api/resolve", q, &r)
	return r, err
}

type livePreview struct {
	Name    string    `json:"name"`
	Host    string    `json:"host"`
	Port    int       `json:"port"`
	Seat    string    `json:"seat"`
	Note    string    `json:"note"`
	Expires time.Time `json:"expires"`
	URL     string    `json:"url"`
	Expired bool      `json:"expired"`
}

func (s artifactsService) previews(ctx context.Context) ([]livePreview, error) {
	var out struct {
		Previews []livePreview `json:"previews"`
	}
	err := s.get(ctx, "/api/previews", nil, &out)
	return out.Previews, err
}

// artifactRef is what an "artifact" reference asks the service: an id as "artifact:<id>", a URL
// as it is when it is one of the service's own.
func artifactRef(base, id string) (string, bool) {
	if artifactIDRe.MatchString(id) {
		return "artifact:" + id, true
	}
	if base != "" && (strings.HasPrefix(id, base+"/a/") || strings.HasPrefix(id, base+"/fs/")) {
		return id, true
	}
	return "", false
}

func artifactRefs(a *App) []module.RefKind {
	c := a.artifactsClient()
	ready := func(context.Context, module.Host) bool { return c.service() != nil }
	resolveOne := func(ctx context.Context, id string, full bool) (module.RefEntity, error) {
		s := c.service()
		if s == nil {
			return module.RefEntity{}, module.ErrRefNotFound
		}
		ref, ok := artifactRef(s.URL(), id)
		if !ok {
			return module.Unavailable(id, module.RefUnsupported,
				"This is not an artifact of the artifacts service the Cite config file names."), nil
		}
		r, err := s.Resolve(ctx, ref, "")
		switch {
		case err == nil:
			return r.Entity("", full), nil
		case errors.Is(err, module.ErrRefNotFound):
			return module.RefEntity{}, module.ErrRefNotFound
		case errors.Is(err, module.ErrNotServed):
			return module.Unavailable(id, module.RefOutside, "The artifacts service does not serve this."), nil
		}
		return module.Unavailable(id, module.RefUnreachable, err.Error()+". Try again in a moment."), nil
	}
	return []module.RefKind{
		{
			Kind: "artifact", Label: "Artifact", Ready: ready,
			Resolve: func(ctx context.Context, _ module.Host, ids []string) (map[string]module.RefEntity, error) {
				out := map[string]module.RefEntity{}
				for _, id := range ids {
					if e, err := resolveOne(ctx, id, false); err == nil {
						out[id] = e
					}
				}
				return out, nil
			},
			Record: func(ctx context.Context, _ module.Host, id string) (module.RefEntity, error) {
				return resolveOne(ctx, id, true)
			},
		},
		{
			// A live preview, by name: only its address and whether the service has it live
			// now. Nothing is fetched from the dev server.
			//
			// Its id shape is checked here rather than as the kind's ID: almost any lower-case word
			// or relative path fits it, so as an ID it would claim bare references meant for
			// other kinds (an entity card's "owner/repo#12" or "web/src/a.ts"). A preview in an
			// entity card is named explicitly (artifact.preview:<name>) or with that hint.
			Kind: "artifact.preview", Label: "Live preview",
			Ready: func(ctx context.Context, h module.Host) bool {
				return ready(ctx, h) && c.app.CiteConfig().PreviewDomain != ""
			},
			Resolve: func(ctx context.Context, _ module.Host, all []string) (map[string]module.RefEntity, error) {
				out := map[string]module.RefEntity{}
				ids := make([]string, 0, len(all))
				for _, id := range all {
					if previewRefRe.MatchString(id) {
						ids = append(ids, id)
					} else {
						out[id] = module.Unavailable(id, module.RefUnsupported, "This app does not preview this form of live preview.")
					}
				}
				if len(ids) == 0 {
					return out, nil
				}
				s, ok := c.service().(artifactsService)
				if !ok {
					return nil, errors.New("no artifacts service is configured")
				}
				ps, err := s.previews(ctx)
				if err != nil {
					return nil, err
				}
				byName := map[string]livePreview{}
				for _, p := range ps {
					byName[p.Name] = p
				}
				domain := c.app.CiteConfig().PreviewDomain
				for _, id := range ids {
					// Live or expired is the preview's, by name; the address opened is the page cited.
					name, rest := id, ""
					if i := strings.IndexByte(id, '/'); i >= 0 {
						name, rest = id[:i], id[i:]
					}
					p, ok := byName[name]
					if !ok {
						continue
					}
					label, url := name+"."+domain, p.URL
					if rest != "" {
						url = strings.TrimRight(p.URL, "/") + rest
						if path, _, _ := strings.Cut(strings.SplitN(rest, "#", 2)[0], "?"); path != "/" {
							label += path
						}
					}
					e := module.RefEntity{Title: label, ChipLabel: label, URL: url,
						Subtitle: "Live preview of a dev server, registered by " + p.Seat, Description: p.Note,
						Fields: []module.RefField{{Label: "Serves", Value: fmt.Sprintf("%s:%d", p.Host, p.Port), Mono: true}}}
					if p.Expired || !p.Expires.After(time.Now()) {
						e.Status = &module.RefStatus{Label: "expired", Tone: "warning"}
					} else {
						e.Status = &module.RefStatus{Label: "live", Tone: "success"}
						e.Fields = append(e.Fields, module.RefField{Label: "Until", Value: p.Expires.UTC().Format(time.RFC3339)})
					}
					out[id] = e
				}
				return out, nil
			},
		},
	}
}
