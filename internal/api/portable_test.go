package api

import (
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestPortableRouteScope(t *testing.T) {
	s, m := setupTestServer()
	s.DisableLaunchAgent()
	s.EnablePresets(true, filepath.Join(t.TempDir(), "Portable.app", "Contents", "MacOS", "cups-webui"))
	req := func(method, path, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		s.Handler().ServeHTTP(w, newTestReq(s, method, path, strings.NewReader(body)))
		return w
	}
	const root = "/api/v1"
	const q = root + "/printers/Office_LaserJet_Pro"
	for _, r := range []struct{ method, path string }{
		{"GET", root + "/system/status"}, {"GET", root + "/jobs"}, {"GET", root + "/system/logs"}, {"GET", root + "/drivers"},
		{"GET", root + "/audit/summary"}, {"GET", root + "/events"}, {"GET", q + "/accessories"}, {"GET", q + "/audit"},
		{"POST", root + "/printers"}, {"DELETE", q}, {"PUT", q}, {"PUT", q + "/driver"}, {"POST", q + "/pause"},
		{"POST", q + "/purge"}, {"POST", q + "/duplicate"}, {"POST", q + "/default"}, {"POST", root + "/system/launchagent"},
		{"PUT", root + "/server/settings"}, {"POST", root + "/jobs/1/cancel"}, {"POST", root + "/ppds/validate"},
	} {
		if w := req(r.method, r.path, "{}"); w.Code != 403 {
			t.Errorf("portable allowed %s %s: %d %s", r.method, r.path, w.Code, w.Body)
		}
	}
	w := req("GET", root+"/printers", "")
	if w.Code != 200 || strings.Contains(w.Body.String(), "\"uri\"") || strings.Contains(w.Body.String(), "\"diagnostic\"") || strings.Contains(w.Body.String(), "\"queued_jobs_count\"") {
		t.Fatalf("unexpected list %d %s", w.Code, w.Body)
	}
	if w = req("PUT", q+"/options", `{"options":{"PageSize":"A4","Duplexer":"False"}}`); w.Code != 409 {
		t.Fatalf("accessory write not rejected: %d", w.Code)
	}
	if w = req("PUT", root+"/printers/Deleted_Elsewhere/options", `{"options":{"PageSize":"A4"}}`); w.Code != 404 {
		t.Fatalf("stale portable queue did not return 404: %d", w.Code)
	}
	if w = req("PUT", q+"/options", `{"options":{"PageSize":"A4"}}`); w.Code != 200 {
		t.Fatalf("default write rejected: %d", w.Code)
	}
	opts, _ := m.GetPrinterOptions("Office_LaserJet_Pro")
	if opts.General[0].DriverDefault != "A4" {
		t.Fatal("default not saved")
	}
	if w = req("POST", q+"/test-page", ""); w.Code != 200 || !strings.Contains(w.Body.String(), "job_id") {
		t.Fatalf("test print: %d %s", w.Code, w.Body)
	}
	if w = req("GET", root+"/presets", ""); w.Code != 200 {
		t.Fatalf("presets: %d", w.Code)
	}
}
