package cups

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// liveTestsEnv opts in to the tests that change this Mac's CUPS: they add
// and delete a queue, set the default printer and change a printer's option.
// They put back what they change, but a run that is interrupted may not.
const liveTestsEnv = "CUPS_WEBUI_LIVE_TESTS"

// requireLiveCUPS skips t unless liveTestsEnv is "1" and lpadmin is there,
// so a plain "go test ./..." never changes the machine it runs on.
func requireLiveCUPS(t *testing.T) {
	t.Helper()
	if os.Getenv(liveTestsEnv) != "1" {
		t.Skipf("changes this Mac's CUPS; set %s=1 to run it (make test-live)", liveTestsEnv)
	}
	if _, err := exec.LookPath("lpadmin"); err != nil {
		t.Skip("lpadmin not installed on this system")
	}
}

func TestCLIAdapterGetDriversReal(t *testing.T) {
	if _, err := exec.LookPath("lpinfo"); err != nil {
		t.Skip("lpinfo not installed on this system")
	}

	adapter := NewCLIAdapter()
	drivers, err := adapter.GetDrivers("kyocera")
	if err != nil {
		t.Fatalf("failed to get drivers: %v", err)
	}

	if len(drivers) == 0 {
		t.Log("No Kyocera drivers found on this system, skipping check")
		return
	}

	// Verify that driver names are NOT truncated at the first space
	for _, d := range drivers {
		if strings.HasPrefix(d.Name, "Library/Printers/") {
			if !strings.HasSuffix(d.Name, ".ppd") && !strings.HasSuffix(d.Name, ".PPD") && !strings.HasSuffix(d.Name, ".gz") {
				// If the file on disk has an extension, it shouldn't have been cut off before the extension
				t.Errorf("Driver name looks truncated: %q", d.Name)
			}
		}
	}
	t.Logf("Successfully found %d Kyocera drivers with complete names", len(drivers))
}

func TestCLIAdapterAddAndRemoveKyoceraPrinter(t *testing.T) {
	requireLiveCUPS(t)

	adapter := NewCLIAdapter()
	drivers, err := adapter.GetDrivers("kyocera")
	if err != nil || len(drivers) == 0 {
		t.Skip("Kyocera drivers not available on this machine")
	}

	selectedDriver := drivers[0].Name
	testQueue := "CUPS_webui_Kyocera_TestQueue"

	// Ensure cleanup in case of prior run, and after this one even if it
	// fails partway.
	_ = adapter.DeletePrinter(testQueue)
	t.Cleanup(func() { _ = adapter.DeletePrinter(testQueue) })

	params := AddPrinterParams{
		Name:        testQueue,
		URI:         "socket://192.168.1.65:9100",
		Description: "CUPS webui Kyocera Test",
		Location:    "Test Lab",
		Model:       selectedDriver,
		Shared:      false,
	}

	err = adapter.AddPrinter(params)
	if err != nil {
		t.Fatalf("AddPrinter with driver %q failed: %v", selectedDriver, err)
	}

	// Clean up after test
	err = adapter.DeletePrinter(testQueue)
	if err != nil {
		t.Fatalf("DeletePrinter failed: %v", err)
	}
}

func TestCLIAdapterSetDefaultPrinter(t *testing.T) {
	requireLiveCUPS(t)

	adapter := NewCLIAdapter()
	printers, err := adapter.GetPrinters()
	if err != nil || len(printers) == 0 {
		t.Skip("no printers installed on this system")
	}
	// Put the default printer back afterwards. SetDefaultPrinter also sets
	// this account's own default (lpoptions -d), and "before" may be that
	// rather than the system default, so both end up as "before". With no
	// default to begin with, lpadmin can't clear it again, so say so.
	before, err := adapter.GetSystemStatus()
	if err != nil {
		t.Fatalf("GetSystemStatus failed: %v", err)
	}
	t.Cleanup(func() {
		if before.DefaultPrinter == "" {
			t.Logf("there was no default printer before; %q is the default now", printers[0].Name)
			return
		}
		if err := adapter.SetDefaultPrinter(before.DefaultPrinter); err != nil {
			t.Errorf("couldn't set the default printer back to %q: %v", before.DefaultPrinter, err)
		}
	})

	target := printers[0].Name
	err = adapter.SetDefaultPrinter(target)
	if err != nil {
		t.Fatalf("SetDefaultPrinter(%q) failed: %v", target, err)
	}

	status, err := adapter.GetSystemStatus()
	if err != nil {
		t.Fatalf("GetSystemStatus failed: %v", err)
	}
	if status.DefaultPrinter != target {
		t.Errorf("expected default printer %q, got %q", target, status.DefaultPrinter)
	}

	refreshedPrinters, err := adapter.GetPrinters()
	if err != nil {
		t.Fatalf("GetPrinters failed: %v", err)
	}
	var foundDefault bool
	for _, p := range refreshedPrinters {
		if p.Name == target && p.IsDefault {
			foundDefault = true
			break
		}
	}
	if !foundDefault {
		t.Errorf("expected printer %q to have IsDefault=true after SetDefaultPrinter", target)
	}
}

func TestCLIAdapterSetPrinterOptions(t *testing.T) {
	requireLiveCUPS(t)

	adapter := NewCLIAdapter()
	printers, err := adapter.GetPrinters()
	if err != nil || len(printers) == 0 {
		t.Skip("no printers installed on this system")
	}

	target := printers[0].Name
	opts, err := adapter.GetPrinterOptions(target)
	if err != nil || opts == nil || len(opts.General) == 0 {
		t.Skip("printer has no PPD options available to test")
	}

	firstOpt := opts.General[0]
	if len(firstOpt.Choices) == 0 {
		t.Skip("no choices for option")
	}

	// Put the driver file's value back afterwards: CurrentValue can be the
	// account's own lpoptions value, which the save no longer writes.
	was := firstOpt.DriverDefault
	if was == "" {
		was = firstOpt.CurrentValue
	}
	if was != "" {
		t.Cleanup(func() {
			if err := adapter.SetPrinterOptions(target, map[string]string{firstOpt.Key: was}); err != nil {
				t.Errorf("couldn't set %s back to %q on %q: %v", firstOpt.Key, was, target, err)
			}
		})
	} else {
		t.Logf("%s on %q had no current value to put back; it is left as %q", firstOpt.Key, target, firstOpt.Choices[0].Name)
	}

	choice := firstOpt.Choices[0].Name
	err = adapter.SetPrinterOptions(target, map[string]string{
		firstOpt.Key: choice,
	})
	if err != nil {
		t.Fatalf("SetPrinterOptions failed: %v", err)
	}
}

func TestModifyPrinterArgs(t *testing.T) {
	str := func(s string) *string { return &s }
	boolean := func(b bool) *bool { return &b }

	tests := []struct {
		name   string
		params ModifyPrinterParams
		want   []string
	}{
		{
			name:   "nothing supplied changes nothing",
			params: ModifyPrinterParams{},
			want:   []string{"-p", "Q"},
		},
		{
			name:   "empty description and location are cleared, not skipped",
			params: ModifyPrinterParams{Description: str(""), Location: str("")},
			want:   []string{"-p", "Q", "-D", "", "-L", ""},
		},
		{
			name:   "only the supplied field is sent",
			params: ModifyPrinterParams{Location: str("Level 2")},
			want:   []string{"-p", "Q", "-L", "Level 2"},
		},
		{
			name:   "omitted sharing is left alone",
			params: ModifyPrinterParams{Description: str("Front desk")},
			want:   []string{"-p", "Q", "-D", "Front desk"},
		},
		{
			name:   "sharing can be turned off explicitly",
			params: ModifyPrinterParams{Shared: boolean(false)},
			want:   []string{"-p", "Q", "-o", "printer-is-shared=false"},
		},
		{
			name: "full save as sent by the settings screen",
			params: ModifyPrinterParams{
				URI:         "papercut:socket://192.168.1.50:9100",
				Description: str("Front desk"),
				Location:    str(""),
				Shared:      boolean(true),
			},
			want: []string{"-p", "Q", "-v", "papercut:socket://192.168.1.50:9100", "-D", "Front desk", "-L", "", "-o", "printer-is-shared=true"},
		},
	}
	for _, tc := range tests {
		got := modifyPrinterArgs("Q", tc.params)
		if strings.Join(got, "\x00") != strings.Join(tc.want, "\x00") {
			t.Errorf("%s:\n got  %q\n want %q", tc.name, got, tc.want)
		}
	}
}

func TestDescribeAddFailure(t *testing.T) {
	cmdErr := &CommandError{Name: "lpadmin", Args: []string{"-p", "Q"}, Detail: "lpadmin: Unable to connect to \"192.0.2.13:631\""}
	tests := []struct {
		name     string
		err      error
		timedOut bool
		model    string
		want     []string
		notWant  []string
	}{
		{"shows what CUPS said, not the command", cmdErr, false, "drv:///sample.drv/generic.ppd",
			[]string{"failed to create printer: Unable to connect"}, []string{"lpadmin", "-p", "IPP Everywhere"}},
		{"timeout says how long it waited", &CommandError{Name: "lpadmin", Detail: "signal: killed"}, true, "",
			[]string{"didn't finish creating the queue within 45 seconds"}, []string{"signal: killed"}},
		{"IPP Everywhere explains the printer must answer", cmdErr, false, "everywhere",
			[]string{"Unable to connect", "printer must be on and reachable"}, nil},
		{"other errors pass through", errors.New("boom"), false, "", []string{"failed to create printer: boom"}, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := describeAddFailure(tt.err, tt.timedOut, tt.model)
			for _, w := range tt.want {
				if !strings.Contains(got, w) {
					t.Errorf("%q doesn't contain %q", got, w)
				}
			}
			for _, w := range tt.notWant {
				if strings.Contains(got, w) {
					t.Errorf("%q contains %q", got, w)
				}
			}
		})
	}
}

func TestCommandErrorKeepsItsMessage(t *testing.T) {
	err := &CommandError{Name: "lpadmin", Args: []string{"-x", "Q"}, Detail: "No such printer"}
	if got, want := err.Error(), "command lpadmin [-x Q] failed: No such printer"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestParseCupstestppd(t *testing.T) {
	out := `KMC368.ppd:
    DETAILED CONFORMANCE TEST RESULTS
        PASS    DefaultImageableArea
      **FAIL**  Bad FileVersion “11.10.1A”
                REF: Page 56, section 5.3.
        WARN    Size “A3JIS” should be the Adobe standard name “A3”.
FAIL: old style failure
WARN: old style warning
`
	warnings, failures := parseCupstestppd(out)
	wantF := []string{"Bad FileVersion “11.10.1A”", "old style failure"}
	wantW := []string{"Size “A3JIS” should be the Adobe standard name “A3”.", "old style warning"}
	if strings.Join(failures, "|") != strings.Join(wantF, "|") {
		t.Errorf("failures = %q, want %q", failures, wantF)
	}
	if strings.Join(warnings, "|") != strings.Join(wantW, "|") {
		t.Errorf("warnings = %q, want %q", warnings, wantW)
	}
}

func TestPPDReadFailures(t *testing.T) {
	exitWith := func(code int) error {
		err := exec.Command("sh", "-c", fmt.Sprintf("exit %d", code)).Run()
		if err == nil {
			t.Fatal("expected an exit error")
		}
		return err
	}
	formatOut := "x.ppd: FAIL\n      **FAIL**  Unable to open PPD file - Missing *PPD-Adobe-4.x header on line 1.\n"
	conformanceOut := "      **FAIL**  Bad FileVersion “11.10.1A”\n        WARN    Size “A3JIS” should be the Adobe standard name “A3”.\n"
	tests := []struct {
		name     string
		runErr   error
		timedOut bool
		out      string
		want     string // "" means accepted
	}{
		{"passes", nil, false, "", ""},
		{"conformance details only: accepted, nothing reported", exitWith(4), false, conformanceOut, ""},
		{"not a readable PPD: reason shown", exitWith(3), false, formatOut, "Missing *PPD-Adobe-4.x header"},
		{"failure without a reason", exitWith(2), false, "", "couldn't be read as a PPD"},
		{"timeout", exitWith(1), true, "", "took too long"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := strings.Join(ppdReadFailures(tt.runErr, tt.timedOut, tt.out), "|")
			if tt.want == "" && got != "" {
				t.Fatalf("got %q, want none", got)
			}
			if !strings.Contains(got, tt.want) {
				t.Fatalf("got %q, want it to contain %q", got, tt.want)
			}
		})
	}
}

// Exercise the real CLI adapter against stub executables only, never a printer.
// A successful lpadmin must not call lpoptions; a stale queue must not write.
func TestQueueDefaultsAreQueueOnlyAndRejectDeletedQueue(t *testing.T) {
	dir := t.TempDir()
	log := filepath.Join(dir, "log")
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	t.Setenv("COMMAND_LOG", log)
	scripts := map[string]string{
		"lpstat":    "#!/bin/sh\nprintf '%s\\n' \"lpstat $*\" >> \"$COMMAND_LOG\"\ncase \"$2\" in Deleted) echo 'lpstat: Invalid destination name in list.' >&2; exit 1;; Offline) echo 'Unable to connect to server' >&2; exit 1;; esac\n",
		"lpadmin":   "#!/bin/sh\nprintf '%s\\n' \"lpadmin $*\" >> \"$COMMAND_LOG\"\n",
		"lpoptions": "#!/bin/sh\nprintf '%s\\n' \"lpoptions $*\" >> \"$COMMAND_LOG\"\n",
	}
	for n, script := range scripts {
		if err := os.WriteFile(filepath.Join(dir, n), []byte(script), 0700); err != nil {
			t.Fatal(err)
		}
	}
	a := NewCLIAdapter()
	if err := a.SetPrinterOptions("Office", map[string]string{"PageSize": "A4"}); err != nil {
		t.Fatal(err)
	}
	if err := a.SetPrinterOptions("Deleted", map[string]string{"PageSize": "A4"}); !errors.Is(err, ErrPrinterNotFound) {
		t.Fatalf("expected missing queue, got %v", err)
	}
	if err := a.SetPrinterOptions("Offline", map[string]string{"PageSize": "A4"}); err == nil || errors.Is(err, ErrPrinterNotFound) {
		t.Fatalf("expected check error, not 404, got %v", err)
	}
	got, err := os.ReadFile(log)
	if err != nil {
		t.Fatal(err)
	}
	want := "lpstat -p Office\nlpadmin -p Office -o PageSize=A4\nlpstat -p Deleted\nlpstat -p Offline\n"
	if string(got) != want {
		t.Fatalf("unexpected commands %q; want %q", got, want)
	}
}

func TestApplyPPDDefaultsSeparatesUserOverrides(t *testing.T) {
	resp := ParseLpoptionsOutput("Office", "PageSize/Paper Size: *Letter A4\nDuplex/Sides: None *DuplexNoTumble\nColorModel/Colour: Color *Gray")
	ppd := ParsePPDSummary([]byte("*PPD-Adobe: \"4.3\"\n*DefaultPageSize: A4\n*DefaultDuplex: None\n"))
	ApplyPPDDefaults(resp, ppd)
	byKey := map[string]PrinterOption{}
	for _, o := range resp.General {
		byKey[o.Key] = o
	}
	if byKey["PageSize"].DriverDefault != "A4" || byKey["PageSize"].CurrentValue != "Letter" {
		t.Fatalf("user override concealed queue value: %+v", byKey["PageSize"])
	}
	if byKey["Duplex"].DriverDefault != "None" || byKey["Duplex"].CurrentValue != "DuplexNoTumble" {
		t.Fatalf("wrong duplex readback: %+v", byKey["Duplex"])
	}
	if byKey["ColorModel"].DriverDefault != "" {
		t.Fatal("missing driver default must remain unknown")
	}
}

func TestClearUserPrinterOptionsRunsOnlyTargetedCommands(t *testing.T) {
	dir := t.TempDir()
	logfile := filepath.Join(dir, "calls")
	t.Setenv("PATH", dir)
	t.Setenv("CALL_LOG", logfile)
	for _, name := range []string{"lpstat", "lpoptions", "lpadmin"} {
		script := "#!/bin/sh\nprintf '%s\\n' \"" + name + " $*\" >> \"$CALL_LOG\"\n"
		if err := os.WriteFile(filepath.Join(dir, name), []byte(script), 0700); err != nil {
			t.Fatal(err)
		}
	}
	a := NewCLIAdapter()
	if err := a.ClearUserPrinterOptions("Office", []string{"PageSize", "-x"}); err == nil {
		t.Fatal("unsafe key accepted")
	}
	if _, err := os.Stat(logfile); !os.IsNotExist(err) {
		t.Fatal("invalid input executed command")
	}
	err := a.ClearUserPrinterOptions("Office", []string{"PageSize", "Duplex"})
	if os.Getuid() == 0 || os.Geteuid() == 0 {
		if err == nil {
			t.Fatal("root could modify global defaults")
		}
		if _, err := os.Stat(logfile); !os.IsNotExist(err) {
			t.Fatal("root executed command")
		}
		return
	}
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(logfile)
	if err != nil {
		t.Fatal(err)
	}
	want := "lpstat -p Office\nlpoptions -p Office -r PageSize\nlpoptions -p Office -r Duplex\n"
	if string(raw) != want {
		t.Fatalf("got %q want %q", string(raw), want)
	}
}
