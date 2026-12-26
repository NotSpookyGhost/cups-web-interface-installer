package api

import (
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
