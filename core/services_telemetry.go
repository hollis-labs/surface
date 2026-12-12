package core

import (
	"context"
	"fmt"
	"net/http"

	"github.com/hollis-labs/substrate/modules/telemetry"

	"github.com/hollis-labs/surface/module"
)

// TelemetryScope is the settings scope of Substrate's telemetry module: telemetry.enabled,
// telemetry.endpoint, telemetry.environment, telemetry.runtime_metrics.
const TelemetryScope = "telemetry"

// Telemetry's settings live in Settings under Integrations (it sends data to a collector), and
// every change applies at once: the module restarts its exporters, nothing else restarts. The
// defaults are what the process started with (substrate.yaml, HOLLIS_OTEL_ENABLED or
// <APP>_OTEL_ENABLED), so an owner who changes nothing keeps the deployment's choice.
func init() {
	serviceFactories = append(serviceFactories, func(ctx context.Context, a *App) (service, error) {
		if a.tel == nil {
			return nil, nil
		}
		return newTelemetrySettings(ctx, a)
	})
}

type telemetrySettings struct{ stops []func() }

func newTelemetrySettings(ctx context.Context, a *App) (*telemetrySettings, error) {
	defs := a.tel.Settings()
	settings := make([]module.Setting, 0, len(defs))
	for _, d := range defs {
		s := module.Setting{Key: d.Key, Title: d.Title, About: d.About, Default: d.Default, Section: "Integrations"}
		switch d.Type {
		case telemetry.SettingBool:
			s.Type = module.SettingBool
		case telemetry.SettingString:
			s.Type = module.SettingString
		default:
			return nil, fmt.Errorf("telemetry setting %q: unsupported type %q", d.Key, d.Type)
		}
		switch d.Key {
		case "enabled", "endpoint":
			// Whether data leaves the app and where it goes are the owner's call.
			s.Owner = true
		}
		if d.Key == "endpoint" {
			s.Validate = func(v any) error {
				e, _ := v.(string)
				return telemetry.Config{Endpoint: e}.Validate()
			}
		}
		settings = append(settings, s)
	}
	if err := a.k.DeclareSettings(TelemetryScope, settings); err != nil {
		return nil, err
	}
	// Put the stored values in force, then follow every change.
	for _, s := range settings {
		v, ok := a.k.Settings().Get(TelemetryScope + "." + s.Key)
		if !ok || v == s.Default {
			continue
		}
		if err := a.tel.ApplySetting(ctx, s.Key, v); err != nil {
			a.k.Log().Warn("telemetry setting not applied", "key", s.Key, "err", err)
		}
	}
	t := &telemetrySettings{}
	for _, s := range settings {
		key := s.Key
		t.stops = append(t.stops, a.k.Settings().Watch(TelemetryScope+"."+key, func(v any) {
			if err := a.tel.ApplySetting(context.Background(), key, v); err != nil {
				a.k.Log().Warn("telemetry setting not applied", "key", key, "err", err)
			}
		}))
	}
	return t, nil
}

func (*telemetrySettings) Mount(*http.ServeMux) {}

func (t *telemetrySettings) Close(context.Context) error {
	for _, stop := range t.stops {
		stop()
	}
	return nil
}
