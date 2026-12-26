package api

import (
	"encoding/json"
	"github.com/PaperCutSoftware/cups-web-interface/internal/cups"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPortablePresetsAcrossSessions(t *testing.T) {
	usb := t.TempDir()
	exe := filepath.Join(usb, "CUPS Web UI Portable.app", "Contents", "MacOS", "cups-webui")
	a, _ := setupTestServer()
	a.DisableLaunchAgent()
	a.EnablePresets(true, exe)
	const queue = "/api/v1/printers/Office_LaserJet_Pro"
	req := func(s *Server, method, path, body string, auth bool) *httptest.ResponseRecorder {
		r := newTestReq(s, method, path, strings.NewReader(body))
		if !auth {
			r.Header.Del("X-CUPS-WebUI-Token")
		}
		w := httptest.NewRecorder()
		s.Handler().ServeHTTP(w, r)
		return w
	}
	if w := req(a, "GET", "/api/v1/presets", "", false); w.Code != 401 {
		t.Fatalf("unauthorized: %d", w.Code)
	}
	body := `{"name":"Office duplex","options":{"PageSize":"A4","ColorModel":"Gray","Duplex":"None"}}`
	if w := req(a, "POST", queue+"/presets", body, true); w.Code != 201 {
		t.Fatalf("create: %d %s", w.Code, w.Body)
	}
	file := filepath.Join(usb, portablePresetsFile)
	raw, err := os.ReadFile(file)
	if err != nil || strings.Contains(string(raw), "Office_LaserJet_Pro") {
		t.Fatalf("unexpected preset storage %s %v", raw, err)
	}
	if w := req(a, "POST", queue+"/presets", body, true); w.Code != 409 {
		t.Fatalf("duplicate: %d", w.Code)
	}
	if w := req(a, "POST", queue+"/presets", `{"name":"bad","options":{"Duplexer":"False"}}`, true); w.Code != 409 {
		t.Fatalf("accessory: %d %s", w.Code, w.Body)
	}
	if w := req(a, "POST", queue+"/presets", `{"name":"secret","options":{"UserPIN":"1234"}}`, true); w.Code != 400 {
		t.Fatalf("credential: %d", w.Code)
	}
	b, m := setupTestServer()
	b.DisableLaunchAgent()
	b.EnablePresets(true, exe)
	if w := req(b, "GET", "/api/v1/presets", "", true); w.Code != 200 || !strings.Contains(w.Body.String(), "Office duplex") {
		t.Fatalf("reopen: %d %s", w.Code, w.Body)
	}
	if w := req(b, "POST", queue+"/presets/Office%20duplex/apply", "", true); w.Code != 200 {
		t.Fatalf("apply: %d %s", w.Code, w.Body)
	} else {
		var reply struct {
			Changed int `json:"changed"`
		}
		if json.Unmarshal(w.Body.Bytes(), &reply) != nil || reply.Changed != 3 {
			t.Fatalf("unexpected change count: %s", w.Body)
		}
	}
	opts, _ := m.GetPrinterOptions("Office_LaserJet_Pro")
	for _, o := range opts.General {
		if o.Key == "PageSize" && o.CurrentValue != "A4" || o.Key == "ColorModel" && o.CurrentValue != "Gray" || o.Key == "Duplex" && o.CurrentValue != "None" || o.Key == "InputSlot" && o.CurrentValue != "Auto" {
			t.Fatalf("bad readback: %+v", o)
		}
	}
	if w := req(b, "POST", queue+"/presets/Office%20duplex/apply", "", true); w.Code != 200 || !strings.Contains(w.Body.String(), `"changed":0`) {
		t.Fatalf("repeat: %s", w.Body)
	}
	before, _ := os.ReadFile(file)
	if w := req(b, "POST", "/api/v1/printers/Warehouse_Zebra_Labels/presets/Office%20duplex/apply", "", true); w.Code != 409 {
		t.Fatalf("incompatible driver: %d %s", w.Code, w.Body)
	}
	z, _ := m.GetPrinterOptions("Warehouse_Zebra_Labels")
	if z.General[0].CurrentValue != "4x6" {
		t.Fatal("incompatible queue changed")
	}
	if w := req(b, "POST", "/api/v1/printers/Nonexistent/presets/Office%20duplex/apply", "", true); w.Code != 404 {
		t.Fatalf("incompatible: %d %s", w.Code, w.Body)
	}
	after, _ := os.ReadFile(file)
	if string(before) != string(after) {
		t.Fatal("apply changed preset storage")
	}
	if w := req(b, "DELETE", "/api/v1/presets/Office%20duplex", "", true); w.Code != 200 {
		t.Fatalf("delete: %d", w.Code)
	}
	if w := req(a, "GET", "/api/v1/presets", "", true); w.Code != 200 || strings.Contains(w.Body.String(), "Office duplex") {
		t.Fatalf("delete persistence: %s", w.Body)
	}
}
func TestPresetMalformedPreservedAndTranslocation(t *testing.T) {
	dir := t.TempDir()
	f := filepath.Join(dir, portablePresetsFile)
	original := []byte("{broken")
	if err := os.WriteFile(f, original, 0600); err != nil {
		t.Fatal(err)
	}
	s, _ := setupTestServer()
	s.EnablePresets(true, filepath.Join(dir, "Portable.app", "Contents", "MacOS", "cups-webui"))
	w := httptest.NewRecorder()
	s.Handler().ServeHTTP(w, newTestReq(s, "POST", "/api/v1/printers/Office_LaserJet_Pro/presets", strings.NewReader(`{"name":"Valid","options":{"PageSize":"A4"}}`)))
	if w.Code != 409 {
		t.Fatalf("malformed storage: %d %s", w.Code, w.Body)
	}
	after, _ := os.ReadFile(f)
	if string(after) != string(original) {
		t.Fatal("invalid file overwritten")
	}
	s.EnablePresets(true, "/private/var/folders/x/AppTranslocation/y/d/Portable.app/Contents/MacOS/cups-webui")
	if s.presets.unavailable == "" || s.presets.path != "" {
		t.Fatal("translocated path must fail closed")
	}
}

func TestBuiltinsAndImport(t *testing.T) {
	s, m := setupTestServer()
	s.DisableLaunchAgent()
	s.EnablePresets(true, filepath.Join(t.TempDir(), "Portable.app", "Contents", "MacOS", "cups-webui"))
	req := func(method, path, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		s.Handler().ServeHTTP(w, newTestReq(s, method, path, strings.NewReader(body)))
		return w
	}
	const q = "/api/v1/printers/Office_LaserJet_Pro"
	w := req("GET", q+"/builtin-presets", "")
	var builtins []builtinPreset
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &builtins) != nil || len(builtins) != 2 {
		t.Fatalf("included presets: %d %s", w.Code, w.Body)
	}
	for _, p := range builtins {
		if len(p.Options) != 3 || len(p.Unsupported) != 0 || p.Options["PageSize"] != "Letter" {
			t.Fatalf("unexpected builtin: %+v", p)
		}
	}
	if w = req("POST", q+"/builtin-presets/mono-simplex-letter/apply", ""); w.Code != 200 {
		t.Fatalf("mono preset: %d %s", w.Code, w.Body)
	}
	opts, _ := m.GetPrinterOptions("Office_LaserJet_Pro")
	for _, o := range opts.General {
		if o.Key == "Duplex" && o.CurrentValue != "None" || o.Key == "ColorModel" && o.CurrentValue != "Gray" {
			t.Fatal("mono/simplex mismatch")
		}
	}
	if w = req("POST", q+"/builtin-presets/color-duplex-letter/apply", ""); w.Code != 200 {
		t.Fatalf("colour preset: %d %s", w.Code, w.Body)
	}
	opts, _ = m.GetPrinterOptions("Office_LaserJet_Pro")
	for _, o := range opts.General {
		if o.Key == "Duplex" && o.CurrentValue != "DuplexNoTumble" || o.Key == "ColorModel" && o.CurrentValue != "Color" {
			t.Fatal("colour/duplex mismatch")
		}
	}
	if w = req("POST", "/api/v1/printers/Warehouse_Zebra_Labels/builtin-presets/mono-simplex-letter/apply", ""); w.Code != 409 {
		t.Fatalf("unsupported builtin: %d", w.Code)
	}
	z, _ := m.GetPrinterOptions("Warehouse_Zebra_Labels")
	if z.General[0].CurrentValue != "4x6" {
		t.Fatal("unsupported builtin changed queue")
	}
	file := `{"version":1,"presets":[{"name":"Imported","options":{"PageSize":"A4"}}]}`
	if w = req("POST", "/api/v1/presets/import", file); w.Code != 201 {
		t.Fatalf("import: %d %s", w.Code, w.Body)
	}
	opts, _ = m.GetPrinterOptions("Office_LaserJet_Pro")
	if opts.General[0].CurrentValue != "Letter" {
		t.Fatal("import applied automatically")
	}
	if w = req("POST", "/api/v1/presets/import", file); w.Code != 409 {
		t.Fatalf("duplicate import: %d", w.Code)
	}
	if w = req("POST", "/api/v1/presets/import", `{"version":1,"presets":[{"name":"Malicious","options":{"UserPIN":"1234"}}]}`); w.Code != 400 {
		t.Fatalf("sensitive import: %d", w.Code)
	}
	if w = req("POST", q+"/presets/Imported/apply", ""); w.Code != 200 {
		t.Fatalf("imported apply: %d %s", w.Code, w.Body)
	}
}

func TestPresetMatchesDriverNotUserOverride(t *testing.T) {
	response := cups.ParseLpoptionsOutput("Office", "PageSize/Paper Size: *Letter A4\nDuplex/Sides: *None DuplexNoTumble")
	cups.ApplyPPDDefaults(response, cups.ParsePPDSummary([]byte("*DefaultPageSize: A4\n*DefaultDuplex: None\n")))
	// The user has Letter but the queue has A4: do not skip a needed write.
	changes, bad := presetMatch(response, "Office", map[string]string{"PageSize": "Letter"})
	if len(bad) != 0 || changes["PageSize"] != "Letter" {
		t.Fatalf("wrong preflight: %v %v", changes, bad)
	}
	changes, bad = presetMatch(response, "Office", map[string]string{"PageSize": "A4"})
	if len(bad) != 0 || len(changes) != 0 {
		t.Fatal("queue already has A4; no change needed")
	}
	// Unknown driver default must not be treated as confirmed.
	response.General[0].DriverDefault = ""
	_, bad = presetMatch(response, "Office", map[string]string{"PageSize": "Letter", "Duplex": "None"})
	if len(bad) != 1 || bad[0] != "PageSize" {
		t.Fatalf("unknown default not flagged: %v", bad)
	}
}
