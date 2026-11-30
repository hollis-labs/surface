package kernel

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/hollis-labs/surface/module"
)

var (
	// Owner and repo: GitHub's characters, not starting with a dot (so never "." or "..").
	// The page detects GitLab and Gitea references too (web/src/cite/core/kinds/forge.ts); they
	// are accepted here so they are answered as unsupported, not as missing.
	forgePRCanonRe     = regexp.MustCompile(`^(github|gitlab|gitea):([\w-][\w.-]*)/([\w-][\w.-]*)#(\d{1,7})$`)
	forgeCommitCanonRe = regexp.MustCompile(`^(github|gitlab|gitea):([\w-][\w.-]*)/([\w-][\w.-]*)@([0-9a-f]{7,40})$`)
)

// forgeResolver resolves read-only pull request and commit previews against GitHub's REST API.
type forgeResolver struct {
	api    string
	client *http.Client
	app    *App

	mu    sync.Mutex
	quiet time.Time
}

func newForgeResolver(a *App) *forgeResolver {
	return &forgeResolver{
		api:    "https://api.github.com",
		client: &http.Client{Timeout: 10 * time.Second},
		app:    a,
	}
}

func (f *forgeResolver) token() string {
	for _, key := range []string{"surface.github_token_file", "design.github_token_file"} {
		v, ok := f.app.cfg.Get(key)
		if !ok {
			continue
		}
		path, _ := v.(string)
		path = strings.TrimSpace(path)
		if path == "" {
			continue
		}
		if raw, rerr := os.ReadFile(path); rerr == nil { //nolint:gosec // token file path configured by the owner in live settings
			if tok := strings.TrimSpace(string(raw)); tok != "" {
				return tok
			}
		}
	}
	// No ambient GITHUB_TOKEN/GH_TOKEN: the server's environment token may reach far more than
	// a read-only preview should, and anyone with the UI (agents too) could read private repos
	// through it. Without a token file, previews are of public repos only.
	return ""
}

var (
	errForgeNotFound = errors.New("forge: not found")
	errForgeRefused  = errors.New("forge: GitHub rate limited or refused")
)

func (f *forgeResolver) getJSON(ctx context.Context, path string, out any) error {
	f.mu.Lock()
	if time.Now().Before(f.quiet) {
		f.mu.Unlock()
		return errForgeRefused
	}
	f.mu.Unlock()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(f.api, "/")+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	tok := f.token()
	if tok != "" {
		req.Header.Set("Authorization", "Bearer "+tok)
	}
	res, err := f.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode == http.StatusUnauthorized && tok != "" {
		// A bad or expired token: public refs still resolve without it.
		_ = res.Body.Close()
		req.Header.Del("Authorization")
		if res, err = f.client.Do(req); err != nil {
			return err
		}
		defer func() { _ = res.Body.Close() }()
	}
	switch {
	case res.StatusCode == http.StatusNotFound || res.StatusCode == http.StatusUnprocessableEntity:
		return errForgeNotFound
	case res.StatusCode == http.StatusTooManyRequests ||
		(res.StatusCode == http.StatusForbidden && res.Header.Get("X-RateLimit-Remaining") == "0"):
		// Rate limited: wait it out. A plain 403 (SSO, no access to this repo) is this ref only.
		f.mu.Lock()
		f.quiet = time.Now().Add(2 * time.Minute)
		f.mu.Unlock()
		return errForgeRefused
	case res.StatusCode == http.StatusForbidden || res.StatusCode == http.StatusUnauthorized:
		return errForgeNotFound
	case res.StatusCode/100 != 2:
		return fmt.Errorf("GitHub answered %s", res.Status)
	}
	return json.NewDecoder(res.Body).Decode(out)
}

type ghPullPreview struct {
	Number       int    `json:"number"`
	Title        string `json:"title"`
	Body         string `json:"body"`
	State        string `json:"state"`
	Draft        bool   `json:"draft"`
	Merged       bool   `json:"merged"`
	MergedAt     string `json:"merged_at"`
	UpdatedAt    string `json:"updated_at"`
	HTMLURL      string `json:"html_url"`
	Additions    int    `json:"additions"`
	Deletions    int    `json:"deletions"`
	ChangedFiles int    `json:"changed_files"`
	Mergeable    *bool  `json:"mergeable"`
	User         struct {
		Login string `json:"login"`
	} `json:"user"`
	Head struct {
		Ref string `json:"ref"`
		SHA string `json:"sha"`
	} `json:"head"`
	Base struct {
		Ref string `json:"ref"`
	} `json:"base"`
}

type ghIssuePreview struct {
	Number    int    `json:"number"`
	Title     string `json:"title"`
	Body      string `json:"body"`
	State     string `json:"state"`
	UpdatedAt string `json:"updated_at"`
	HTMLURL   string `json:"html_url"`
	User      struct {
		Login string `json:"login"`
	} `json:"user"`
}

type ghCommitPreview struct {
	SHA     string `json:"sha"`
	HTMLURL string `json:"html_url"`
	Commit  struct {
		Message string `json:"message"`
		Author  struct {
			Name string `json:"name"`
			Date string `json:"date"`
		} `json:"author"`
	} `json:"commit"`
	Author struct {
		Login string `json:"login"`
	} `json:"author"`
	Stats struct {
		Additions int `json:"additions"`
		Deletions int `json:"deletions"`
		Total     int `json:"total"`
	} `json:"stats"`
	Files []struct {
		Filename string `json:"filename"`
	} `json:"files"`
}

func clipPreviewText(s string, limit int) string {
	s = strings.TrimSpace(s)
	if len(s) <= limit {
		return s
	}
	cut := limit
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}
	return strings.TrimSpace(s[:cut]) + "…"
}

func (f *forgeResolver) resolvePROne(ctx context.Context, owner, repo string, num int) (module.RefEntity, bool, error) {
	var pr ghPullPreview
	err := f.getJSON(ctx, fmt.Sprintf("/repos/%s/%s/pulls/%d", url.PathEscape(owner), url.PathEscape(repo), num), &pr)
	if errors.Is(err, errForgeNotFound) {
		// owner/repo#N may be an issue rather than a pull request: fall back to issues/N so it still links cleanly.
		var iss ghIssuePreview
		ierr := f.getJSON(ctx, fmt.Sprintf("/repos/%s/%s/issues/%d", url.PathEscape(owner), url.PathEscape(repo), num), &iss)
		if errors.Is(ierr, errForgeNotFound) {
			return module.RefEntity{}, false, nil
		}
		if ierr != nil {
			return module.RefEntity{}, false, ierr
		}
		tone := "success"
		if iss.State == "closed" {
			tone = "neutral"
		}
		var fields []module.RefField
		if iss.User.Login != "" {
			fields = append(fields, module.RefField{Label: "Author", Value: "@" + iss.User.Login})
		}
		fields = append(fields, module.RefField{Label: "Kind", Value: "Issue"})
		htmlURL := iss.HTMLURL
		if htmlURL == "" {
			htmlURL = fmt.Sprintf("https://github.com/%s/%s/issues/%d", owner, repo, num)
		}
		return module.RefEntity{
			Title:       iss.Title,
			Subtitle:    fmt.Sprintf("%s/%s#%d", owner, repo, num),
			Description: clipPreviewText(iss.Body, 360),
			Status:      &module.RefStatus{Label: iss.State, Tone: tone},
			Fields:      fields,
			UpdatedAt:   iss.UpdatedAt,
			URL:         htmlURL,
		}, true, nil
	}
	if err != nil {
		return module.RefEntity{}, false, err
	}

	status := &module.RefStatus{Label: "open", Tone: "success"}
	switch {
	case pr.Merged || pr.MergedAt != "":
		status = &module.RefStatus{Label: "merged", Tone: "info"}
	case pr.State == "closed":
		status = &module.RefStatus{Label: "closed", Tone: "danger"}
	case pr.Draft:
		status = &module.RefStatus{Label: "draft", Tone: "neutral"}
	}

	var fields []module.RefField
	if pr.User.Login != "" {
		fields = append(fields, module.RefField{Label: "Author", Value: "@" + pr.User.Login})
	}
	if pr.Head.Ref != "" && pr.Base.Ref != "" {
		fields = append(fields, module.RefField{Label: "Branch", Value: pr.Head.Ref + " → " + pr.Base.Ref, Mono: true})
	}
	if pr.Additions > 0 || pr.Deletions > 0 || pr.ChangedFiles > 0 {
		filesWord := "files"
		if pr.ChangedFiles == 1 {
			filesWord = "file"
		}
		fields = append(fields, module.RefField{
			Label: "Size",
			Value: fmt.Sprintf("+%d −%d in %d %s", pr.Additions, pr.Deletions, pr.ChangedFiles, filesWord),
			Mono:  true,
		})
	}
	if pr.State == "open" && pr.Mergeable != nil && !*pr.Mergeable {
		fields = append(fields, module.RefField{Label: "Merge", Value: "Has conflicts"})
	}

	updated := pr.UpdatedAt
	if pr.MergedAt != "" {
		updated = pr.MergedAt
	}
	htmlURL := pr.HTMLURL
	if htmlURL == "" {
		htmlURL = fmt.Sprintf("https://github.com/%s/%s/pull/%d", owner, repo, num)
	}
	return module.RefEntity{
		Title:       pr.Title,
		Subtitle:    fmt.Sprintf("%s/%s#%d", owner, repo, num),
		Description: clipPreviewText(pr.Body, 360),
		Status:      status,
		Fields:      fields,
		UpdatedAt:   updated,
		URL:         htmlURL,
	}, true, nil
}

func (f *forgeResolver) resolveCommitOne(ctx context.Context, owner, repo, sha string) (module.RefEntity, bool, error) {
	var co ghCommitPreview
	err := f.getJSON(ctx, fmt.Sprintf("/repos/%s/%s/commits/%s", url.PathEscape(owner), url.PathEscape(repo), url.PathEscape(sha)), &co)
	if errors.Is(err, errForgeNotFound) {
		return module.RefEntity{}, false, nil
	}
	if err != nil {
		return module.RefEntity{}, false, err
	}
	short := sha
	if len(co.SHA) >= 7 {
		short = co.SHA[:7]
	} else if len(short) > 7 {
		short = short[:7]
	}
	first, rest, _ := strings.Cut(strings.TrimSpace(co.Commit.Message), "\n")
	if first == "" {
		first = short
	}
	var fields []module.RefField
	if co.Author.Login != "" {
		fields = append(fields, module.RefField{Label: "Author", Value: "@" + co.Author.Login})
	} else if co.Commit.Author.Name != "" {
		fields = append(fields, module.RefField{Label: "Author", Value: co.Commit.Author.Name})
	}
	fields = append(fields, module.RefField{Label: "SHA", Value: short, Mono: true})
	if co.Stats.Total > 0 || len(co.Files) > 0 {
		filesWord := "files"
		if len(co.Files) == 1 {
			filesWord = "file"
		}
		fields = append(fields, module.RefField{
			Label: "Size",
			Value: fmt.Sprintf("+%d −%d in %d %s", co.Stats.Additions, co.Stats.Deletions, len(co.Files), filesWord),
			Mono:  true,
		})
	}
	htmlURL := co.HTMLURL
	if htmlURL == "" {
		htmlURL = fmt.Sprintf("https://github.com/%s/%s/commit/%s", owner, repo, sha)
	}
	return module.RefEntity{
		Title:       first,
		Subtitle:    fmt.Sprintf("%s/%s@%s", owner, repo, short),
		Description: clipPreviewText(rest, 360),
		Fields:      fields,
		UpdatedAt:   co.Commit.Author.Date,
		URL:         htmlURL,
	}, true, nil
}

func coreRefs(a *App) []module.RefKind {
	if a.forge == nil {
		a.forge = newForgeResolver(a)
	}
	f := a.forge
	return []module.RefKind{
		{
			Kind:  "forge.pr",
			Label: "Pull request",
			ID:    forgePRCanonRe,
			Resolve: func(ctx context.Context, _ module.Host, ids []string) (map[string]module.RefEntity, error) {
				out := make(map[string]module.RefEntity, len(ids))
				var firstErr error
				for _, id := range ids {
					m := forgePRCanonRe.FindStringSubmatch(id)
					if m == nil {
						continue
					}
					if m[1] != "github" {
						out[id] = forgeElsewhere(m[1], fmt.Sprintf("%s/%s#%s", m[2], m[3], m[4]), "pull request")
						continue
					}
					num, err := strconv.Atoi(m[4])
					if err != nil || num <= 0 {
						continue
					}
					ent, ok, rerr := f.resolvePROne(ctx, m[2], m[3], num)
					if rerr != nil {
						if firstErr == nil {
							firstErr = rerr
						}
						continue
					}
					if ok {
						out[id] = ent
					}
				}
				if len(out) == 0 && firstErr != nil {
					return nil, firstErr
				}
				return out, nil
			},
		},
		{
			Kind:  "forge.commit",
			Label: "Commit",
			ID:    forgeCommitCanonRe,
			Resolve: func(ctx context.Context, _ module.Host, ids []string) (map[string]module.RefEntity, error) {
				out := make(map[string]module.RefEntity, len(ids))
				var firstErr error
				for _, id := range ids {
					m := forgeCommitCanonRe.FindStringSubmatch(id)
					if m == nil {
						continue
					}
					if m[1] != "github" {
						out[id] = forgeElsewhere(m[1], fmt.Sprintf("%s/%s@%s", m[2], m[3], m[4][:min(7, len(m[4]))]), "commit")
						continue
					}
					ent, ok, rerr := f.resolveCommitOne(ctx, m[2], m[3], m[4])
					if rerr != nil {
						if firstErr == nil {
							firstErr = rerr
						}
						continue
					}
					if ok {
						out[id] = ent
					}
				}
				if len(out) == 0 && firstErr != nil {
					return nil, firstErr
				}
				return out, nil
			},
		},
	}
}

// forgeElsewhere answers a reference on a forge previews do not read yet (GitLab, Gitea): it is
// real, so it is not "not found"; the page still links to it on its site.
func forgeElsewhere(host, label, what string) module.RefEntity {
	name := map[string]string{"gitlab": "GitLab", "gitea": "Gitea"}[host]
	return module.Unavailable(label, module.RefUnsupported,
		fmt.Sprintf("Previews come from GitHub only. Open this %s %s on its site.", name, what))
}
