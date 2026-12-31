package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/PaperCutSoftware/cups-web-interface/internal/cups"
)

const presetLimit = 1 << 20
const portablePresetsFile = "CUPS Web UI Presets.json"

type queuePreset struct {
	Name    string            `json:"name"`
	Options map[string]string `json:"options"`
}
type presetDocument struct {
	Version int           `json:"version"`
	Presets []queuePreset `json:"presets"`
}
type presetStore struct {
	mu          sync.Mutex
	path        string
	portable    bool
	unavailable string
}

// EnablePresets is only called for native desktop sessions. The executable path
// comes from the running binary, never an HTTP client.
func (s *Server) EnablePresets(portable bool, executable string) {
	s.portableOnly = portable
	p := &presetStore{portable: portable}
	if portable {
		// .../CUPS Web UI Portable.app/Contents/MacOS/cups-webui
		app := filepath.Dir(filepath.Dir(filepath.Dir(executable)))
		if filepath.Ext(app) != ".app" || strings.Contains(executable, "/AppTranslocation/") {
			p.unavailable = "Move the complete portable app to a writable USB folder and reopen it; presets cannot be stored from this launch location."
		} else {
			p.path = filepath.Join(filepath.Dir(app), portablePresetsFile)
		}
	} else {
		home, err := os.UserHomeDir()
		if err != nil {
			p.unavailable = "Cannot locate your user profile."
		} else {
			p.path = filepath.Join(home, ".cups-webui", "presets.json")
		}
	}
	s.presets = p
}

func presetKeyOK(key string) bool {
	if len(key) > 128 || key != strings.TrimSpace(key) || !cups.IsValidOptionKey(key) {
		return false
	}
	return !presetSensitive(key)
}

func presetSensitive(value string) bool {
	k := strings.ToLower(strings.NewReplacer(" ", "", "-", "", "_", "").Replace(value))
	for _, banned := range []string{"password", "passcode", "pin", "account", "username", "userid", "auth", "credential", "secureprint", "jobname", "jobowner", "billing"} {
		if strings.Contains(k, banned) {
			return true
		}
	}
	return false
}
func presetValid(p queuePreset) bool {
	if p.Name != strings.TrimSpace(p.Name) || p.Name == "" || len(p.Name) > 100 || strings.IndexFunc(p.Name, unicode.IsControl) >= 0 || len(p.Options) == 0 || len(p.Options) > 256 {
		return false
	}
	for k, v := range p.Options {
		if !presetKeyOK(k) || (strings.EqualFold(v, "custom") || strings.EqualFold(v, "_custom")) || v == "" || v != strings.TrimSpace(v) || !cups.IsValidOptionValue(v) {
			return false
		}
	}
	return true
}
func (p *presetStore) read() (presetDocument, error) {
	empty := presetDocument{Version: 1, Presets: []queuePreset{}}
	if p.unavailable != "" {
		return empty, errors.New(p.unavailable)
	}
	info, err := os.Lstat(p.path)
	if os.IsNotExist(err) {
		return empty, nil
	}
	if err != nil {
		return empty, err
	}
	if !info.Mode().IsRegular() || info.Size() > presetLimit {
		return empty, errors.New("Preset file is not a regular file or exceeds the size limit.")
	}
	f, err := os.Open(p.path)
	if err != nil {
		return empty, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, presetLimit+1))
	if err != nil {
		return empty, err
	}
	var d presetDocument
	if len(b) > presetLimit || json.Unmarshal(b, &d) != nil || d.Version != 1 || len(d.Presets) > 100 {
		return empty, errors.New("Preset file is invalid or from an unsupported version; it was not changed.")
	}
	seen := map[string]bool{}
	for _, v := range d.Presets {
		n := strings.ToLower(v.Name)
		if !presetValid(v) || seen[n] {
			return empty, errors.New("Preset file contains invalid or duplicate entries; it was not changed.")
		}
		seen[n] = true
	}
	if d.Presets == nil {
		d.Presets = []queuePreset{}
	}
	return d, nil
}
func (p *presetStore) write(d presetDocument) error {
	if p.unavailable != "" {
		return errors.New(p.unavailable)
	}
	b, err := json.MarshalIndent(d, "", "  ")
	if err != nil {
		return err
	}
	if len(b) > presetLimit {
		return errors.New("Preset storage is full.")
	}
	dir := filepath.Dir(p.path)
	if !p.portable {
		if err = os.MkdirAll(dir, 0700); err != nil {
			return err
		}
	}
	f, err := os.CreateTemp(dir, ".cups-presets-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	defer f.Close()
	if _, err = f.Write(append(b, '\n')); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), p.path)
}
func (s *Server) presetAccess(w http.ResponseWriter, r *http.Request) *presetStore {
	if s.presets == nil {
		writeError(w, 404, "Presets are available in the desktop app.")
		return nil
	}
	if !s.isAuthenticated(r) {
		writeError(w, 401, "The desktop session token is required.")
		return nil
	}
	return s.presets
}
func (s *Server) handleListPresets(w http.ResponseWriter, r *http.Request) {
	p := s.presetAccess(w, r)
	if p == nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	d, err := p.read()
	if err != nil {
		writeError(w, 409, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"presets": d.Presets, "portable": p.portable})
}
func presetCurrent(o cups.PrinterOption) string {
	return o.DriverDefault
}

// Match only explicit, general option keys and exact driver choices. No
// best-guess translations, unknown settings or installable accessory changes.
func presetMatch(opts *cups.PrinterOptionsResponse, name string, values map[string]string) (map[string]string, []string) {
	changes := map[string]string{}
	var bad []string
	if opts == nil || opts.PrinterName != name {
		return changes, []string{"queue changed"}
	}
	for k, v := range values {
		found := false
		if presetKeyOK(k) && !strings.EqualFold(v, "custom") && !strings.EqualFold(v, "_custom") {
			for _, o := range opts.General {
				if o.Key != k || presetSensitive(o.DisplayName) {
					continue
				}
				for _, c := range o.Choices {
					if c.Name == v && presetCurrent(o) != "" {
						found = true
						if presetCurrent(o) != v {
							changes[k] = v
						}
						break
					}
				}
			}
		}
		if !found {
			bad = append(bad, k)
		}
	}
	sort.Strings(bad)
	return changes, bad
}
func (s *Server) handleCreatePreset(w http.ResponseWriter, r *http.Request) {
	p := s.presetAccess(w, r)
	if p == nil {
		return
	}
	name := r.PathValue("name")
	if !cups.IsValidPrinterName(name) {
		writeError(w, 400, "Invalid queue.")
		return
	}
	var v queuePreset
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, presetLimit))
	dec.DisallowUnknownFields()
	if dec.Decode(&v) != nil || !presetValid(v) {
		writeError(w, 400, "Invalid preset name or options.")
		return
	}
	if dec.Decode(new(any)) != io.EOF {
		writeError(w, 400, "Invalid preset body.")
		return
	}
	opts, err := s.adapter.GetPrinterOptions(name)
	if err != nil {
		writeError(w, 409, "Could not read queue defaults.")
		return
	}
	if _, bad := presetMatch(opts, name, v.Options); len(bad) > 0 {
		writeError(w, 409, "Unsupported options: "+strings.Join(bad, ", "))
		return
	}
	storePreset(w, p, v)
}
func (s *Server) handleImportPreset(w http.ResponseWriter, r *http.Request) {
	p := s.presetAccess(w, r)
	if p == nil {
		return
	}
	var d presetDocument
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, presetLimit))
	dec.DisallowUnknownFields()
	if dec.Decode(&d) != nil || d.Version != 1 || len(d.Presets) != 1 || !presetValid(d.Presets[0]) || dec.Decode(new(any)) != io.EOF {
		writeError(w, 400, "Invalid shared preset. Import a version 1 JSON file containing one preset.")
		return
	}
	// Imported values are inert until explicitly applied and matched on a target.
	storePreset(w, p, d.Presets[0])
}
func storePreset(w http.ResponseWriter, p *presetStore, v queuePreset) {
	p.mu.Lock()
	defer p.mu.Unlock()
	d, err := p.read()
	if err != nil {
		writeError(w, 409, err.Error())
		return
	}
	for _, existing := range d.Presets {
		if strings.EqualFold(existing.Name, v.Name) {
			writeError(w, 409, "A preset with that name already exists.")
			return
		}
	}
	if len(d.Presets) >= 100 {
		writeError(w, 409, "Preset limit reached.")
		return
	}
	d.Presets = append(d.Presets, v)
	if err = p.write(d); err != nil {
		writeError(w, 409, "Could not save preset. Check that the storage location is writable. "+err.Error())
		return
	}
	writeJSON(w, 201, v)
}
func (s *Server) handleDeletePreset(w http.ResponseWriter, r *http.Request) {
	p := s.presetAccess(w, r)
	if p == nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	d, err := p.read()
	if err != nil {
		writeError(w, 409, err.Error())
		return
	}
	for i, v := range d.Presets {
		if v.Name == r.PathValue("preset") {
			d.Presets = append(d.Presets[:i], d.Presets[i+1:]...)
			if err = p.write(d); err != nil {
				writeError(w, 409, "Could not delete preset: "+err.Error())
				return
			}
			writeJSON(w, 200, map[string]string{"status": "ok"})
			return
		}
	}
	writeError(w, 404, "Preset not found.")
}
func (s *Server) handleApplyPreset(w http.ResponseWriter, r *http.Request) {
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
	d, err := p.read()
	if err != nil {
		writeError(w, 409, err.Error())
		return
	}
	var selected *queuePreset
	for i := range d.Presets {
		if d.Presets[i].Name == r.PathValue("preset") {
			selected = &d.Presets[i]
			break
		}
	}
	if selected == nil {
		writeError(w, 404, "Preset not found.")
		return
	}
	opts, err := s.adapter.GetPrinterOptions(name)
	if err != nil {
		if errors.Is(err, cups.ErrPrinterNotFound) {
			writeError(w, 404, "CUPS no longer has this queue.")
			return
		}
		writeError(w, 409, "Could not read current queue defaults.")
		return
	}
	s.applyPresetValues(w, name, opts, selected.Options, "")
}
func (s *Server) applyPresetValues(w http.ResponseWriter, name string, opts *cups.PrinterOptionsResponse, values map[string]string, notice string) {
	if s.portableOnly {
		if latest, changed := s.applyPortableDefaults(w, name, values, true); latest != nil {
			writeJSON(w, 200, map[string]any{"changed": changed, "options": latest, "notice": notice})
		}
		return
	}
	changes, bad := presetMatch(opts, name, values)
	if len(bad) > 0 {
		writeError(w, 409, "Preset does not match this queue; no changes applied. Unsupported: "+strings.Join(bad, ", "))
		return
	}
	if len(changes) > 0 {
		if err := s.adapter.SetPrinterOptions(name, changes); err != nil {
			if errors.Is(err, cups.ErrPrinterNotFound) {
				writeError(w, 404, "CUPS no longer has this queue.")
				return
			}
			writeError(w, 500, "CUPS could not complete the preset. Recheck current defaults before retrying: "+err.Error())
			return
		}
		s.events.Broadcast(SSEEvent{Type: "printer_update", Action: "options_change", Target: name})
	}
	latest, err := s.adapter.GetPrinterOptions(name)
	if err != nil {
		writeError(w, 500, "CUPS was contacted but the result could not be verified. Reload the queue.")
		return
	}
	pending, bad := presetMatch(latest, name, values)
	if len(pending) > 0 || len(bad) > 0 {
		writeError(w, 409, fmt.Sprintf("CUPS did not confirm every preset option (%d unconfirmed). Reload and review the queue before retrying.", len(pending)+len(bad)))
		return
	}
	writeJSON(w, 200, map[string]any{"changed": len(changes), "options": latest, "notice": notice})
}
