package api

import (
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode"

	"github.com/PaperCutSoftware/cups-web-interface/internal/cups"
)

type builtinPreset struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	Options     map[string]string `json:"options"`
	Unsupported []string          `json:"unsupported"`
}

type presetRole struct {
	label   string
	keys    []string
	choices []string
}

func compactPresetName(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return unicode.ToLower(r)
		}
		return -1
	}, s)
}
func exactAlias(s string, aliases []string) bool {
	k := compactPresetName(s)
	for _, a := range aliases {
		if k == compactPresetName(a) {
			return true
		}
	}
	return false
}
func builtinDefaults(opts *cups.PrinterOptionsResponse, id string) (builtinPreset, bool) {
	p := builtinPreset{ID: id, Options: map[string]string{}, Unsupported: []string{}}
	paper := presetRole{"Letter paper", []string{"PageSize", "MediaSize", "PaperSize", "media"}, []string{"Letter", "LTR", "na_letter_8.5x11in"}}
	color := presetRole{"Colour", []string{"ColorModel", "ColorMode", "PrintColorMode", "CNColorMode", "ColourMode", "OutputMode"}, nil}
	sides := presetRole{"Sides", []string{"Duplex", "sides", "CNDuplex", "TwoSided", "BRDuplex"}, nil}
	switch id {
	case "mono-simplex-letter":
		p.Name = "Black & White · 1-Sided · Letter"
		color.choices = []string{"Gray", "Grey", "Grayscale", "Greyscale", "Mono", "Monochrome", "Black", "BlackWhite", "BlackAndWhite", "BW", "B&W"}
		sides.choices = []string{"None", "Off", "False", "OneSided", "Simplex", "1Sided", "1Side", "SingleSided"}
	case "color-duplex-letter":
		p.Name = "Colour · 2-Sided · Letter"
		color.choices = []string{"Color", "Colour", "RGB", "CMYK", "FullColor", "FullColour"}
		sides.choices = []string{"DuplexNoTumble", "TwoSidedLongEdge", "LongEdge", "LongEdgeBinding", "2SidedLongEdge", "2SideLongEdge"}
	default:
		return p, false
	}
	for _, role := range []presetRole{paper, color, sides} {
		matches := map[string]string{}
		ambiguous := false
		if opts != nil {
			for _, o := range opts.General {
				if o.DriverDefault == "" || !presetKeyOK(o.Key) || presetSensitive(o.DisplayName) || !exactAlias(o.Key, role.keys) {
					continue
				}
				for _, c := range o.Choices {
					if !exactAlias(c.Name, role.choices) || !cups.IsValidOptionValue(c.Name) {
						continue
					}
					if old, ok := matches[o.Key]; ok && old != c.Name {
						ambiguous = true
					}
					matches[o.Key] = c.Name
				}
			}
		}
		// No guessing between multiple drivers' exposed keys/choices.
		if ambiguous || len(matches) != 1 {
			p.Unsupported = append(p.Unsupported, role.label)
			continue
		}
		for k, v := range matches {
			p.Options[k] = v
		}
	}
	return p, true
}
func (s *Server) handleListBuiltinPresets(w http.ResponseWriter, r *http.Request) {
	if s.presetAccess(w, r) == nil {
		return
	}
	name := r.PathValue("name")
	if !cups.IsValidPrinterName(name) {
		writeError(w, 400, "Invalid queue.")
		return
	}
	opts, err := s.adapter.GetPrinterOptions(name)
	if err != nil || opts == nil || opts.PrinterName != name {
		if errors.Is(err, cups.ErrPrinterNotFound) {
			writeError(w, 404, "CUPS no longer has this queue.")
			return
		}
		writeError(w, 409, "Could not read current queue defaults.")
		return
	}
	mono, _ := builtinDefaults(opts, "mono-simplex-letter")
	color, _ := builtinDefaults(opts, "color-duplex-letter")
	writeJSON(w, 200, []builtinPreset{mono, color})
}
func (s *Server) handleApplyBuiltinPreset(w http.ResponseWriter, r *http.Request) {
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(60 * time.Second))
	p := s.presetAccess(w, r)
	if p == nil {
		return
	}
	name := r.PathValue("name")
	if !cups.IsValidPrinterName(name) {
		writeError(w, 400, "Invalid queue.")
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	opts, err := s.adapter.GetPrinterOptions(name)
	if err != nil || opts == nil || opts.PrinterName != name {
		if errors.Is(err, cups.ErrPrinterNotFound) {
			writeError(w, 404, "CUPS no longer has this queue.")
			return
		}
		writeError(w, 409, "Could not read current queue defaults.")
		return
	}
	builtin, ok := builtinDefaults(opts, r.PathValue("preset"))
	if !ok {
		writeError(w, 404, "Included preset not found.")
		return
	}
	if len(builtin.Unsupported) > 0 {
		writeError(w, 409, "Included preset not supported; no changes applied. Missing or ambiguous: "+strings.Join(builtin.Unsupported, ", "))
		return
	}
	s.applyPresetValues(w, name, opts, builtin.Options)
}
