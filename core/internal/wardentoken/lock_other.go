//go:build !unix

package wardentoken

import (
	"context"
	"errors"
)

// lockFile is unix-only: without a cross-process lock two processes could replay a parent.
func lockFile(context.Context, string) (func(), error) {
	return nil, errors.New("wardentoken: parent credential locking needs a unix system")
}
