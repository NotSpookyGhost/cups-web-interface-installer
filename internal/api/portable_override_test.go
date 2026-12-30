package api

import (
	"errors"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/PaperCutSoftware/cups-web-interface/internal/cups"
)

// Model user preference independently of the CUPS queue. In particular, a
// successful lpadmin write must not silently clear this map.
type overrideFixture struct {
	cups.Adapter
	overrides                                      map[string]string
	removed                                        []string
	failWrite, ignoreWrite, failClear, ignoreClear bool
}

func (f *overrideFixture) GetPrinterOptions(name string) (*cups.PrinterOptionsResponse, error) {
	opts, err := f.Adapter.GetPrinterOptions(name)
	if err == nil {
		for i := range opts.General {
			if value, ok := f.overrides[opts.General[i].Key]; ok {
				opts.General[i].CurrentValue = value
			}
		}
	}
	return opts, err
}
func (f *overrideFixture) SetPrinterOptions(name string, values map[string]string) error {
	if f.failWrite {
		return errors.New("denied")
	}
	if f.ignoreWrite {
		return nil
	}
	return f.Adapter.SetPrinterOptions(name, values)
}
func (f *overrideFixture) ClearUserPrinterOptions(name string, keys []string) error {
	f.removed = append(f.removed, keys...)
	if f.failClear {
		return errors.New("denied")
	}
	if !f.ignoreClear {
		for _, key := range keys {
			delete(f.overrides, key)
		}
	}
	return nil
}

func TestPortableUserOverrideApplication(t *testing.T) {
	const q = "/api/v1/printers/Office_LaserJet_Pro"
	for _, tc := range []struct {
		name, path, method, body                                 string
		portable, failWrite, ignoreWrite, failClear, ignoreClear bool
		status                                                   int
		wantRemoved                                              []string
	}{
		{name: "manual changed queue", path: "/options", method: "PUT", body: `{"options":{"PageSize":"A4"}}`, portable: true, status: 200, wantRemoved: []string{"PageSize"}},
		{name: "manual already matches queue", path: "/options", method: "PUT", body: `{"options":{"PageSize":"Letter"}}`, portable: true, status: 200, wantRemoved: []string{"PageSize"}},
		{name: "builtin matches queue and conflicts", path: "/builtin-presets/color-duplex-letter/apply", method: "POST", portable: true, status: 200, wantRemoved: []string{"ColorModel", "Duplex", "PageSize"}},
		{name: "saved preset", path: "/presets/Existing/apply", method: "POST", portable: true, status: 200, wantRemoved: []string{"PageSize"}},
		{name: "unsupported", path: "/options", method: "PUT", body: `{"options":{"PageSize":"Letter","Duplexer":"False"}}`, portable: true, status: 409},
		{name: "queue write failed", path: "/options", method: "PUT", body: `{"options":{"PageSize":"A4"}}`, portable: true, failWrite: true, status: 500},
		{name: "queue write unconfirmed", path: "/options", method: "PUT", body: `{"options":{"PageSize":"A4"}}`, portable: true, ignoreWrite: true, status: 409},
		{name: "override removal failed", path: "/options", method: "PUT", body: `{"options":{"PageSize":"Letter"}}`, portable: true, failClear: true, status: 409, wantRemoved: []string{"PageSize"}},
		{name: "override removal unconfirmed", path: "/options", method: "PUT", body: `{"options":{"PageSize":"Letter"}}`, portable: true, ignoreClear: true, status: 409, wantRemoved: []string{"PageSize"}},
		{name: "installed remains queue-only", path: "/options", method: "PUT", body: `{"options":{"PageSize":"A4"}}`, status: 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := &overrideFixture{Adapter: cups.NewMockAdapter(), overrides: map[string]string{"PageSize": "Legal", "ColorModel": "Gray", "Duplex": "None", "InputSlot": "Tray2"}, failWrite: tc.failWrite, ignoreWrite: tc.ignoreWrite, failClear: tc.failClear, ignoreClear: tc.ignoreClear}
			s := NewServer(f, nil, testSecretToken)
			s.DisableLaunchAgent()
			if tc.portable {
				s.EnablePresets(true, filepath.Join(t.TempDir(), "Portable.app", "Contents", "MacOS", "cups-webui"))
			}
			req := func(method, path, body string) *httptest.ResponseRecorder {
				w := httptest.NewRecorder()
				s.Handler().ServeHTTP(w, newTestReq(s, method, q+path, strings.NewReader(body)))
				return w
			}
			if tc.name == "saved preset" {
				w := req("POST", "/presets", `{"name":"Existing","options":{"PageSize":"Letter"}}`)
				if w.Code != 201 {
					t.Fatalf("create preset %d %s", w.Code, w.Body)
				}
			}
			w := req(tc.method, tc.path, tc.body)
			if w.Code != tc.status {
				t.Fatalf("got %d want %d: %s", w.Code, tc.status, w.Body)
			}
			if !reflect.DeepEqual(f.removed, tc.wantRemoved) {
				t.Fatalf("removed %v want %v", f.removed, tc.wantRemoved)
			}
			if f.overrides["InputSlot"] != "Tray2" {
				t.Fatal("unrelated preference changed")
			}
			if tc.status == 200 && tc.portable {
				for _, key := range tc.wantRemoved {
					if _, ok := f.overrides[key]; ok {
						t.Fatalf("override %s remains", key)
					}
				}
			}
			if tc.name == "manual already matches queue" || tc.name == "saved preset" {
				if f.overrides["ColorModel"] != "Gray" || f.overrides["Duplex"] != "None" {
					t.Fatal("other overrides changed")
				}
			}
			if tc.name == "builtin matches queue and conflicts" {
				w = req(tc.method, tc.path, tc.body)
				if w.Code != 200 || !strings.Contains(w.Body.String(), `"changed":0`) {
					t.Fatalf("repeat %d: %s", w.Code, w.Body)
				}
			}
		})
	}
}
