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
	Notice      string            `json:"notice,omitempty"`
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
	switch id {
	case "mono-simplex-letter":
		p.Name = "Black & White · 1-Sided · Letter"
		color.choices = []string{"Gray", "Grey", "Grayscale", "Greyscale", "Mono", "Monochrome", "Black", "BlackWhite", "BlackAndWhite", "BW", "B&W"}
	case "color-duplex-letter":
		p.Name = "Colour · 2-Sided · Letter"
		color.choices = []string{"Color", "Colour", "RGB", "CMYK", "FullColor", "FullColour"}
	default:
		return p, false
	}
	for _, role := range []presetRole{paper, color} {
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
	sides, notice, ok := resolveBuiltinSides(opts, id == "color-duplex-letter")
	if !ok {
		p.Unsupported = append(p.Unsupported, "Sides")
	} else {
		for k, v := range sides {
			p.Options[k] = v
		}
		p.Notice = notice
	}
	return p, true
}

type sidesKind uint8

const (
	sidesUnknown sidesKind = iota
	sidesSimplex
	sidesGeneric
	sidesLong
	sidesShort
	sidesConflict
)

var sidesKeys = []string{"Duplex", "sides", "CNDuplex", "TwoSided", "BRDuplex", "CNPrintStyle", "PrintStyle", "PrintSides", "CNPrintSide", "CNPrintSides", "KMDuplex", "ARDuplex", "EFDuplex", "EFDuplexing", "KD03Duplex", "JCLDuplex"}
var sidesLabels = []string{"Print Style", "2-sided Printing", "Two-sided Printing", "Duplex Printing", "2-sided", "Two-sided", "Print Sides", "Sides", "Duplex", "Double-sided Printing"}
var bindingKeys = []string{"Binding", "BindEdge", "BindingEdge", "BindingLocation", "BindLocation", "CNBinding", "CNBindEdge", "CNBindingEdge", "CNBindingLocation", "CNBindLocation", "DuplexBinding"}
var bindingLabels = []string{"Binding Location", "Binding Edge", "Duplex Binding", "Binding"}

func explicitSides(s string, boolean bool) sidesKind {
	switch compactPresetName(s) {
	case "none", "off", "false", "onesided", "simplex", "1sided", "1side", "singlesided",
		"onesidedprinting", "1sidedprinting", "singlesidedprinting", "simplexprinting", "off1sided", "offonesided", "1sidedoff":
		return sidesSimplex
	case "duplexnotumble", "twosidedlongedge", "longedge", "longedgebinding", "2sidedlongedge", "2sidelongedge",
		"twosidedlongedgebinding", "2sidedlongedgebinding", "duplexlongedge", "2sidedprintinglongedge", "twosidedprintinglongedge",
		"longedgeflipping", "fliponlongedge":
		return sidesLong
	case "duplextumble", "twosidedshortedge", "shortedge", "shortedgebinding", "2sidedshortedge", "2sideshortedge",
		"twosidedshortedgebinding", "2sidedshortedgebinding", "duplexshortedge", "2sidedprintingshortedge", "twosidedprintingshortedge",
		"shortedgeflipping", "fliponshortedge":
		return sidesShort
	case "twosided", "2sided", "2side", "duplex", "duplexprinting", "twosidedprinting", "2sidedprinting", "doublesided", "doublesidedprinting":
		return sidesGeneric
	case "on", "true", "yes", "enabled":
		if boolean {
			return sidesGeneric
		}
	}
	return sidesUnknown
}

// Labels are read from the queue PPD. Use only exact advertised choices,
// including numeric raw names only if their labels give explicit semantics.
// Refuse contradictory name/label pairs rather than guessing from a number.
func choiceSides(c cups.OptionChoice, boolean bool) sidesKind {
	// The CLI adapter supplies these exact labels for booleans when a PPD
	// has no readable per-choice label. Honor them only on known sides keys.
	if boolean && strings.EqualFold(c.Name, "True") && c.Label == "Installed / On" {
		return sidesGeneric
	}
	if boolean && strings.EqualFold(c.Name, "False") && c.Label == "Not Installed / Off" {
		return sidesSimplex
	}
	name, label := explicitSides(c.Name, boolean), explicitSides(c.Label, boolean)
	if name == sidesUnknown {
		return label
	}
	if label == sidesUnknown {
		// A generic raw code does not override a distinct driver label
		// such as Booklet or an unrecognized qualified print mode.
		if c.Label != "" && compactPresetName(c.Label) != compactPresetName(c.Name) {
			if name == sidesGeneric {
				return sidesConflict
			}
			labelText := compactPresetName(c.Label)
			if strings.Contains(labelText, "booklet") || strings.Contains(labelText, "cover") ||
				(name != sidesShort && strings.Contains(labelText, "shortedge")) ||
				(name != sidesLong && strings.Contains(labelText, "longedge")) {
				return sidesConflict
			}
		}
		return name
	}
	if name == label {
		return name
	}
	if name == sidesGeneric && (label == sidesLong || label == sidesShort) {
		return label
	}
	if label == sidesGeneric && (name == sidesLong || name == sidesShort) {
		return name
	}
	return sidesConflict
}
func usableSideChoice(c cups.OptionChoice) bool {
	return c.Name != "" && c.Name == strings.TrimSpace(c.Name) && !strings.EqualFold(c.Name, "custom") &&
		!strings.EqualFold(c.Name, "_custom") && cups.IsValidOptionValue(c.Name)
}
func eligiblePresetOption(o cups.PrinterOption) bool {
	return o.DriverDefault != "" && presetKeyOK(o.Key) && !presetSensitive(o.DisplayName)
}
func appendUnique(values []string, value string) []string {
	for _, existing := range values {
		if existing == value {
			return values
		}
	}
	return append(values, value)
}

// Prefer a driver's integrated long-edge choice. Some Canon drivers instead
// expose Print Style ("2-sided Printing") plus a separate Binding Location.
// If long edge is explicitly exposed by the latter, set it too; if the
// driver exposes only location names (left/top/etc.), do not infer the edge.
func resolveBuiltinSides(opts *cups.PrinterOptionsResponse, duplex bool) (map[string]string, string, bool) {
	if opts == nil {
		return nil, "", false
	}
	type match struct {
		key, value string
		generic    bool
	}
	var matches []match
	recognizedControls := 0
	for _, o := range opts.General {
		if !eligiblePresetOption(o) || (!exactAlias(o.Key, sidesKeys) && !exactAlias(o.DisplayName, sidesLabels)) {
			continue
		}
		boolean := exactAlias(o.Key, []string{"Duplex", "sides", "CNDuplex", "TwoSided", "BRDuplex", "KMDuplex", "ARDuplex", "EFDuplex", "EFDuplexing", "KD03Duplex", "JCLDuplex"})
		var simplex, long, generic []string
		recognized := false
		for _, c := range o.Choices {
			if !usableSideChoice(c) {
				continue
			}
			kind := choiceSides(c, boolean)
			if kind != sidesUnknown {
				recognized = true
			}
			switch kind {
			case sidesConflict:
				return nil, "", false
			case sidesSimplex:
				simplex = appendUnique(simplex, c.Name)
			case sidesLong:
				long = appendUnique(long, c.Name)
			case sidesGeneric:
				generic = appendUnique(generic, c.Name)
			}
		}
		if recognized {
			recognizedControls++
		}
		choices := simplex
		useGeneric := false
		if duplex {
			choices = long
			if len(long) == 0 {
				choices = generic
				useGeneric = true
			}
		}
		if len(choices) > 1 {
			return nil, "", false
		}
		if len(choices) == 1 {
			matches = append(matches, match{o.Key, choices[0], useGeneric})
		}
	}
	if len(matches) != 1 || recognizedControls != 1 {
		return nil, "", false
	}
	selected := matches[0]
	result := map[string]string{selected.key: selected.value}
	if !duplex || !selected.generic {
		return result, "", true
	}

	// Do not mistake a cover or finishing accessory for a binding selector,
	// and do not set an orientation-specific location to approximate an edge.
	var bindings []match
	explicitShortOnly := false
	for _, o := range opts.General {
		if o.Key == selected.key || (!exactAlias(o.Key, bindingKeys) && !exactAlias(o.DisplayName, bindingLabels)) {
			continue
		}
		if !presetKeyOK(o.Key) || presetSensitive(o.DisplayName) {
			continue
		}
		var long, short []string
		for _, c := range o.Choices {
			if !usableSideChoice(c) {
				continue
			}
			switch choiceSides(c, false) {
			case sidesConflict:
				return nil, "", false
			case sidesLong:
				long = appendUnique(long, c.Name)
			case sidesShort:
				short = appendUnique(short, c.Name)
			}
		}
		if len(long) > 1 {
			return nil, "", false
		}
		if len(long) == 0 && len(short) > 0 {
			explicitShortOnly = true
		}
		if len(long) == 1 {
			if !eligiblePresetOption(o) {
				return nil, "", false
			}
			bindings = append(bindings, match{o.Key, long[0], false})
		}
	}
	if explicitShortOnly || len(bindings) > 1 {
		return nil, "", false
	}
	if len(bindings) == 1 {
		result[bindings[0].key] = bindings[0].value
		return result, "", true
	}
	return result, "Uses the driver’s 2-sided option. Binding stays unchanged; check the binding edge in the print dialog.", true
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
	s.applyPresetValues(w, name, opts, builtin.Options, builtin.Notice)
}
