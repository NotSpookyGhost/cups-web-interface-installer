package api

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/PaperCutSoftware/cups-web-interface/internal/cups"
)

func sidetestOption(key, label, def string, pairs ...string) cups.PrinterOption {
	o := cups.PrinterOption{Key: key, DisplayName: label, DriverDefault: def, CurrentValue: def, DefaultValue: def, Group: "general"}
	for i := 0; i < len(pairs); i += 2 {
		o.Choices = append(o.Choices, cups.OptionChoice{Name: pairs[i], Label: pairs[i+1]})
	}
	return o
}
func sidetestQueue(sides ...cups.PrinterOption) *cups.PrinterOptionsResponse {
	return &cups.PrinterOptionsResponse{PrinterName: "Canon_C257", General: append([]cups.PrinterOption{
		sidetestOption("PageSize", "Paper Size", "A4", "Letter", "US Letter", "A4", "A4"),
		sidetestOption("ColorModel", "Colour", "Gray", "Gray", "Grayscale", "Color", "Color"),
		sidetestOption("InputSlot", "Tray", "Tray1", "Tray1", "Tray 1", "Tray2", "Tray 2"),
	}, sides...)}
}

func TestBuiltinSidesDriverMappings(t *testing.T) {
	style := sidetestOption("CNPrintStyle", "Print Style", "1", "1", "1-sided Printing", "2", "2-sided Printing", "3", "Booklet Printing")
	generic := sidetestOption("CNDuplex", "Print Style", "None", "None", "1-sided Printing", "TwoSided", "2-sided Printing")
	explicit := sidetestOption("Duplex", "Sides", "None", "None", "Off", "DuplexNoTumble", "2-Sided (Long-Edge)", "DuplexTumble", "2-Sided (Short-Edge)")
	binding := sidetestOption("CNBindEdge", "Binding Location", "S", "L", "Long Edge", "S", "Short Edge")
	locations := sidetestOption("CNBindingLocation", "Binding Location", "Left", "Left", "Left", "Top", "Top")
	short := sidetestOption("Duplex", "Sides", "None", "None", "1-sided", "DuplexTumble", "2-sided Printing")
	shortBind := sidetestOption("CNBindEdge", "Binding Location", "S", "S", "Short Edge")
	unknown := sidetestOption("CNPrintStyle", "Print Style", "1", "1", "1", "2", "2")
	ambiguous := sidetestOption("CNPrintStyle", "Print Style", "1", "1", "1-sided Printing", "2", "2-sided Printing", "3", "2-sided Printing")
	conflict := sidetestOption("Duplex", "Sides", "None", "None", "1-sided Printing", "DuplexTumble", "Long Edge")
	boolean := sidetestOption("CNDuplex", "2-sided Printing", "Off", "Off", "Off", "On", "On")
	for _, tc := range []struct {
		name    string
		options []cups.PrinterOption
		want    map[string]string
		warning bool
	}{
		{"numeric Canon labels not a numeric guess", []cups.PrinterOption{style}, map[string]string{"CNPrintStyle": "2"}, true},
		{"named generic Canon choice", []cups.PrinterOption{generic}, map[string]string{"CNDuplex": "TwoSided"}, true},
		{"explicit long binding", []cups.PrinterOption{explicit}, map[string]string{"Duplex": "DuplexNoTumble"}, false},
		{"separate explicit binding", []cups.PrinterOption{style, binding}, map[string]string{"CNPrintStyle": "2", "CNBindEdge": "L"}, false},
		{"location not necessarily long edge", []cups.PrinterOption{style, locations}, map[string]string{"CNPrintStyle": "2"}, true},
		{"generic true switch", []cups.PrinterOption{boolean}, map[string]string{"CNDuplex": "On"}, true},
		{"CLI boolean labels on known duplex", []cups.PrinterOption{sidetestOption("CNDuplex", "Print Style", "False", "False", "Not Installed / Off", "True", "Installed / On")}, map[string]string{"CNDuplex": "True"}, true},
		{"CLI boolean labels on unknown key", []cups.PrinterOption{sidetestOption("VendorFeature", "2-sided Printing", "False", "False", "Not Installed / Off", "True", "Installed / On")}, nil, false},
		{"short edge only", []cups.PrinterOption{short}, nil, false},
		{"separate binding explicitly short only", []cups.PrinterOption{style, shortBind}, nil, false},
		{"unknown numeric choices", []cups.PrinterOption{unknown}, nil, false},
		{"duplicate generic choices", []cups.PrinterOption{ambiguous}, nil, false},
		{"multiple duplex controls", []cups.PrinterOption{style, explicit}, nil, false},
		{"inconsistent label and choice", []cups.PrinterOption{conflict}, nil, false},
		{"boolean code with short edge label", []cups.PrinterOption{sidetestOption("CNDuplex", "2-sided Printing", "False", "False", "1-sided Printing", "True", "2-sided Printing (Short Edge)")}, nil, false},
		{"generic code with booklet label", []cups.PrinterOption{sidetestOption("Duplex", "Sides", "None", "None", "1-sided Printing", "Duplex", "Booklet Printing")}, nil, false},
		{"generic plus separate short-only control", []cups.PrinterOption{style, short}, nil, false},
		{"unrelated cover option", []cups.PrinterOption{sidetestOption("CoverStyle", "Cover Style", "0", "0", "1-sided Printing", "1", "2-sided Printing")}, nil, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			opts := sidetestQueue(tc.options...)
			p, known := builtinDefaults(opts, "color-duplex-letter")
			if !known {
				t.Fatal("unknown preset")
			}
			if tc.want == nil {
				if !reflect.DeepEqual(p.Unsupported, []string{"Sides"}) {
					t.Fatalf("must refuse sides: %+v", p)
				}
				return
			}
			want := map[string]string{"PageSize": "Letter", "ColorModel": "Color"}
			for k, v := range tc.want {
				want[k] = v
			}
			if len(p.Unsupported) != 0 || !reflect.DeepEqual(want, p.Options) || (p.Notice != "") != tc.warning {
				t.Fatalf("got %+v, want %v warning=%v", p, want, tc.warning)
			}
		})
	}
	p, _ := builtinDefaults(sidetestQueue(sidetestOption("CNDuplex", "Print Style", "True", "True", "Installed / On", "False", "Not Installed / Off")), "mono-simplex-letter")
	if len(p.Unsupported) != 0 || p.Options["CNDuplex"] != "False" {
		t.Fatalf("CLI fallback mono regression %+v", p)
	}
	p, _ = builtinDefaults(sidetestQueue(style, binding), "mono-simplex-letter")
	if len(p.Unsupported) != 0 || p.Options["CNPrintStyle"] != "1" || p.Options["CNBindEdge"] != "" || p.Notice != "" {
		t.Fatalf("simplex regression %+v", p)
	}
}

type canonLabelFixture struct {
	cups.Adapter
	opts    *cups.PrinterOptionsResponse
	written map[string]string
}

func (f *canonLabelFixture) GetPrinterOptions(name string) (*cups.PrinterOptionsResponse, error) {
	if f.opts.PrinterName != name {
		return nil, fmt.Errorf("wrong queue")
	}
	c := *f.opts
	c.General = append([]cups.PrinterOption(nil), c.General...)
	return &c, nil
}
func (f *canonLabelFixture) SetPrinterOptions(name string, values map[string]string) error {
	if f.opts.PrinterName != name {
		return fmt.Errorf("wrong queue")
	}
	for k, v := range values {
		found := false
		for i := range f.opts.General {
			if f.opts.General[i].Key == k {
				for _, c := range f.opts.General[i].Choices {
					if c.Name == v {
						found = true
						f.opts.General[i].DriverDefault = v
						f.opts.General[i].CurrentValue = v
					}
				}
			}
		}
		if !found {
			return fmt.Errorf("unadvertised choice %s=%s", k, v)
		}
		f.written[k] = v
	}
	return nil
}

func TestBuiltinCanonLabelsThroughDesktopAPI(t *testing.T) {
	for _, tc := range []struct {
		name                  string
		portable, unsupported bool
	}{
		{"portable", true, false}, {"installed", false, false}, {"portable unsupported remains unchanged", true, true}, {"installed unsupported remains unchanged", false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			style := sidetestOption("CNPrintStyle", "Print Style", "0", "0", "1-sided Printing", "1", "2-sided Printing")
			if tc.unsupported {
				style.Choices[1].Label = "Unknown"
			}
			location := sidetestOption("CNBindingLocation", "Binding Location", "Left", "Left", "Left", "Top", "Top")
			a := &canonLabelFixture{Adapter: cups.NewMockAdapter(), opts: sidetestQueue(style, location), written: map[string]string{}}
			f := &overrideFixture{Adapter: a, overrides: map[string]string{"CNPrintStyle": "0", "InputSlot": "Tray2", "CNBindingLocation": "Top"}}
			s := NewServer(f, nil, testSecretToken)
			s.DisableLaunchAgent()
			s.EnablePresets(tc.portable, filepath.Join(t.TempDir(), "Portable.app", "Contents", "MacOS", "cups-webui"))
			req := func(method, path string) *httptest.ResponseRecorder {
				w := httptest.NewRecorder()
				s.Handler().ServeHTTP(w, newTestReq(s, method, "/api/v1/printers/Canon_C257"+path, nil))
				return w
			}
			w := req("GET", "/builtin-presets")
			var presets []builtinPreset
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &presets) != nil || len(presets) != 2 {
				t.Fatalf("list failed: %d %s", w.Code, w.Body)
			}
			p := presets[1]
			if tc.unsupported {
				if len(p.Unsupported) != 1 || p.Unsupported[0] != "Sides" {
					t.Fatalf("unsupported not displayed %+v", p)
				}
				w = req("POST", "/builtin-presets/color-duplex-letter/apply")
				if w.Code != 409 || len(a.written) != 0 || len(f.removed) != 0 {
					t.Fatalf("unsupported mutated queue: %d %v %v", w.Code, a.written, f.removed)
				}
				return
			}
			if len(p.Unsupported) != 0 || !strings.Contains(p.Notice, "Binding stays unchanged") || p.Options["CNPrintStyle"] != "1" {
				t.Fatalf("expected compatible advertised Print Style: %+v", p)
			}
			w = req("POST", "/builtin-presets/color-duplex-letter/apply")
			if w.Code != 200 || !strings.Contains(w.Body.String(), "Binding stays unchanged") {
				t.Fatalf("apply failed: %d %s", w.Code, w.Body)
			}
			if !reflect.DeepEqual(a.written, map[string]string{"PageSize": "Letter", "ColorModel": "Color", "CNPrintStyle": "1"}) {
				t.Fatalf("unexpected exact writes: %v", a.written)
			}
			if f.overrides["InputSlot"] != "Tray2" || f.overrides["CNBindingLocation"] != "Top" {
				t.Fatal("unrelated overrides changed")
			}
			if tc.portable {
				if !reflect.DeepEqual(f.removed, []string{"CNPrintStyle"}) {
					t.Fatalf("unexpected override removals: %v", f.removed)
				}
			} else if len(f.removed) != 0 {
				t.Fatal("installed removed user overrides")
			}
		})
	}
}
