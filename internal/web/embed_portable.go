//go:build portable

package web

import (
	"embed"
	"io/fs"
)

//go:embed all:portable-dist
var distFS embed.FS

const PortableBuild = true

func GetFS() fs.FS {
	sub, err := fs.Sub(distFS, "portable-dist")
	if err != nil {
		panic(err)
	}
	return sub
}
