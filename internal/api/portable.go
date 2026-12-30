package api

import (
	"errors"
	"github.com/PaperCutSoftware/cups-web-interface/internal/cups"
	"net/http"
	"sort"
	"strings"
)

func portableRouteAllowed(pattern string) bool {
	switch pattern {
	case "GET /api/v1/auth/status", "POST /api/v1/auth/session",
		"GET /api/v1/printers", "GET /api/v1/printers/{name}/options", "PUT /api/v1/printers/{name}/options",
		"POST /api/v1/printers/{name}/test-page",
		"GET /api/v1/presets", "POST /api/v1/presets/import", "POST /api/v1/printers/{name}/presets",
		"DELETE /api/v1/presets/{preset}", "POST /api/v1/printers/{name}/presets/{preset}/apply",
		"GET /api/v1/printers/{name}/builtin-presets", "POST /api/v1/printers/{name}/builtin-presets/{preset}/apply":
		return true
	default:
		return false
	}
}
func (s *Server) handlePortablePrinters(w http.ResponseWriter) {
	var printers []cups.Printer
	var err error
	if lite, ok := s.adapter.(interface {
		GetPortablePrinters() ([]cups.Printer, error)
	}); ok {
		printers, err = lite.GetPortablePrinters()
	} else {
		printers, err = s.adapter.GetPrinters()
	}
	if err != nil {
		writeError(w, 500, err.Error())
		return
	}
	// The list only needs the displayed and actual queue name and state.
	type item struct {
		Name  string `json:"name"`
		Info  string `json:"info"`
		State string `json:"state"`
	}
	out := []item{}
	for _, p := range printers {
		if !p.IsClass {
			out = append(out, item{p.Name, p.Info, p.State})
		}
	}
	writeJSON(w, 200, out)
}

// Manual edits may include any real selectable general option; unlike shared
// presets, they need not exclude credential-like labels because nothing is saved
// to the USB. Hardware accessory fields and unlisted/custom choices never pass.
func portableUnsupported(opts *cups.PrinterOptionsResponse, name string, values map[string]string) []string {
	if opts == nil || opts.PrinterName != name {
		return []string{"queue changed"}
	}
	var bad []string
	for k, v := range values {
		found := false
		if !strings.EqualFold(v, "custom") && !strings.EqualFold(v, "_custom") {
			for _, o := range opts.General {
				if o.Key == k && o.DriverDefault != "" {
					for _, c := range o.Choices {
						if c.Name == v {
							found = true
						}
					}
				}
			}
		}
		if !found {
			bad = append(bad, k)
		}
	}
	sort.Strings(bad)
	return bad
}

// portableVerified checks the actual queue defaults and the effective options
// for just the requested keys. Missing or ambiguous readings never authorize
// an override removal.
func portableVerified(opts *cups.PrinterOptionsResponse, name string, values map[string]string) (conflicts []string, ok bool) {
	if opts == nil || opts.PrinterName != name {
		return nil, false
	}
	for key, value := range values {
		found := 0
		for _, option := range opts.General {
			if option.Key != key {
				continue
			}
			found++
			if option.DriverDefault != value || option.CurrentValue == "" {
				return nil, false
			}
			if option.CurrentValue != value {
				conflicts = append(conflicts, key)
			}
		}
		if found != 1 {
			return nil, false
		}
	}
	sort.Strings(conflicts)
	return conflicts, true
}

// Apply portable queue defaults and make the selected settings effective for
// the signed-in user. Only remove conflicting overrides after all requested
// queue defaults are confirmed. Presets include already-matching queue values,
// so a user override cannot make an otherwise no-op preset ineffective.
func (s *Server) applyPortableDefaults(w http.ResponseWriter, name string, values map[string]string, preset bool) (*cups.PrinterOptionsResponse, int) {
	s.portableDefaultsMu.Lock()
	defer s.portableDefaultsMu.Unlock()
	opts, err := s.adapter.GetPrinterOptions(name)
	if err != nil {
		if errors.Is(err, cups.ErrPrinterNotFound) {
			writeError(w, 404, "CUPS no longer has this queue.")
		} else {
			writeError(w, 409, "Could not read current queue defaults.")
		}
		return nil, 0
	}
	bad := portableUnsupported(opts, name, values)
	if preset {
		_, presetBad := presetMatch(opts, name, values)
		bad = append(bad, presetBad...)
	}
	if len(bad) > 0 {
		writeError(w, 409, "Unsupported options; no changes applied: "+strings.Join(bad, ", "))
		return nil, 0
	}
	changes := map[string]string{}
	for _, o := range opts.General {
		if v, selected := values[o.Key]; selected && o.DriverDefault != v {
			changes[o.Key] = v
		}
	}
	if len(changes) > 0 {
		if err := s.adapter.SetPrinterOptions(name, changes); err != nil {
			if errors.Is(err, cups.ErrPrinterNotFound) {
				writeError(w, 404, "CUPS no longer has this queue.")
			} else {
				writeError(w, 500, "CUPS could not complete the queue save. Recheck defaults: "+err.Error())
			}
			return nil, 0
		}
		s.events.Broadcast(SSEEvent{Type: "printer_update", Action: "options_change", Target: name})
	}
	latest, err := s.adapter.GetPrinterOptions(name)
	conflicts, verified := portableVerified(latest, name, values)
	if err != nil || !verified {
		writeError(w, 409, "CUPS did not confirm all queue defaults or read the user settings. No user overrides were removed. Reload the queue.")
		return nil, 0
	}
	if len(conflicts) > 0 {
		if err := s.adapter.ClearUserPrinterOptions(name, conflicts); err != nil {
			writeError(w, 409, "Queue defaults were saved, but user overrides could not all be cleared. Reload the queue. "+err.Error())
			return nil, 0
		}
		latest, err = s.adapter.GetPrinterOptions(name)
		pending, verified := portableVerified(latest, name, values)
		if err != nil || !verified || len(pending) > 0 {
			writeError(w, 409, "Queue defaults were saved, but the signed-in user's settings could not all be confirmed. Reload the queue and check other print preferences.")
			return nil, 0
		}
		for _, key := range conflicts {
			changes[key] = values[key]
		}
		s.events.Broadcast(SSEEvent{Type: "printer_update", Action: "options_change", Target: name})
	}
	result := *latest
	result.Accessories = []cups.PrinterOption{}
	return &result, len(changes)
}
