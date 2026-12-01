//go:build !unix

package app

import "io/fs"

// fileOwner does not know the owner here; the chmod decides.
func fileOwner(fs.FileInfo) (int, bool) { return 0, false }

func isReadOnly(error) bool { return false }
