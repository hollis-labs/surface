package places

import (
	"path"
	"path/filepath"
	"strings"
)

// The denylist: what Places never reads, writes, moves or deletes, whoever asks. It is a
// guard against handing a credential to a model or a page by accident, not an access
// control system. Everything is matched in lower case, on slash-separated paths.
var (
	// secretDirs are directories whose whole contents are refused.
	secretDirs = map[string]bool{".ssh": true, ".gnupg": true}
	// secretTails are refused when a path is one or ends with one.
	secretTails = []string{".aws/credentials", ".kube/config", ".docker/config.json"}
	// secretTrees are directories whose whole contents are refused: tools that keep
	// tokens in files whose names do not say so.
	secretTrees = []string{".config/gcloud", ".config/gh", ".local/share/keyrings"}
	// dotSecretNames are file name patterns refused under a dot-directory.
	dotSecretNames = []string{"auth.json", "auth-*.json", "auth_*.json", "auth.*.json", "auth.toml", "auth.y*ml", "*oauth*"}
	// secretNames are file name patterns (path.Match) refused anywhere.
	secretNames = []string{
		"*.pem", "*.key", "*.kdbx", "*.p12", "*.pfx",
		"id_rsa*", "id_dsa*", "id_ecdsa*", "id_ed25519*",
		".env", ".env.*", ".netrc", ".pgpass", ".npmrc", ".pypirc",
		"*-key", "*_key", ".credentials*", ".*credentials*",
	}
	// envExamples are the .env.* names that hold no values and stay readable.
	envExamples = map[string]bool{".env.example": true, ".env.sample": true, ".env.template": true}
)

// Sensitive reports whether a path looks like it holds a credential. p may be relative
// to a place or absolute; either separator is accepted.
func Sensitive(p string) bool {
	p = strings.ToLower(filepath.ToSlash(p))
	segs := strings.Split(strings.Trim(path.Clean(p), "/"), "/")
	name := segs[len(segs)-1]
	underDot := false
	for i, s := range segs {
		if secretDirs[s] {
			return true
		}
		if i < len(segs)-1 && strings.HasPrefix(s, ".") && s != "." && s != ".." {
			underDot = true
		}
	}
	for _, tail := range secretTails {
		if p == tail || strings.HasSuffix(p, "/"+tail) {
			return true
		}
	}
	for _, tree := range secretTrees {
		if p == tree || strings.HasPrefix(p, tree+"/") || strings.Contains(p, "/"+tree+"/") || strings.HasSuffix(p, "/"+tree) {
			return true
		}
	}
	if envExamples[name] {
		return false
	}
	for _, pat := range secretNames {
		if ok, _ := path.Match(pat, name); ok {
			return true
		}
	}
	if !underDot {
		return false
	}
	for _, pat := range dotSecretNames {
		if ok, _ := path.Match(pat, name); ok {
			return true
		}
	}
	inDot := false
	for i, s := range segs {
		if inDot && secretWord(s) {
			return true
		}
		if i < len(segs)-1 && strings.HasPrefix(s, ".") && s != "." && s != ".." {
			inDot = true
		}
	}
	return false
}

func secretWord(s string) bool {
	return strings.Contains(s, "token") || strings.Contains(s, "secret") || strings.Contains(s, "credential")
}
