package places

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/hollis-labs/surface/module"
)

const (
	remoteTimeout     = 30 * time.Second
	remoteGrepTimeout = 90 * time.Second
	remoteListBytes   = 4 << 20
	remoteGrepBytes   = 2 << 20
)

// Runner executes argv on a remote host. The production runner uses the system ssh client;
// tests may inject a fake or local sh runner.
type Runner interface {
	Run(ctx context.Context, host string, argv []string, stdin []byte, limit int) (RunResult, error)
}

// RunResult is the bounded result of one remote command execution.
type RunResult struct {
	Out       []byte
	Stderr    string
	Code      int
	Truncated bool
}

type sshRunner struct{}

func shQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'" }

func commandLine(argv []string) string {
	q := make([]string, len(argv))
	for i, a := range argv {
		q[i] = shQuote(a)
	}
	return strings.Join(q, " ")
}

func sshControlPath() string {
	if runtime.GOOS == "windows" {
		return ""
	}
	// macOS Unix domain socket paths are capped at 104 bytes; %C expands to a 40-char hash.
	dir := filepath.Join(os.TempDir(), fmt.Sprintf("sf-ssh-%d", os.Getuid()))
	if len(dir)+42 > 96 {
		dir = filepath.Join("/tmp", fmt.Sprintf("sf-ssh-%d", os.Getuid()))
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return ""
	}
	return filepath.Join(dir, "%C")
}

func sshArgs(host string, argv []string) []string {
	args := []string{
		"-o", "BatchMode=yes",
		"-o", "ConnectTimeout=8",
		"-o", "ServerAliveInterval=15",
		"-o", "ServerAliveCountMax=2",
	}
	if cp := sshControlPath(); cp != "" {
		args = append(args,
			"-o", "ControlMaster=auto",
			"-o", "ControlPersist=60",
			"-o", "ControlPath="+cp,
		)
	}
	args = append(args, "--", host, commandLine(argv))
	return args
}

func sshPath() string {
	if p, err := exec.LookPath("ssh"); err == nil {
		return p
	}
	return "/usr/bin/ssh"
}

func (sshRunner) Run(ctx context.Context, host string, argv []string, stdin []byte, limit int) (RunResult, error) {
	if !hostOK.MatchString(host) {
		return RunResult{}, fmt.Errorf("%w: %q is not an ssh host", module.ErrPlaceRemote, host)
	}
	cmd := exec.CommandContext(ctx, sshPath(), sshArgs(host, argv)...) //nolint:gosec // host validated and every remote arg shell-quoted
	return ExecuteCommand(cmd, stdin, limit)
}

// ExecuteCommand runs cmd with bounded stdout and stderr buffers.
func ExecuteCommand(cmd *exec.Cmd, stdin []byte, limit int) (RunResult, error) {
	out := &capped{max: limit}
	errOut := &capped{max: 16 << 10}
	cmd.Stdout, cmd.Stderr = out, errOut
	if stdin != nil {
		cmd.Stdin = bytes.NewReader(stdin)
	}
	err := cmd.Run()
	res := RunResult{Out: out.buf.Bytes(), Stderr: errOut.buf.String(), Truncated: out.over}
	var ee *exec.ExitError
	if errors.As(err, &ee) {
		res.Code = ee.ExitCode()
		return res, nil
	}
	return res, err
}

type capped struct {
	buf  bytes.Buffer
	max  int
	over bool
}

func (c *capped) Write(p []byte) (int, error) {
	if room := c.max - c.buf.Len(); room < len(p) {
		c.over = true
		if room > 0 {
			c.buf.Write(p[:room])
		}
		return len(p), nil
	}
	return c.buf.Write(p)
}

// remoteScript executes every remote operation. It is fixed text: dynamic values arrive
// only as positional parameters ($1 op, $2 base root, $3 cleaned rel, $4 follow "1"/"0",
// $5 expected realpath, followed by operation-specific arguments).
//
// Exit codes:
//
//	3  root is not a directory          4  path escapes the root
//	5  not found or broken symlink      6  directory/file type mismatch
//	7  already exists                   8  directory is not empty
//	9  not a regular file               10 resolved path changed between check and action
//	11 exceeds size limit               12 binary file (refused replace)
//	13 destination parent missing       14 moving directory into itself
//	120 remote lacks required POSIX/GNU utilities
const remoteScript = `set -u
unset CDPATH
op=$1 base=$2 rel=$3 follow=$4 want=$5
shift 5
case $base in "~") base=$HOME ;; "~/"*) base=$HOME/${base#"~/"} ;; esac
B=$(cd -P -- "$base" 2>/dev/null && pwd -P) || exit 3
rp() {
	p=$1 t=
	while [ ! -e "$p" ]; do
		[ -L "$p" ] && return 5
		t=/${p##*/}$t
		p=${p%/*}
		[ -n "$p" ] || p=/
	done
	if [ -d "$p" ]; then
		r=$(cd -P -- "$p" && pwd -P) || return 5
	elif [ -L "$p" ]; then
		r=$(realpath -- "$p" 2>/dev/null || readlink -f -- "$p") || return 120
	else
		d=${p%/*}
		[ -n "$d" ] || d=/
		r=$(cd -P -- "$d" && pwd -P) || return 5
		r=${r%/}/${p##*/}
	fi
	[ "$r" = / ] && [ -n "$t" ] && r=
	printf '%s\n' "$r$t"
}
inside() {
	[ "$B" = / ] && return 0
	case $1 in "$B" | "$B"/*) return 0 ;; esac
	return 1
}
at() {
	if [ -z "$1" ]; then
		T=$B
	elif [ "$2" = 1 ]; then
		T=$(rp "$B/$1") || exit $?
	else
		T=$B/$1
		T=$(rp "${T%/*}") || exit $?
		T=${T%/}/${1##*/}
	fi
	inside "$T" || exit 4
}
at "$rel" "$follow"
[ -z "$want" ] || [ "$T" = "$want" ] || exit 10
nuls() { head -c 8000 -- "$1" | tr -dc '\000' | wc -c | tr -d ' '; }
mtime() { stat -c %Y -- "$1" 2>/dev/null || stat -f %m -- "$1" 2>/dev/null || printf 0; }
case $op in
stat)
	if [ "$follow" != 1 ] && [ -L "$T" ]; then k=l
	elif [ -d "$T" ]; then k=d
	elif [ -f "$T" ]; then k=f
	elif [ -e "$T" ]; then k=o
	else k=m
	fi
	s=0 n=0 mt=0
	if [ "$k" = f ]; then
		s=$(wc -c <"$T" | tr -d ' ')
		n=$(nuls "$T")
		mt=$(mtime "$T")
	elif [ "$k" = d ]; then
		mt=$(mtime "$T")
	fi
	printf '%s\t%s\t%s\t%s\t%s' "$k" "$s" "$n" "$mt" "$T"
	;;
list)
	[ -e "$T" ] || exit 5
	[ -d "$T" ] || exit 6
	printf '%s\0' "$T"
	if find / -maxdepth 0 -printf '' 2>/dev/null; then
		find "$T/" -mindepth 1 -maxdepth 1 -printf '%y\t%Y\t%s\t%T@\t%f\0' 2>/dev/null | head -c "$1"
	else
		for item in "$T"/* "$T"/.[!.]* "$T"/..?*; do
			[ -e "$item" ] || [ -L "$item" ] || continue
			name=${item##*/}
			sym=0
			[ -L "$item" ] && sym=1
			if [ -d "$item" ]; then
				yt=d; sz=0
			elif [ -f "$item" ]; then
				yt=f; sz=$(wc -c <"$item" 2>/dev/null | tr -d ' ')
			else
				yt=o; sz=0
			fi
			lt=$yt
			[ "$sym" = 1 ] && lt=l
			mt=$(mtime "$item")
			printf '%s\t%s\t%s\t%s\t%s\0' "$lt" "$yt" "$sz" "$mt" "$name"
		done | head -c "$1"
	fi
	;;
raw)
	[ -e "$T" ] || exit 5
	[ -d "$T" ] && exit 6
	[ -f "$T" ] || exit 9
	head -c "$1" -- "$T"
	;;
grep)
	[ -e "$T" ] || exit 5
	depth=$1 files=$2 limit=$3 mode=$4 icase=$5 glob=$6 q=$7
	case $mode in F | E) ;; *) exit 2 ;; esac
	walk() {
		find "$T" -maxdepth "$depth" \( -type d \( -name .git -o -name .hg -o -name .svn -o -name node_modules \
			-o -name .venv -o -name __pycache__ -o -name .cache -o -iname .ssh -o -iname .gnupg \) -prune \) \
			-o \( -type f -size -1025k "$@" ! -iname '*.pem' ! -iname '*.key' ! -iname '*.kdbx' ! -iname '*.p12' \
			! -iname '*.pfx' ! -iname 'id_rsa*' ! -iname 'id_dsa*' ! -iname 'id_ecdsa*' ! -iname 'id_ed25519*' \
			! -iname .env ! -iname '.env.*' ! -iname .netrc ! -iname .pgpass ! -iname .npmrc ! -iname .pypirc -print \)
	}
	count=0
	matched=0
	if [ -n "$glob" ]; then list=$(walk -name "$glob" 2>/dev/null); else list=$(walk 2>/dev/null); fi
	printf '%s\n' "$list" | while IFS= read -r f; do
		[ -n "$f" ] || continue
		[ "$count" -ge "$files" ] && break
		count=$((count + 1))
		if [ "$icase" = 1 ]; then
			out=$(grep -HnIi "-$mode" -e "$q" -- "$f" 2>/dev/null || true)
		else
			out=$(grep -HnI "-$mode" -e "$q" -- "$f" 2>/dev/null || true)
		fi
		[ -n "$out" ] && printf '%s\n' "$out"
	done | head -n "$limit"
	;;
write)
	createonly=$1 allowbin=$2 max=$3
	[ -d "$T" ] && exit 6
	if [ -e "$T" ]; then
		[ "$createonly" = 1 ] && exit 7
		[ -f "$T" ] || exit 9
		if [ "$allowbin" != 1 ]; then
			[ "$(nuls "$T")" = 0 ] || exit 12
		fi
		perm=$(stat -c %a -- "$T" 2>/dev/null || stat -f %Lp -- "$T") || exit 120
		tmp=$(mktemp "${T%/*}/.${T##*/}.XXXXXX") || exit 1
		if head -c "$max" >"$tmp" && chmod "$perm" "$tmp" && mv -f -- "$tmp" "$T"; then
			printf replaced
		else
			rm -f -- "$tmp"
			exit 1
		fi
	else
		mkdir -p -- "${T%/*}" || exit 1
		(set -C && head -c "$max" >"$T") 2>/dev/null || { [ -e "$T" ] && exit 7; exit 1; }
		printf created
	fi
	;;
mkdir)
	{ [ -e "$T" ] || [ -L "$T" ]; } && exit 7
	mkdir -p -- "$T"
	;;
move)
	F=$T
	at "$1" 0
	[ "$T" = "$2" ] || exit 10
	{ [ -e "$F" ] || [ -L "$F" ]; } || exit 5
	{ [ -e "$T" ] || [ -L "$T" ]; } && exit 7
	[ -d "${T%/*}" ] || exit 13
	case $T in "$F"/*) exit 14 ;; esac
	mv -- "$F" "$T"
	;;
delete)
	if [ -L "$T" ] || [ -f "$T" ]; then
		rm -f -- "$T"
	elif [ -d "$T" ]; then
		[ -z "$(ls -A -- "$T")" ] || exit 8
		rmdir -- "$T"
	elif [ -e "$T" ]; then
		exit 9
	else
		exit 5
	fi
	;;
*) exit 2 ;;
esac
`

type remoteClient struct {
	place module.Place
	run   Runner
}

func (s *Store) remoteFor(p module.Place) remoteClient {
	r := s.runner
	if r == nil {
		r = sshRunner{}
	}
	return remoteClient{place: p, run: r}
}

func (r remoteClient) call(ctx context.Context, op, rel string, follow bool, want string, stdin []byte, limit int, extra ...string) (RunResult, error) {
	timeout := remoteTimeout
	if op == "grep" {
		timeout = remoteGrepTimeout
	}
	cctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	f := "0"
	if follow {
		f = "1"
	}
	argv := make([]string, 0, 8+len(extra))
	argv = append(argv, "sh", "-c", remoteScript, "surface-places", op, r.place.Path, rel, f, want)
	argv = append(argv, extra...)
	res, err := r.run.Run(cctx, r.place.Host, argv, stdin, limit)
	if err != nil {
		return res, fmt.Errorf("%w: could not reach %s: %w", module.ErrPlaceRemote, r.place.Host, err)
	}
	if res.Code != 0 {
		return res, r.mapExit(res, rel)
	}
	return res, nil
}

func (r remoteClient) mapExit(res RunResult, rel string) error {
	switch res.Code {
	case 3:
		return fmt.Errorf("%w: remote folder %s:%s is not available", module.ErrPlaceNotFound, r.place.Host, r.place.Path)
	case 4:
		return fmt.Errorf("%w: %q leads outside %s", module.ErrPlaceOutside, rel, r.place.Name)
	case 5:
		return fmt.Errorf("%w: %s", module.ErrPlaceNotFound, rel)
	case 6:
		return fmt.Errorf("%w: %s", module.ErrPlaceIsDir, rel)
	case 7:
		return fmt.Errorf("%w: %s", module.ErrPlaceExists, rel)
	case 8:
		return fmt.Errorf("%w: %s", module.ErrPlaceNotEmpty, rel)
	case 9:
		return fmt.Errorf("places: %s is not a regular file", rel)
	case 10:
		return fmt.Errorf("%w: path changed on %s before write", module.ErrPlaceRemote, r.place.Host)
	case 11:
		return fmt.Errorf("%w: %s", module.ErrPlaceTooLarge, rel)
	case 12:
		return fmt.Errorf("%w: %s", module.ErrPlaceBinary, rel)
	case 13:
		return fmt.Errorf("%w: destination directory does not exist", module.ErrPlaceNotFound)
	case 14:
		return fmt.Errorf("%w: cannot move a directory into itself", module.ErrPlaceOutside)
	case 255:
		msg := strings.TrimSpace(res.Stderr)
		if msg == "" {
			msg = "ssh connection failed"
		}
		return fmt.Errorf("%w: %s: %s", module.ErrPlaceRemote, r.place.Host, msg)
	default:
		msg := strings.TrimSpace(res.Stderr)
		if msg == "" {
			msg = fmt.Sprintf("exit %d", res.Code)
		}
		return fmt.Errorf("%w: %s: %s", module.ErrPlaceRemote, r.place.Host, msg)
	}
}

func (r remoteClient) resolve(ctx context.Context, rel string, follow bool) (clean, kind, abs string, size int64, binary bool, mtime int64, err error) {
	clean, err = cleanRel(rel)
	if err != nil {
		return "", "", "", 0, false, 0, err
	}
	if Sensitive(clean) {
		return "", "", "", 0, false, 0, fmt.Errorf("%w (%s)", module.ErrPlaceSensitive, clean)
	}
	res, err := r.call(ctx, "stat", clean, follow, "", nil, 64<<10)
	if err != nil {
		return "", "", "", 0, false, 0, err
	}
	parts := strings.SplitN(string(res.Out), "\t", 5)
	if len(parts) != 5 {
		return "", "", "", 0, false, 0, fmt.Errorf("%w: unexpected stat output from %s", module.ErrPlaceRemote, r.place.Host)
	}
	kind = parts[0]
	size, _ = strconv.ParseInt(parts[1], 10, 64)
	nuls, _ := strconv.ParseInt(parts[2], 10, 64)
	mtime, _ = strconv.ParseInt(parts[3], 10, 64)
	abs = strings.TrimSpace(parts[4])
	if Sensitive(abs) {
		return "", "", "", 0, false, 0, fmt.Errorf("%w (%s)", module.ErrPlaceSensitive, clean)
	}
	return clean, kind, abs, size, nuls > 0, mtime, nil
}

func (r remoteClient) stat(ctx context.Context, rel string) (module.PlaceStat, error) {
	clean, kind, _, size, binary, mt, err := r.resolve(ctx, rel, true)
	if err != nil {
		return module.PlaceStat{}, err
	}
	if kind == "m" {
		return module.PlaceStat{}, fmt.Errorf("%w: %s", module.ErrPlaceNotFound, clean)
	}
	st := module.PlaceStat{
		Path:   clean,
		Dir:    kind == "d",
		Size:   size,
		Binary: binary,
	}
	if mt > 0 {
		st.Modified = time.Unix(mt, 0).UTC().Format(time.RFC3339)
	}
	return st, nil
}

func (r remoteClient) readDir(ctx context.Context, rel string, showHidden bool) ([]module.PlaceEntry, error) {
	clean, err := cleanRel(rel)
	if err != nil {
		return nil, err
	}
	if Sensitive(clean) {
		return nil, fmt.Errorf("%w (%s)", module.ErrPlaceSensitive, clean)
	}
	res, err := r.call(ctx, "list", clean, true, "", nil, remoteListBytes, strconv.Itoa(remoteListBytes))
	if err != nil {
		return nil, err
	}
	records := bytes.Split(res.Out, []byte{0})
	if len(records) == 0 {
		return []module.PlaceEntry{}, nil
	}
	abs := strings.TrimSpace(string(records[0]))
	if Sensitive(abs) {
		return nil, fmt.Errorf("%w (%s)", module.ErrPlaceSensitive, clean)
	}
	out := []module.PlaceEntry{}
	for _, rec := range records[1:] {
		if len(rec) == 0 {
			continue
		}
		fields := strings.SplitN(string(rec), "\t", 5)
		if len(fields) != 5 {
			continue
		}
		lt, yt, szStr, mtStr, name := fields[0], fields[1], fields[2], fields[3], fields[4]
		if name == "" || (!showHidden && strings.HasPrefix(name, ".")) {
			continue
		}
		childRel := name
		if clean != "" {
			childRel = clean + "/" + name
		}
		if Sensitive(childRel) {
			continue
		}
		sz, _ := strconv.ParseInt(szStr, 10, 64)
		mod := ""
		if secStr, _, _ := strings.Cut(mtStr, "."); secStr != "" {
			if sec, perr := strconv.ParseInt(secStr, 10, 64); perr == nil && sec > 0 {
				mod = time.Unix(sec, 0).UTC().Format(time.RFC3339)
			}
		}
		out = append(out, module.PlaceEntry{
			Name:     name,
			Path:     childRel,
			Dir:      yt == "d",
			Size:     sz,
			Modified: mod,
			Symlink:  lt == "l",
		})
	}
	sortEntries(out)
	return out, nil
}

func (r remoteClient) readFile(ctx context.Context, rel string, limit int64) ([]byte, bool, error) {
	clean, kind, abs, _, _, _, err := r.resolve(ctx, rel, true)
	if err != nil {
		return nil, false, err
	}
	if kind == "m" {
		return nil, false, fmt.Errorf("%w: %s", module.ErrPlaceNotFound, clean)
	}
	if kind == "d" {
		return nil, false, fmt.Errorf("%w: %s", module.ErrPlaceIsDir, clean)
	}
	if kind != "f" {
		return nil, false, fmt.Errorf("places: %s is not a regular file", clean)
	}
	res, err := r.call(ctx, "raw", clean, true, abs, nil, int(limit)+1, strconv.FormatInt(limit+1, 10))
	if err != nil {
		return nil, false, err
	}
	truncated := int64(len(res.Out)) > limit
	if truncated {
		return res.Out[:limit], true, nil
	}
	return res.Out, false, nil
}

func (r remoteClient) writeFile(ctx context.Context, rel string, data []byte, opts module.PlaceWriteOptions) (bool, error) {
	clean, _, abs, _, _, _, err := r.resolve(ctx, rel, true)
	if err != nil {
		return false, err
	}
	if clean == "" {
		return false, fmt.Errorf("%w: cannot overwrite place root", module.ErrPlaceIsDir)
	}
	createOnly := "0"
	if opts.CreateOnly {
		createOnly = "1"
	}
	allowBin := "0"
	if opts.AllowBinary {
		allowBin = "1"
	}
	res, err := r.call(ctx, "write", clean, true, abs, data, 1024, createOnly, allowBin, strconv.Itoa(maxWriteLimit))
	if err != nil {
		return false, err
	}
	return strings.TrimSpace(string(res.Out)) == "created", nil
}

func (r remoteClient) mkdir(ctx context.Context, rel string) error {
	clean, _, abs, _, _, _, err := r.resolve(ctx, rel, false)
	if err != nil {
		return err
	}
	if clean == "" {
		return fmt.Errorf("%w: place root already exists", module.ErrPlaceExists)
	}
	_, err = r.call(ctx, "mkdir", clean, false, abs, nil, 1024)
	return err
}

func (r remoteClient) rename(ctx context.Context, fromRel, toRel string) error {
	fromClean, _, fromAbs, _, _, _, err := r.resolve(ctx, fromRel, false)
	if err != nil {
		return err
	}
	toClean, _, toAbs, _, _, _, err := r.resolve(ctx, toRel, false)
	if err != nil {
		return err
	}
	if fromClean == "" || toClean == "" {
		return fmt.Errorf("%w: cannot rename the place root", module.ErrPlaceOutside)
	}
	_, err = r.call(ctx, "move", fromClean, false, fromAbs, nil, 1024, toClean, toAbs)
	return err
}

func (r remoteClient) del(ctx context.Context, rel string) error {
	clean, _, abs, _, _, _, err := r.resolve(ctx, rel, false)
	if err != nil {
		return err
	}
	if clean == "" {
		return fmt.Errorf("%w: cannot delete the place root", module.ErrPlaceOutside)
	}
	_, err = r.call(ctx, "delete", clean, false, abs, nil, 1024)
	return err
}

func (r remoteClient) grep(ctx context.Context, rel string, opts module.PlaceGrepOptions) (module.PlaceGrepResult, error) {
	clean, kind, abs, _, _, _, err := r.resolve(ctx, rel, true)
	if err != nil {
		return module.PlaceGrepResult{}, err
	}
	if kind == "m" {
		return module.PlaceGrepResult{}, fmt.Errorf("%w: %s", module.ErrPlaceNotFound, clean)
	}
	_, _, rootAbs, _, _, _, err := r.resolve(ctx, "", true)
	if err != nil {
		return module.PlaceGrepResult{}, err
	}
	mode := "F"
	if opts.Regex {
		mode = "E"
	}
	icase := "0"
	if opts.CaseInsensitive {
		icase = "1"
	}
	res, err := r.call(ctx, "grep", clean, true, abs, nil, remoteGrepBytes,
		strconv.Itoa(opts.MaxDepth),
		strconv.Itoa(opts.MaxFiles),
		strconv.Itoa(opts.Limit),
		mode, icase, opts.Glob, opts.Query,
	)
	if err != nil {
		return module.PlaceGrepResult{}, err
	}
	out := module.PlaceGrepResult{Matches: []module.PlaceGrepMatch{}, Truncated: res.Truncated}
	rootPrefix := strings.TrimSuffix(rootAbs, "/") + "/"
	for _, line := range strings.Split(string(res.Out), "\n") {
		if line == "" {
			continue
		}
		filePath, rest, ok1 := strings.Cut(line, ":")
		if !ok1 {
			continue
		}
		lineStr, text, ok2 := strings.Cut(rest, ":")
		if !ok2 {
			continue
		}
		ln, perr := strconv.Atoi(lineStr)
		if perr != nil {
			continue
		}
		relPath := strings.TrimPrefix(filePath, rootPrefix)
		relPath = path.Clean(relPath)
		if Sensitive(relPath) || Sensitive(filePath) {
			continue
		}
		out.Matches = append(out.Matches, module.PlaceGrepMatch{
			Path: relPath,
			Line: ln,
			Text: text,
		})
	}
	if len(out.Matches) >= opts.Limit {
		out.Truncated = true
	}
	return out, nil
}
