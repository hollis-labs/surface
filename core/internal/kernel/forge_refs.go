package kernel

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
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

	// The written forms the page reads (web/src/cite/core/kinds/forge.ts), for an id given here
	// in one of them: owner/repo#N and owner/repo@sha (with or without a forge prefix), the
	// forges' pull request and commit URLs, and name#N for a repository in the Cite config's
	// repo_shortcuts.
	forgePRWrittenRe     = regexp.MustCompile(`^(?:(github|gitlab|gitea):)?([\w-][\w.-]*)/([\w-][\w.-]*)#(\d{1,7})$`)
	forgeCommitWrittenRe = regexp.MustCompile(`^(?:(github|gitlab|gitea):)?([\w-][\w.-]*)/([\w-][\w.-]*)@([0-9a-fA-F]{7,40})$`)
	forgeURLRe           = regexp.MustCompile(`(?i)^https?://(?:www\.)?([a-z0-9.-]+)/([\w-][\w.-]*)/([\w-][\w.-]*)((?:/[\w.%~+-]+)*)/?(?:[?#].*)?$`)
	forgeShortcutRe      = regexp.MustCompile(`^([A-Za-z0-9][\w.-]{0,99})#(\d{1,7})$`)
	forgeShortcutOwnerRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9-]{0,38}$`)
)

// forgeHosts are the forges whose URLs are read, with the path to a pull request and a commit.
var forgeHosts = map[string]struct{ host, pr, commit string }{
	"github.com":   {"github", "pull", "commit"},
	"gitlab.com":   {"gitlab", "-/merge_requests", "-/commit"},
	"codeberg.org": {"gitea", "pulls", "commit"},
}

// Pure digits after @ are a version or a number, not a commit (as the page reads it).
var allDigitsRe = regexp.MustCompile(`^\d+$`)

// forgeURL reads a pull request or commit URL as a canonical id of that kind ("pr" or
// "commit"); "" when it is not one.
func forgeURL(raw, want string) string {
	m := forgeURLRe.FindStringSubmatch(raw)
	if m == nil {
		return ""
	}
	spec, ok := forgeHosts[strings.ToLower(m[1])]
	if !ok {
		return ""
	}
	repo := spec.host + ":" + m[2] + "/" + strings.TrimSuffix(m[3], ".git")
	rest := m[4]
	switch want {
	case "pr":
		if num, ok := strings.CutPrefix(rest, "/"+spec.pr+"/"); ok {
			num, _, _ = strings.Cut(num, "/")
			if n, err := strconv.Atoi(num); err == nil && n > 0 && len(num) <= 7 {
				return fmt.Sprintf("%s#%d", repo, n)
			}
		}
	case "commit":
		if sha, ok := strings.CutPrefix(rest, "/"+spec.commit+"/"); ok && forgeSHARe.MatchString(sha) {
			return repo + "@" + strings.ToLower(sha)
		}
	}
	return ""
}

var forgeSHARe = regexp.MustCompile(`(?i)^[0-9a-f]{7,40}$`)

// repoShortcutOwners reads repo_shortcuts as the page does: name to owner, leaving out a name
// listed under two owners, since it is ambiguous.
func repoShortcutOwners(list []string) map[string]string {
	owners := map[string]string{}
	ambiguous := map[string]bool{}
	for _, entry := range list {
		for _, raw := range strings.FieldsFunc(entry, func(r rune) bool { return r == ',' || r == ' ' || r == '\t' || r == '\n' }) {
			parts := strings.Split(strings.TrimSpace(raw), "/")
			if len(parts) != 2 || !forgeShortcutOwnerRe.MatchString(parts[0]) || !forgeShortcutRe.MatchString(parts[1]+"#1") {
				continue
			}
			owner, name := parts[0], parts[1]
			if prior, ok := owners[name]; ok && prior != owner {
				ambiguous[name] = true
			}
			owners[name] = owner
		}
	}
	for name := range ambiguous {
		delete(owners, name)
	}
	return owners
}

// writtenPR reads a pull request written without settings (owner/repo#N, with or without a forge
// prefix, or a forge URL) as github:owner/repo#N or its GitLab or Gitea form; "" otherwise.
func writtenPR(id string) string {
	if forgePRCanonRe.MatchString(id) {
		return id
	}
	if m := forgePRWrittenRe.FindStringSubmatch(id); m != nil {
		host := m[1]
		if host == "" {
			host = "github"
		}
		return fmt.Sprintf("%s:%s/%s#%s", host, m[2], m[3], m[4])
	}
	if strings.Contains(id, "://") {
		return forgeURL(id, "pr")
	}
	return ""
}

// parseForgeRef is a forge kind's Parse: a written reference it recognizes without settings
// (a repository shortcut needs the Cite config, which a parser does not read).
func parseForgeRef(written func(string) string, canon *regexp.Regexp) func(string, string) (string, bool) {
	return func(ref, _ string) (string, bool) {
		id := written(strings.TrimSpace(ref))
		return id, id != "" && canon.MatchString(id)
	}
}

// normalizePR maps a written pull request to github:owner/repo#N (or its GitLab or Gitea form).
func (a *App) normalizePR(id string) string {
	if pr := writtenPR(id); pr != "" {
		return pr
	}
	if m := forgeShortcutRe.FindStringSubmatch(id); m != nil && a.cfg != nil {
		if owner := repoShortcutOwners(a.CiteConfig().RepoShortcuts)[m[1]]; owner != "" {
			return fmt.Sprintf("github:%s/%s#%s", owner, m[1], m[2])
		}
	}
	return id
}

// normalizeCommit maps a written commit to github:owner/repo@sha (or its GitLab or Gitea form).
func normalizeCommit(id string) string {
	if forgeCommitCanonRe.MatchString(id) {
		return id
	}
	if m := forgeCommitWrittenRe.FindStringSubmatch(id); m != nil && !allDigitsRe.MatchString(m[4]) {
		host := m[1]
		if host == "" {
			host = "github"
		}
		return fmt.Sprintf("%s:%s/%s@%s", host, m[2], m[3], strings.ToLower(m[4]))
	}
	if strings.Contains(id, "://") {
		return forgeURL(id, "commit")
	}
	return id
}

// forgeResolver resolves read-only pull request and commit previews against GitHub's REST API.
type forgeResolver struct {
	api    string
	client *http.Client
	app    *App

	mu sync.Mutex
	// quiet holds, per token source ("dir:<owner>", "file", "none"), when GitHub may be asked
	// again after a rate limit: one org's exhausted token does not stall the others.
	quiet map[string]time.Time
}

func newForgeResolver(a *App) *forgeResolver {
	return &forgeResolver{
		api:    "https://api.github.com",
		client: &http.Client{Timeout: 10 * time.Second},
		app:    a,
		quiet:  map[string]time.Time{},
	}
}

// githubOwnerRe is a GitHub user or organization name: what may name a file in the token directory.
var githubOwnerRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9-]{0,38}$`)

// githubTokenRe is one token: printable, no spaces, nothing that could split a header.
var githubTokenRe = regexp.MustCompile(`^[\x21-\x7e]+$`)

// settingPath reads a path setting, trimmed; "" when unset.
func (f *forgeResolver) settingPath(key string) string {
	v, ok := f.app.cfg.Get(key)
	if !ok {
		return ""
	}
	path, _ := v.(string)
	return strings.TrimSpace(path)
}

// token picks the read-only token for a repository's owner, and names where it came from (the
// key its rate limit is kept under). First surface.github_token_dir/<owner> (one token per
// org, since GitHub App and fine-grained tokens each reach one org), tried as written and in
// lower case; then the single surface.github_token_file (or the older design.github_token_file);
// then none.
func (f *forgeResolver) token(owner string) (tok, source string) {
	if dir := f.settingPath("surface.github_token_dir"); dir != "" && githubOwnerRe.MatchString(owner) {
		names := []string{owner}
		if lower := strings.ToLower(owner); lower != owner {
			names = append(names, lower)
		}
		for _, name := range names {
			raw, err := os.ReadFile(filepath.Join(dir, name)) //nolint:gosec // the owner's token directory; name is checked above
			if err != nil {
				continue
			}
			if t := strings.TrimSpace(string(raw)); githubTokenRe.MatchString(t) {
				return t, "dir:" + strings.ToLower(owner)
			}
		}
	}
	for _, key := range []string{"surface.github_token_file", "design.github_token_file"} {
		path := f.settingPath(key)
		if path == "" {
			continue
		}
		if raw, rerr := os.ReadFile(path); rerr == nil { //nolint:gosec // token file path configured by the owner in live settings
			if t := strings.TrimSpace(string(raw)); t != "" {
				return t, "file"
			}
		}
	}
	// No ambient GITHUB_TOKEN/GH_TOKEN: the server's environment token may reach far more than
	// a read-only preview should, and anyone with the UI (agents too) could read private repos
	// through it. Without a token, previews are of public repos only.
	return "", "none"
}

var (
	errForgeNotFound = errors.New("forge: not found")
	errForgeRefused  = errors.New("forge: GitHub rate limited or refused")
)

// getJSON reads one GitHub API path for a repository of owner, with owner's token.
func (f *forgeResolver) getJSON(ctx context.Context, owner, path string, out any) error {
	tok, source := f.token(owner)
	f.mu.Lock()
	if time.Now().Before(f.quiet[source]) {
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
		if f.quiet == nil {
			f.quiet = map[string]time.Time{}
		}
		f.quiet[source] = time.Now().Add(2 * time.Minute)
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
	err := f.getJSON(ctx, owner, fmt.Sprintf("/repos/%s/%s/pulls/%d", url.PathEscape(owner), url.PathEscape(repo), num), &pr)
	if errors.Is(err, errForgeNotFound) {
		// owner/repo#N may be an issue rather than a pull request: fall back to issues/N so it still links cleanly.
		var iss ghIssuePreview
		ierr := f.getJSON(ctx, owner, fmt.Sprintf("/repos/%s/%s/issues/%d", url.PathEscape(owner), url.PathEscape(repo), num), &iss)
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
	err := f.getJSON(ctx, owner, fmt.Sprintf("/repos/%s/%s/commits/%s", url.PathEscape(owner), url.PathEscape(repo), url.PathEscape(sha)), &co)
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
			Parse: parseForgeRef(writtenPR, forgePRCanonRe),
			ID:    forgePRCanonRe,
			Form:  "github:owner/repo#N",
			Normalize: func(_ context.Context, _ module.Host, id string) string {
				return a.normalizePR(id)
			},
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
			Parse: parseForgeRef(normalizeCommit, forgeCommitCanonRe),
			ID:    forgeCommitCanonRe,
			Form:  "github:owner/repo@sha",
			Normalize: func(_ context.Context, _ module.Host, id string) string {
				return normalizeCommit(id)
			},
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
