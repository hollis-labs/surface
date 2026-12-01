//go:build unix

package app

import (
	"errors"
	"io/fs"
	"syscall"
)

// fileOwner is the uid that owns fi.
func fileOwner(fi fs.FileInfo) (int, bool) {
	st, ok := fi.Sys().(*syscall.Stat_t)
	if !ok {
		return 0, false
	}
	return int(st.Uid), true
}

// isReadOnly says whether err is a read-only file system's refusal.
func isReadOnly(err error) bool { return errors.Is(err, syscall.EROFS) }
