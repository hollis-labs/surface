package api

import (
	"io/fs"
	"net/http"
	"path"
	"strings"
)

// spa serves the built page: a file when the path names one, index.html otherwise.
func spa(assets fs.FS) http.Handler {
	if assets == nil {
		return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			http.Error(w, "This binary was built without its page. Build the web app, then the binary.", http.StatusNotFound)
		})
	}
	files := http.FileServerFS(assets)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if p == "" {
			p = "index.html"
		}
		if f, err := assets.Open(p); err == nil {
			_ = f.Close()
			if strings.HasPrefix(p, "assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				w.Header().Set("Cache-Control", "no-cache")
			}
			files.ServeHTTP(w, r)
			return
		}
		if _, err := fs.Stat(assets, "index.html"); err != nil {
			http.Error(w, "This binary was built without its page. Build the web app, then the binary.", http.StatusNotFound)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		r2 := r.Clone(r.Context())
		r2.URL.Path = "/"
		files.ServeHTTP(w, r2)
	})
}

// PublicPage serves only the sign-in shell, static files and build metadata.
// No kernel is selected for requests without a verified account.
func PublicPage(assets fs.FS) http.Handler {
	mux := http.NewServeMux()
	version := readVersion(assets)
	mux.HandleFunc("GET /api/version", func(w http.ResponseWriter, _ *http.Request) { ok(w, version) })
	mux.HandleFunc("GET /api/", http.NotFound)
	mux.HandleFunc("GET /readyz", http.NotFound)
	mux.Handle("GET /", spa(assets))
	return guard(mux)
}
