package cups

import (
	"testing"
)

func TestClassifyError(t *testing.T) {
	tests := []struct {
		name         string
		input        string
		expectedCode string
		expectedSev  string
	}{
		{
			name:         "filter failed",
			input:        "Stopped - Filter failed",
			expectedCode: "filter_failed",
			expectedSev:  "error",
		},
		{
			name:         "cgpdftoraster failed",
			input:        "/usr/libexec/cups/filter/cgpdftoraster failed with exit code 1",
			expectedCode: "filter_failed",
			expectedSev:  "error",
		},
		{
			name:         "host is down",
			input:        "Unable to locate printer: Host is down",
			expectedCode: "printer_unreachable",
			expectedSev:  "error",
		},
		{
			name:         "printer offline",
			input:        "printer is offline",
			expectedCode: "printer_offline",
			expectedSev:  "warning",
		},
		{
			name:         "paper out",
			input:        "Media tray empty",
			expectedCode: "out_of_paper",
			expectedSev:  "warning",
		},
		{
			name:         "ppd missing",
			input:        "Unable to open \"/Library/Printers/PPDs/Kyocera\" - No such file or directory",
			expectedCode: "ppd_error",
			expectedSev:  "error",
		},
		{
			name:         "broken pipe",
			input:        "Write failure: Broken pipe",
			expectedCode: "connection_dropped",
			expectedSev:  "error",
		},
		{
			name:         "not responding, as CUPS writes it",
			input:        "[Job 82] The printer is not responding.",
			expectedCode: "printer_unreachable",
			expectedSev:  "error",
		},
		{
			name:         "unresponsive job",
			input:        "[Job 82] Stopping unresponsive job.",
			expectedCode: "printer_unreachable",
			expectedSev:  "error",
		},
		{
			name:         "filter errors, as CUPS writes it",
			input:        "[Job 12] Job stopped due to filter errors; please consult the error_log file for details.",
			expectedCode: "filter_failed",
			expectedSev:  "error",
		},
		{
			name:         "backend errors stop a job",
			input:        "[Job 12] Job stopped due to backend errors; please consult the error_log file for details.",
			expectedCode: "backend_failed",
			expectedSev:  "error",
		},
		{
			name:         "backend errors stop a queue",
			input:        "[Job 3] Printer stopped due to backend errors; please consult the error_log file for details.",
			expectedCode: "backend_failed",
			expectedSev:  "error",
		},
		{
			name:         "driverless setup fails",
			input:        "MacPrintqueue_L_PREMITHU: PPD creation failed: Printer does not support required IPP attributes or document formats.",
			expectedCode: "driverless_unsupported",
			expectedSev:  "error",
		},
		{
			name:         "a file CUPS can't open",
			input:        "Unable to open /etc/cups/cupsd.conf - Permission denied",
			expectedCode: "file_permission",
			expectedSev:  "error",
		},
		{
			name:         "debug hint",
			input:        `[Job 5] Hint: Try setting the LogLevel to "debug" to find out more.`,
			expectedCode: "debug_needed",
			expectedSev:  "warning",
		},
		{
			name:         "sandbox denial",
			input:        "Sandbox: cupsd(123) deny(1) file-read-data",
			expectedCode: "sandbox_denial",
			expectedSev:  "error",
		},
		{
			name:         "rosetta bad cpu",
			input:        "PID 1234 (/Library/Printers/Kyocera/filter) crashed: Bad CPU type in executable",
			expectedCode: "rosetta_bad_cpu",
			expectedSev:  "error",
		},
		{
			name:         "dns lookup failed",
			input:        "Unable to locate printer: getaddrinfo failed - Name or service not known",
			expectedCode: "dns_lookup_failure",
			expectedSev:  "error",
		},
		{
			name:         "ssl tls failure",
			input:        "Unable to establish TLS connection: certificate verify failed",
			expectedCode: "ssl_tls_error",
			expectedSev:  "error",
		},
		{
			name:         "auth required",
			input:        "HTTP 401 Unauthorized: client-error-not-authorized",
			expectedCode: "auth_required",
			expectedSev:  "error",
		},
		{
			name:         "unsupported format",
			input:        "client-error-attributes-or-values-not-supported: document-format-not-supported",
			expectedCode: "unsupported_format",
			expectedSev:  "error",
		},
		{
			name:         "quota or disk full",
			input:        "No space left on device: spool directory disk full",
			expectedCode: "quota_disk_full",
			expectedSev:  "error",
		},
		{
			name:         "paper jam",
			input:        "The printer reported: Paper jam in Tray 2",
			expectedCode: "media_jam",
			expectedSev:  "warning",
		},
		{
			name:         "toner low",
			input:        "printer-state-reasons=marker-supply-low: Black toner low",
			expectedCode: "toner_supply_low",
			expectedSev:  "warning",
		},
		{
			name:         "door open",
			input:        "printer-state-reasons=cover-open: Top cover open",
			expectedCode: "door_open",
			expectedSev:  "warning",
		},
		{
			name:         "cupsd.conf syntax error",
			input:        "Unknown Policy Limit directive <Limit on line 73 of /private/etc/cups/cupsd.conf.",
			expectedCode: "cupsd_conf_syntax_error",
			expectedSev:  "error",
		},
		{
			name:         "unrelated text",
			input:        "Printer is ready and accepting jobs",
			expectedCode: "",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			diag := ClassifyError(tc.input)
			if tc.expectedCode == "" {
				if diag != nil {
					t.Fatalf("expected nil diagnostic, got %+v", diag)
				}
				return
			}
			if diag == nil {
				t.Fatalf("expected diagnostic with code %q, got nil", tc.expectedCode)
			}
			if diag.Code != tc.expectedCode {
				t.Errorf("expected code %q, got %q", tc.expectedCode, diag.Code)
			}
			if diag.Severity != tc.expectedSev {
				t.Errorf("expected severity %q, got %q", tc.expectedSev, diag.Severity)
			}
			if len(diag.Remedies) == 0 {
				t.Errorf("expected remedies, got empty list")
			}
		})
	}
}

func TestParseErrorLog(t *testing.T) {
	sampleLog := `
I [10/Sep/2026:20:00:00 +1000] Listening to 127.0.0.1:631
E [10/Sep/2026:23:39:44 +1000] [cups-driverd] Unable to open \"/Library/Printers/PPDs/Kyocera\" - No such file or directory
W [10/Sep/2026:23:40:00 +1000] [Job 105] Printer is offline.
E [10/Sep/2026:23:45:10 +1000] [Job 105] Stopped - Filter failed
E [10/Sep/2026:23:50:00 +1000] Returning IPP server-error for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/Marketing)
`

	entries := ParseErrorLog(sampleLog, 100, "all")
	if len(entries) != 5 {
		t.Fatalf("expected 5 log entries, got %d", len(entries))
	}

	// Entry 1: info
	if entries[0].Level != "info" {
		t.Errorf("expected entry 0 level 'info', got %q", entries[0].Level)
	}

	// Entry 2: error with PPD error diagnostic
	if entries[1].Level != "error" {
		t.Errorf("expected entry 1 level 'error', got %q", entries[1].Level)
	}
	if entries[1].Diagnostic == nil || entries[1].Diagnostic.Code != "ppd_error" {
		t.Errorf("expected ppd_error diagnostic for entry 1, got %+v", entries[1].Diagnostic)
	}

	// Entry 3: warning with Job 105
	if entries[2].JobID != "105" {
		t.Errorf("expected job_id '105', got %q", entries[2].JobID)
	}
	if entries[2].Diagnostic == nil || entries[2].Diagnostic.Code != "printer_offline" {
		t.Errorf("expected printer_offline diagnostic for entry 2, got %+v", entries[2].Diagnostic)
	}

	// Entry 4: error with filter_failed
	if entries[3].Diagnostic == nil || entries[3].Diagnostic.Code != "filter_failed" {
		t.Errorf("expected filter_failed diagnostic for entry 3, got %+v", entries[3].Diagnostic)
	}

	// Entry 5: printer extraction
	if entries[4].Printer != "Marketing" {
		t.Errorf("expected printer 'Marketing', got %q", entries[4].Printer)
	}

	// Test level filtering
	errorOnly := ParseErrorLog(sampleLog, 100, "error")
	if len(errorOnly) != 3 {
		t.Errorf("expected 3 error entries, got %d", len(errorOnly))
	}

	warnOnly := ParseErrorLog(sampleLog, 100, "warn")
	if len(warnOnly) != 1 {
		t.Errorf("expected 1 warn entry, got %d", len(warnOnly))
	} else if warnOnly[0].Level != "warn" {
		t.Errorf("expected warn level, got %s", warnOnly[0].Level)
	}

	infoOnly := ParseErrorLog(sampleLog, 100, "info")
	if len(infoOnly) != 1 {
		t.Errorf("expected 1 info entry, got %d", len(infoOnly))
	} else if infoOnly[0].Level != "info" {
		t.Errorf("expected info level, got %s", infoOnly[0].Level)
	}

	problems := ParseErrorLog(sampleLog, 100, "problems")
	if len(problems) != 4 { // 3 errors + 1 warning
		t.Errorf("expected 4 problem entries (errors + warnings), got %d", len(problems))
	}
}

// TestClassifyCommonCUPSMessages lists the error_log messages an admin of a
// Mac print setup commonly meets, worded as CUPS 2.3 writes them (scheduler,
// backends and filters), with the cause each should get. A message with no
// cause is listed with "" so a gap is a decision, not an accident.
func TestClassifyCommonCUPSMessages(t *testing.T) {
	cases := []struct{ msg, code string }{
		// Reaching the printer.
		{`[Job 82] The printer is not responding.`, "printer_unreachable"},
		{`[Job 82] Stopping unresponsive job.`, "printer_unreachable"},
		{`[Job 7] The printer is unreachable at this time.`, "printer_unreachable"},
		{`[Job 7] The printer did not respond.`, "printer_unreachable"},
		{`[Job 7] The printer may not exist or is unavailable at this time.`, "printer_unreachable"},
		{`[Job 7] Unable to get printer status.`, "printer_unreachable"},
		{`[Job 84] Unable to locate printer "office.local".`, "printer_unreachable"},
		{`[Job 7] Office: Unable to connect to 10.0.0.9:631: Connection refused`, "connection_dropped"},
		{`[Job 7] Unable to send data to printer.`, "connection_dropped"},
		{`[Job 7] Unable to write print data: Broken pipe`, "connection_dropped"},
		{`[Job 7] certificate verify failed`, "ssl_tls_error"},
		{`[Job 7] The printer configuration is incorrect or the printer no longer exists.`, "device_uri_wrong"},
		{`Office: Bad device URI "ipp://".`, "device_uri_wrong"},
		{`[Job 7] There was an unrecoverable USB error.`, ""},
		// The printer turning the job down.
		{`[Job 7] Print job was not accepted.`, "printer_rejected"},
		{`[Job 7] Printer cannot print supplied content.`, "printer_rejected"},
		{`[Job 7] Printer cannot print with supplied options.`, "printer_rejected"},
		{`[Job 7] Print job too large.`, "printer_rejected"},
		{`[Job 7] Remote host did not accept data file (1).`, "printer_rejected"},
		// How CUPS ends or holds a job.
		{`[Job 12] Job stopped due to filter errors; please consult the error_log file for details.`, "filter_failed"},
		{`[Job 12] Job stopped due to backend errors; please consult the error_log file for details.`, "backend_failed"},
		{`[Job 3] Printer stopped due to backend errors; please consult the error_log file for details.`, "backend_failed"},
		{`[Job 3] Job aborted due to backend errors; please consult the error_log file for details.`, "backend_failed"},
		{`[Job 3] Job held indefinitely due to backend errors; please consult the error_log file for details.`, "backend_failed"},
		{`[Job 3] Job aborted after 5 unsuccessful attempts.`, "retries_exhausted"},
		{`[Job 3] Job held indefinitely - account information is required.`, "accounting_hold"},
		{`[Job 3] Job held indefinitely - account has been closed.`, "accounting_hold"},
		{`[Job 3] Job held indefinitely - account limit has been reached.`, "accounting_hold"},
		{`[Job 3] Job held indefinitely - account authorization failed.`, "accounting_hold"},
		{`[Job 3] Print job canceled at printer.`, "stopped_on_purpose"},
		{`[Job 3] Job stopped due to printer being paused.`, "stopped_on_purpose"},
		{`[Job 5] Hint: Try setting the LogLevel to "debug" to find out more.`, "debug_needed"},
		// Drivers and documents.
		{`[Job 9] Unable to start filter "rastertokpsl" - Bad CPU type in executable.`, "rosetta_bad_cpu"},
		{`[Job 9] Unable to start filter "rastertofoo" - No such file or directory.`, "driver_missing"},
		{`[Job 9] Unable to execute backend "usb": No such file or directory`, "driver_missing"},
		{`[Job 9] Unsupported raster data.`, "filter_failed"},
		{`[Job 9] Unable to convert file 0 to printable format.`, "unsupported_format"},
		{`[Job 9] Aborting job because it cannot be printed.`, "unsupported_format"},
		{`[Job 9] Unknown MIME type application/x-foo for file 1.`, "unsupported_format"},
		{`[Job 9] No pages were found.`, "unsupported_format"},
		{`Unable to open PPD file "/etc/cups/ppd/Office.ppd": No such file or directory`, "ppd_error"},
		{`Office: PPD creation failed: Printer does not support required IPP attributes or document formats.`, "driverless_unsupported"},
		{`The PPD file for printer Office contains no media options and is therefore invalid.`, ""},
		// Requests from programs and people.
		{`[Client 9] Returning IPP client-error-not-possible for CUPS-Add-Modify-Printer (ipp://localhost/printers/Office) from localhost.`, "request_not_possible"},
		{`[Client 9] Returning IPP client-error-not-authorized for Create-Job (ipp://localhost/printers/Office) from 10.0.0.5.`, "auth_required"},
		{`[Client 9] Returning HTTP Forbidden for POST (/admin/) from 10.0.0.5`, "auth_required"},
		{`[Client 9] Request from "10.0.0.5" using invalid Host: field "mac.example.com:631".`, "invalid_host"},
		{`Authentication failed for user "alex".`, "auth_required"},
		{`Unknown username "alex".`, "auth_required"},
		{`pam_authenticate() returned 7 (Authentication failure)`, "auth_required"},
		// CUPS's own files.
		{`Unknown directive Foo on line 12 of /etc/cups/cupsd.conf.`, "cupsd_conf_syntax_error"},
		{`Unable to open /etc/cups/cupsd.conf - Permission denied`, "file_permission"},
		{`Unable to open spool directory "/var/spool/cups": Permission denied`, "file_permission"},
	}
	covered := 0
	for _, c := range cases {
		got := ""
		if d := ClassifyError(c.msg); d != nil {
			got = d.Code
			covered++
		}
		if got != c.code {
			t.Errorf("%s\n  got %q, want %q", c.msg, got, c.code)
		}
	}
	t.Logf("%d of %d common messages have a cause", covered, len(cases))
}
