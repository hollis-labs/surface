package api

import (
	"encoding/hex"
	"encoding/json"
	"io/fs"
	"runtime/debug"
)

// Version evidence describes the running binary and the page embedded in that binary.
// Missing evidence stays unknown; a module pin is not proof of the page's version.
type versionEvidence struct {
	AppVersion        string `json:"app_version"`
	AppRevision       string `json:"app_revision"`
	AppModified       *bool  `json:"app_modified"`
	SurfaceGoVersion  string `json:"surface_go_version"`
	SurfaceWebVersion string `json:"surface_web_version"`
	ThemeSHA256       string `json:"theme_sha256"`
	AssetsStatus      string `json:"assets_status"`
}

func readVersion(assets fs.FS) versionEvidence {
	info, _ := debug.ReadBuildInfo()
	return versionFrom(info, assets)
}

func versionFrom(info *debug.BuildInfo, assets fs.FS) versionEvidence {
	v := versionEvidence{AssetsStatus: "unknown"}
	if info != nil {
		v.AppVersion = info.Main.Version
		if info.Main.Path == "github.com/hollis-labs/surface" {
			v.SurfaceGoVersion = info.Main.Version
		}
		for _, setting := range info.Settings {
			switch setting.Key {
			case "vcs.revision":
				v.AppRevision = setting.Value
			case "vcs.modified":
				if setting.Value == "true" || setting.Value == "false" {
					modified := setting.Value == "true"
					v.AppModified = &modified
				}
			}
		}
		for _, dep := range info.Deps {
			if dep.Path != "github.com/hollis-labs/surface" {
				continue
			}
			v.SurfaceGoVersion = dep.Version
			if dep.Replace != nil {
				// A local replacement is not the version of the dependency it replaced.
				v.SurfaceGoVersion = dep.Replace.Version
				if v.SurfaceGoVersion == "" {
					v.SurfaceGoVersion = "(local replacement)"
				}
			}
		}
	}
	if assets == nil {
		return v
	}
	raw, err := fs.ReadFile(assets, "surface-build.json")
	if err != nil {
		return v
	}
	var manifest struct {
		SurfaceVersion string `json:"surface_version"`
		ThemeSHA256    string `json:"theme_sha256"`
	}
	if json.Unmarshal(raw, &manifest) != nil || manifest.SurfaceVersion == "" {
		v.AssetsStatus = "invalid"
		return v
	}
	hash, err := hex.DecodeString(manifest.ThemeSHA256)
	if err != nil || len(hash) != 32 {
		v.AssetsStatus = "invalid"
		return v
	}
	v.SurfaceWebVersion = manifest.SurfaceVersion
	v.ThemeSHA256 = manifest.ThemeSHA256
	v.AssetsStatus = "embedded"
	return v
}
