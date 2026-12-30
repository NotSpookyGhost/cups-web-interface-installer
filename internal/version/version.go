// Package version holds the app's version.
package version

// Version is the app's version, as in "0.2.0". The fork defaults to its current release. A build can override it with
// -ldflags "-X github.com/PaperCutSoftware/cups-web-interface/internal/version.Version=0.2.1",
// and so does `make build VERSION=0.2.1`.
var Version = "1.0.11"

// Label is Version as people read it: "v0.2.0" for a release, "dev" for a
// local build.
func Label() string {
	if Version != "" && Version[0] >= '0' && Version[0] <= '9' {
		return "v" + Version
	}
	return Version
}
