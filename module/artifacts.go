package module

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"
)

// Artifacts is the artifacts service as the app's settings name it (surface.artifacts_url): the
// one place agents' output is stored and served, and the reader of the shared storage on its
// machine. Its resolve API (contract v1) turns an artifact URL, an artifact id or a path under
// the storage root into what Cite shows.
type Artifacts interface {
	// URL is the service's public URL, without a trailing slash.
	URL() string
	// Machine is the machine whose storage the service reads (surface.storage_machine, by its
	// canonical name); "" when the settings do not say.
	Machine() string
	// Resolve asks about ref (an artifact URL, "artifact:<id>" or an absolute path under the
	// storage root) and, when lines is set ("a-b", "a-" or "a"), that range of a text file.
	// ErrRefNotFound when there is nothing there; ErrNotServed when the path is not one the
	// service serves; any other error means the service could not be asked or failed.
	Resolve(ctx context.Context, ref, lines string) (Resolved, error)
	// Seat is the seat this app publishes as (from its token file, surface.artifacts_token_file);
	// "" when it has none, and then Publish refuses.
	Seat() string
	// Publish stores one file as a new artifact (or a new version of the seat's artifact with
	// the same slug) and says where it is.
	Publish(ctx context.Context, p Publish) (Published, error)
}

// Publish is one file to publish: its bytes, its name, and where it came from.
type Publish struct {
	Filename string
	Slug     string
	Title    string
	Note     string
	// SourceHost and SourcePath say where the file was (the machine and its absolute path).
	SourceHost, SourcePath string
	Body                   []byte
}

// Published is where a published file now is.
type Published struct {
	ID        string `json:"id"`
	Version   int    `json:"version"`
	Title     string `json:"title"`
	URL       string `json:"url"`
	LatestURL string `json:"latest_url"`
	EntryURL  string `json:"entry_url,omitempty"`
	Path      string `json:"path"`
	Size      int64  `json:"size"`
}

// ErrNotServed is the artifacts service's answer for a path outside what it serves.
var ErrNotServed = errors.New("surface: the artifacts service does not serve that path")

// ArtifactsOf is the Host's artifacts service, or nil when the settings name none or the Host
// does not offer it.
func ArtifactsOf(h Host) Artifacts {
	if a, ok := h.(interface{ Artifacts() Artifacts }); ok {
		return a.Artifacts()
	}
	return nil
}

// Resolved is the resolve API's answer (artifacts docs/resolve-api.md, contract v1).
type Resolved struct {
	Ref            string            `json:"ref"`
	Kind           string            `json:"kind"` // file | directory
	Title          string            `json:"title"`
	Name           string            `json:"name"`
	Type           string            `json:"type"`
	Size           int64             `json:"size"`
	Modified       string            `json:"modified"`
	Path           string            `json:"path"`
	URL            string            `json:"url"`
	RawURL         string            `json:"raw_url"`
	MappedFrom     string            `json:"mapped_from,omitempty"`
	Artifact       *ResolvedArtifact `json:"artifact,omitempty"`
	Preview        ResolvedPreview   `json:"preview"`
	Files          []ResolvedFile    `json:"files,omitempty"`
	FilesTruncated bool              `json:"files_truncated,omitempty"`
}

// ResolvedArtifact is a published artifact's record, for a reference into one.
type ResolvedArtifact struct {
	ID            string `json:"id"`
	Title         string `json:"title"`
	Version       int    `json:"version"`
	LatestVersion int    `json:"latest_version"`
	Seat          string `json:"seat"`
	SourceHost    string `json:"source_host"`
	SourcePath    string `json:"source_path"`
	Published     string `json:"published"`
	URL           string `json:"url"`
	LatestURL     string `json:"latest_url"`
	File          string `json:"file"`
}

// ResolvedPreview is a bounded preview: text lines, an image's thumbnail, or why there is none.
type ResolvedPreview struct {
	Kind         string   `json:"kind"` // text | image | none
	Lines        []string `json:"lines,omitempty"`
	Start        int      `json:"start,omitempty"`
	End          int      `json:"end,omitempty"`
	TotalLines   int      `json:"total_lines,omitempty"`
	Truncated    bool     `json:"truncated,omitempty"`
	ThumbnailURL string   `json:"thumbnail_url,omitempty"`
	Width        int      `json:"width,omitempty"`
	Height       int      `json:"height,omitempty"`
	Reason       string   `json:"reason,omitempty"`
}

// ResolvedFile is one entry of a directory or a whole artifact.
type ResolvedFile struct {
	Name string `json:"name"`
	Type string `json:"type"`
	Size int64  `json:"size"`
	Dir  bool   `json:"dir"`
	URL  string `json:"url"`
}

// Entity is what Cite shows for an answer. machine, when set, is the storage machine, shown
// with the path; full adds the record's body (the preview's text, or the file list).
func (r Resolved) Entity(machine string, full bool) RefEntity {
	name := r.Name
	if name == "" {
		name = r.Title
	}
	e := RefEntity{Title: r.Title, ChipLabel: name, URL: r.URL, UpdatedAt: r.Modified}
	if r.Kind == "file" && r.RawURL != "" {
		e.Download = withQuery(r.RawURL, "download", "1")
	}
	if e.Title == "" {
		e.Title = name
	}
	what := "File"
	if r.Kind == "directory" {
		what = "Folder"
	}
	if a := r.Artifact; a != nil {
		e.Subtitle = fmt.Sprintf("Artifact by %s, version %d", a.Seat, a.Version)
		if a.File != "" {
			e.Subtitle = fmt.Sprintf("%s in artifact %q, version %d", what, a.Title, a.Version)
		}
		if a.LatestVersion > a.Version {
			e.Status = &RefStatus{Label: fmt.Sprintf("v%d of %d", a.Version, a.LatestVersion), Tone: "warning"}
		} else {
			e.Status = &RefStatus{Label: fmt.Sprintf("v%d, latest", a.Version), Tone: "neutral"}
		}
		e.Fields = append(e.Fields, RefField{Label: "Artifact", Value: a.ID, Mono: true})
	} else {
		e.Subtitle = what + " in shared storage"
	}
	if machine != "" {
		e.Fields = append(e.Fields, RefField{Label: "Machine", Value: machine})
	}
	e.Fields = append(e.Fields, RefField{Label: "Path", Value: r.Path, Mono: true})
	if r.Kind != "directory" {
		e.Fields = append(e.Fields, RefField{Label: "Size", Value: HumanSize(r.Size)})
	}
	if r.MappedFrom != "" {
		e.Fields = append(e.Fields, RefField{Label: "Moved from", Value: r.MappedFrom, Mono: true})
	}
	switch {
	case r.Preview.Kind == "text" && len(r.Preview.Lines) > 0:
		e.Description = strings.Join(firstLines(r.Preview.Lines, 4), "\n")
		e.Preview = &RefPreview{Kind: "text", Lines: r.Preview.Lines, Start: max(1, r.Preview.Start),
			Total: r.Preview.TotalLines, Truncated: r.Preview.Truncated || r.Preview.End < r.Preview.TotalLines || r.Preview.Start > 1}
	case r.Preview.Kind == "image" && r.Preview.ThumbnailURL != "":
		e.Preview = &RefPreview{Kind: "image", Image: r.Preview.ThumbnailURL, Full: r.RawURL,
			Width: r.Preview.Width, Height: r.Preview.Height}
	}
	if e.Preview != nil {
		e.Preview.ReadAt = time.Now().UTC().Format(time.RFC3339)
	}
	if full {
		e.Body = r.body()
	}
	return e
}

func firstLines(lines []string, n int) []string {
	var out []string
	for _, l := range lines {
		if strings.TrimSpace(l) == "" {
			continue
		}
		out = append(out, l)
		if len(out) == n {
			break
		}
	}
	return out
}

// body is the record: the text preview as the file is (Markdown) or in a code block, or the
// list of files.
func (r Resolved) body() string {
	var b strings.Builder
	switch {
	case r.Preview.Kind == "text":
		text := strings.Join(r.Preview.Lines, "\n")
		lower := strings.ToLower(r.Name)
		if strings.HasSuffix(lower, ".md") || strings.HasSuffix(lower, ".markdown") {
			b.WriteString(text)
		} else {
			ticks := "```"
			for strings.Contains(text, ticks) {
				ticks += "`"
			}
			ext := ""
			if i := strings.LastIndex(lower, "."); i >= 0 {
				ext = lower[i+1:]
			}
			fmt.Fprintf(&b, "%s%s\n%s\n%s", ticks, ext, text, ticks)
		}
		if r.Preview.Truncated {
			fmt.Fprintf(&b, "\n\n…lines %d to %d of %d. The rest: [open it](%s).", r.Preview.Start, r.Preview.End, r.Preview.TotalLines, r.URL)
		}
		if len(r.Files) > 0 {
			b.WriteString("\n\n**Files**\n\n")
			r.fileList(&b)
		}
	case len(r.Files) > 0:
		r.fileList(&b)
	case r.Preview.Kind == "image" && r.Preview.ThumbnailURL != "":
		fmt.Fprintf(&b, "![%s](%s)", r.Name, r.Preview.ThumbnailURL)
	default:
		fmt.Fprintf(&b, "No preview (%s). [Open it](%s).", r.Preview.Reason, r.URL)
	}
	return b.String()
}

func (r Resolved) fileList(b *strings.Builder) {
	for _, f := range r.Files {
		name := f.Name
		if f.Dir {
			name += "/"
		}
		fmt.Fprintf(b, "- [%s](%s)\n", name, f.URL)
	}
	if r.FilesTruncated {
		b.WriteString("- …and more\n")
	}
}

// withQuery sets one query parameter on a URL, keeping the rest.
func withQuery(raw, key, value string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return raw
	}
	q := u.Query()
	q.Del("raw")
	q.Set(key, value)
	u.RawQuery = q.Encode()
	return u.String()
}

// HumanSize says a byte count the way people read it ("1.2 MB").
func HumanSize(n int64) string {
	switch {
	case n < 1<<10:
		return fmt.Sprintf("%d B", n)
	case n < 1<<20:
		return fmt.Sprintf("%.1f KB", float64(n)/(1<<10))
	case n < 1<<30:
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	}
	return fmt.Sprintf("%.1f GB", float64(n)/(1<<30))
}
