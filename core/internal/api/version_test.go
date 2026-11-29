package api

import (
	"runtime/debug"
	"strings"
	"testing"
	"testing/fstest"
)

func TestVersionKeepsBinaryAndEmbeddedPageEvidenceSeparate(t *testing.T) {
	info := &debug.BuildInfo{
		Main:     debug.Module{Path: "example/app", Version: "v1.2.3"},
		Deps:     []*debug.Module{{Path: "github.com/hollis-labs/surface", Version: "v0.25.1"}},
		Settings: []debug.BuildSetting{{Key: "vcs.revision", Value: "abc123"}, {Key: "vcs.modified", Value: "true"}},
	}
	hash := strings.Repeat("ab", 32)
	assets := fstest.MapFS{"surface-build.json": {Data: []byte(`{"surface_version":"0.24.0","theme_sha256":"` + hash + `"}`)}}
	v := versionFrom(info, assets)
	if v.AppRevision != "abc123" || v.AppModified == nil || !*v.AppModified || v.AppVersion != "v1.2.3" {
		t.Fatalf("binary evidence lost: %+v", v)
	}
	if v.SurfaceGoVersion != "v0.25.1" || v.SurfaceWebVersion != "0.24.0" || v.ThemeSHA256 != hash || v.AssetsStatus != "embedded" {
		t.Fatalf("page evidence conflated with dependency pin: %+v", v)
	}
	info.Deps[0].Replace = &debug.Module{Path: "../surface"}
	if got := versionFrom(info, assets).SurfaceGoVersion; got != "(local replacement)" {
		t.Fatalf("local replacement falsely advertised as release: %s", got)
	}
}

func TestVersionDoesNotInventMissingOrInvalidEvidence(t *testing.T) {
	for _, assets := range []fstest.MapFS{nil, {}, {"surface-build.json": {Data: []byte(`{"surface_version":"0.25.1","theme_sha256":"bad"}`)}}} {
		v := versionFrom(nil, assets)
		if v.SurfaceWebVersion != "" || v.ThemeSHA256 != "" || v.AppModified != nil || v.AssetsStatus == "embedded" {
			t.Fatalf("invented evidence: %+v", v)
		}
	}
}
