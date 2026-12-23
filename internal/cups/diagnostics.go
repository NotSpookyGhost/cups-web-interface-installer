package cups

import (
	"fmt"
	"hash/fnv"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"
)

// DiagnosticRule defines a pattern to match against error text and provide troubleshooting guidance.
type DiagnosticRule struct {
	Code        string
	Pattern     *regexp.Regexp
	Title       string
	Explanation string
	Remedies    []string
	Severity    string
}

var diagnosticRules = []DiagnosticRule{
	// --- CRITICAL ERRORS ---
	{
		Code:    "rosetta_bad_cpu",
		Pattern: regexp.MustCompile(`(?i)(bad\s+cpu\s+type\s+in\s+executable|crashed\s+on\s+apple\s+silicon|rosetta\s+error|bad\s+mach-o\s+slice|incompatible\s+architecture)`),
		Title:   "Apple Silicon Architecture Incompatibility",
		Explanation: "A printer driver filter or backend binary was compiled exclusively for Intel (x86_64) processors and cannot execute because Rosetta 2 translation is missing or failed.",
		Remedies: []string{
			"Install Rosetta 2 on this Mac by opening Terminal and running: softwareupdate --install-rosetta",
			"Switch the printer queue driver to 'Generic PostScript Printer' or 'Driverless IPP Everywhere'.",
			"Check the manufacturer's website for an Apple Silicon (ARM64 native) driver update.",
		},
		Severity: "error",
	},
	{
		Code:    "filter_failed",
		Pattern: regexp.MustCompile(`(?i)(filter\s+failed|stopped\s+due\s+to\s+filter\s+errors|unsupported\s+raster\s+data|cgpdftoraster\s+failed|foomatic-rip\s+failed|rasterto\w+\s+failed|pstops\s+failed)`),
		Title:   "Document Conversion Crash",
		Explanation: "The printer driver failed while converting the document into the printer's native page-description language.",
		Remedies: []string{
			"Verify that the print document is not password-protected, encrypted, or corrupted.",
			"Check if the printer driver is Intel-only (x86_64) and crashing on Apple Silicon without Rosetta.",
			"Switch the driver to 'Generic PostScript Printer' or 'Driverless IPP Everywhere' in the PPD settings.",
			"Inspect /var/log/cups/error_log for sandbox denial or missing filter dependencies.",
		},
		Severity: "error",
	},
	{
		Code:    "dns_lookup_failure",
		Pattern: regexp.MustCompile(`(?i)(getaddrinfo\s+failed|name\s+or\s+service\s+not\s+known|nodename\s+nor\s+servname\s+provided|failure\s+in\s+name\s+resolution)`),
		Title:   "DNS / Hostname Resolution Failure",
		Explanation: "macOS was unable to resolve the printer's network hostname or Bonjour mDNS address (.local) to an IP address.",
		Remedies: []string{
			"Verify that Bonjour / mDNS is functioning on your local network subnet.",
			"Replace the printer's .local hostname with a static IPv4 address in the printer's Device URI.",
			"Ensure your Mac's DNS server configuration is reachable and functioning.",
		},
		Severity: "error",
	},
	{
		Code:    "printer_unreachable",
		Pattern: regexp.MustCompile(`(?i)(unable\s+to\s+locate\s+printer|host\s+is\s+down|no\s+route\s+to\s+host|network\s+host\s+.*is\s+busy|printer\s+(?:is\s+)?not\s+responding|unresponsive\s+job|printer\s+is\s+unreachable|printer\s+did\s+not\s+respond|printer\s+may\s+not\s+exist|unable\s+to\s+get\s+printer\s+status|connection\s+timed\s+out)`),
		Title:   "Printer Unreachable on Network",
		Explanation: "The network address or hostname configured for this printer cannot be reached over the local network.",
		Remedies: []string{
			"Check if the physical printer is powered on and connected to the Wi-Fi or Ethernet network.",
			"Verify that the printer's IP address has not changed due to a DHCP lease renewal.",
			"Check local firewall rules to ensure port 9100 (AppSocket/JetDirect) or 631 (IPP) is open.",
			"Ping the printer's IP address from Terminal to verify network routing.",
		},
		Severity: "error",
	},
	{
		Code:        "retries_exhausted",
		Pattern:     regexp.MustCompile(`(?i)aborted\s+after\s+\d+\s+unsuccessful\s+attempts`),
		Title:       "Gave Up After Retrying",
		Explanation: "CUPS kept trying to send the job, as the queue's error policy says, and gave up after the set number of attempts. The reason each attempt failed is in the lines before this one.",
		Remedies: []string{
			"Look at the lines just before this one for why each attempt failed, usually an unreachable printer.",
			"Fix the cause, then print the document again: an aborted job isn't retried.",
			"To retry for longer, raise JobRetryLimit or JobRetryInterval in cupsd.conf.",
		},
		Severity: "error",
	},
	{
		Code:        "device_uri_wrong",
		Pattern:     regexp.MustCompile(`(?i)(printer\s+configuration\s+is\s+incorrect\s+or\s+the\s+printer\s+no\s+longer\s+exists|bad\s+device\s+uri)`),
		Title:       "The Queue's Printer Address Is Wrong",
		Explanation: "The printer answered, but not at the address the queue uses, or the address isn't valid. This often happens after the printer was replaced, reset, or moved to a print server.",
		Remedies: []string{
			"Compare the queue's Device URI with the address the printer reports on its own web page or settings page.",
			"For IPP printers, check the path after the address, such as /ipp/print, which differs between makes.",
			"Add the printer again from its current address if it was replaced or reset.",
		},
		Severity: "error",
	},
	{
		Code:        "printer_rejected",
		Pattern:     regexp.MustCompile(`(?i)(print\s+job\s+was\s+not\s+accepted|printer\s+cannot\s+print\s+(?:supplied\s+content|with\s+supplied\s+options)|print\s+job\s+too\s+large|remote\s+host\s+did\s+not\s+accept)`),
		Title:       "Printer Refused the Job",
		Explanation: "The printer received the job but turned it down: it didn't accept the document's format or the chosen options, the job was too large, or the printer requires something the job didn't include, such as an account code.",
		Remedies: []string{
			"Check the printer's front panel or web page, which usually says why it refused the job.",
			"Print again without extras such as stapling, a tray or duplex, and check the queue's Installed Options match the printer's hardware.",
			"If the printer needs a user or account code, set it in the queue's options or the print dialog.",
			"Try another driver for the queue, such as the vendor's driver instead of driverless.",
		},
		Severity: "error",
	},
	{
		Code:        "stopped_on_purpose",
		Pattern:     regexp.MustCompile(`(?i)(print\s+job\s+canceled\s+at\s+printer|job\s+stopped\s+due\s+to\s+printer\s+being\s+(?:paused|deleted))`),
		Title:       "Stopped on Purpose",
		Explanation: "The job was stopped by a person, not a fault: it was cancelled at the printer, or its queue was paused or deleted.",
		Remedies: []string{
			"If the queue is paused, resume it on the Printers tab.",
			"If nobody meant to cancel it, ask the people near the printer, then print it again.",
		},
		Severity: "warning",
	},
	{
		Code:        "backend_failed",
		Pattern:     regexp.MustCompile(`(?i)(?:stopped|aborted|held\s+indefinitely)\s+due\s+to\s+backend\s+errors`),
		Title:       "Sending to the Printer Failed",
		Explanation: "The CUPS backend, which delivers the job to the printer, gave up. Depending on the queue's error policy, CUPS then stops the job or the whole queue, and nothing prints until the queue is resumed.",
		Remedies: []string{
			"Look at the lines just before this one for why the backend failed: an unreachable printer, a refused connection or an authentication error.",
			"Check that the printer is on, reachable, and that its address in the queue's Device URI is still right.",
			"Once fixed, resume the queue on the Printers tab.",
			"To have CUPS keep retrying instead of stopping the queue, set the queue's error policy to retry-job.",
		},
		Severity: "error",
	},
	{
		Code:        "driverless_unsupported",
		Pattern:     regexp.MustCompile(`(?i)(ppd\s+creation\s+failed|does\s+not\s+support\s+required\s+ipp\s+attributes)`),
		Title:       "Printer Can't Be Set Up Without a Driver",
		Explanation: "CUPS tried to set the printer up driverless (AirPrint or IPP Everywhere), but the printer didn't report what CUPS needs, so the queue couldn't be created.",
		Remedies: []string{
			"Install the printer vendor's macOS driver and add the printer again, choosing that driver.",
			"Check that AirPrint or IPP is turned on in the printer's web page, and update its firmware.",
			"If the printer is reached through a print server or a forwarding queue, add it directly by its IP address instead.",
		},
		Severity: "error",
	},
	{
		Code:    "connection_dropped",
		Pattern: regexp.MustCompile(`(?i)(broken\s+pipe|connection\s+refused|connection\s+reset\s+by\s+peer|socket\s+error|unable\s+to\s+(?:write|send)\s+(?:print\s+)?data(?:\s+to\s+printer)?)`),
		Title:   "Connection Dropped by Device",
		Explanation: "The printer abruptly closed, refused, or reset the network socket connection during print data transmission.",
		Remedies: []string{
			"Power-cycle the printer to clear hung network spooler sessions or memory buffer overflows.",
			"Ensure port 9100 (AppSocket) or port 631 (IPP) is not blocked by a firewall or network switch.",
			"If printing high-resolution graphics, lower the resolution in PPD options (e.g. 600 DPI) to prevent printer memory exhaustion.",
		},
		Severity: "error",
	},
	{
		Code:    "ssl_tls_error",
		Pattern: regexp.MustCompile(`(?i)(ssl\s+negotiation\s+failed|certificate\s+verify\s+failed|self-signed\s+certificate|unable\s+to\s+establish\s+tls|peer\s+certificate\s+cannot\s+be\s+authenticated|tls\s+handshake\s+failed|tlsv1\s+alert)`),
		Title:   "TLS / SSL Certificate Negotiation Failure",
		Explanation: "CUPS failed to establish an encrypted connection to the IPPS printer due to an expired, untrusted, or self-signed SSL/TLS certificate.",
		Remedies: []string{
			"Import the printer's CA certificate into the macOS System Keychain and mark it as trusted.",
			"Switch the device URI scheme from 'ipps://' to 'ipp://' if encryption is not required on your trusted LAN.",
			"Verify the date and time on the physical printer to ensure its onboard certificate has not expired.",
		},
		Severity: "error",
	},
	{
		Code:        "accounting_hold",
		Pattern:     regexp.MustCompile(`(?i)held\s+indefinitely\s+-\s+account\s+(?:information\s+is\s+required|has\s+been\s+closed|limit\s+has\s+been\s+reached|authorization\s+failed)`),
		Title:       "Held by Print Accounting",
		Explanation: "The job is held until its account is sorted out: the printer or a print-accounting system said the job needs an account, the account is closed or out of credit, or it couldn't be authorized.",
		Remedies: []string{
			"Check the user's account in your print-accounting system, such as PaperCut: its balance, restrictions and whether it's active.",
			"If the printer asks for an account or PIN, set it in the print dialog or the queue's options.",
			"Once sorted, release the job on the Print Jobs tab, or cancel it and print again.",
		},
		Severity: "error",
	},
	{
		Code:        "driver_missing",
		Pattern:     regexp.MustCompile(`(?i)unable\s+to\s+(?:execute\s+backend|start\s+filter|start\s+backend\s+process)`),
		Title:       "Driver or Backend Program Missing",
		Explanation: "CUPS couldn't run a program the queue needs, either the filter that converts the document or the backend that sends it. It's usually missing, removed by an uninstall, or not allowed to run since a macOS upgrade.",
		Remedies: []string{
			"Reinstall the printer vendor's latest macOS driver.",
			"After a macOS upgrade, check the vendor has a driver for that version, and see the driver audit on the Printers tab.",
			"Switch the queue to another driver, such as driverless IPP Everywhere, if the printer supports it.",
		},
		Severity: "error",
	},
	{
		Code:        "invalid_host",
		Pattern:     regexp.MustCompile(`(?i)using\s+invalid\s+host:\s+field`),
		Title:       "Request Used a Name CUPS Doesn't Answer To",
		Explanation: "A browser or computer reached CUPS using a host name or address CUPS doesn't recognise as its own, so CUPS refused it. This protects against a kind of web attack, and often happens when opening the CUPS page from another computer.",
		Remedies: []string{
			"If you expect that name, add it to /etc/cups/cupsd.conf as a ServerAlias line, then restart CUPS.",
			"On this Mac, use localhost in the address instead.",
			"If you don't recognise the name or the computer, someone may be probing the server.",
		},
		Severity: "warning",
	},
	{
		Code:        "request_not_possible",
		Pattern:     regexp.MustCompile(`(?i)returning\s+ipp\s+client-error-not-possible`),
		Title:       "Request Refused as Not Possible",
		Explanation: "A program asked CUPS for something it can't do. For a change to a queue, this is usually an address whose scheme has no backend installed, a file: address while file devices are off, or a name already used by a class. CUPS logs the exact reason only at the debug level.",
		Remedies: []string{
			"The line names the request and who sent it: from localhost means a program on this Mac.",
			"Bursts right after you change a queue often come from a management or print-accounting tool re-applying its settings. If printing works, they're harmless: use Hide lines like this.",
			"To see the exact reason, switch the log level to Debug, repeat the change, and look for the line just before.",
		},
		Severity: "warning",
	},
	{
		Code:    "auth_required",
		Pattern: regexp.MustCompile(`(?i)(authentication\s+required|401\s+unauthorized|403\s+forbidden|client-error-not-authorized|client-error-forbidden|returning\s+http\s+forbidden|authentication\s+failed\s+for\s+user|unknown\s+username|pam_authenticate\(\)|bad\s+credentials|password\s+incorrect)`),
		Title:   "Authentication or Accounting Code Required",
		Explanation: "The print server or multifunction printer rejected the job because valid user credentials, an accounting PIN, or department code were missing or rejected.",
		Remedies: []string{
			"Configure your user ID or billing department code in the printer's PPD options.",
			"Verify your print server username and password.",
			"Check if the print queue requires Kerberos or Active Directory credentials.",
			"If the request came from another computer, check that the queue is shared and that the CUPS policy lets that user print.",
		},
		Severity: "error",
	},
	{
		Code:        "file_permission",
		Pattern:     regexp.MustCompile(`(?i)unable\s+to\s+(?:open|create|write|read|copy|rename)\b.*permission\s+denied`),
		Title:       "File Permission Problem",
		Explanation: "CUPS couldn't open or write one of its files because of the file's owner or permissions, often after the file was edited or copied by hand.",
		Remedies: []string{
			"Check the owner and permissions of the file or folder named in the message: CUPS's own files and folders belong to root, group _lp.",
			"Compare them with the same file on a Mac that works, and set the owner and group back to match.",
			"If you edited cupsd.conf by hand, prefer changing settings in CUPS settings, which keeps the file's permissions.",
		},
		Severity: "error",
	},
	{
		Code:    "sandbox_denial",
		Pattern: regexp.MustCompile(`(?i)(sandbox:\s+.*deny|operation\s+not\s+permitted|permission\s+denied)`),
		Title:   "macOS Sandbox Security Denial",
		Explanation: "macOS App Sandbox or filesystem permissions prevented the CUPS backend or filter binary from executing.",
		Remedies: []string{
			"Verify that the driver filter binaries are code-signed and notarized for macOS.",
			"Check permissions on /Library/Printers to ensure read and execute rights for group _lp.",
			"Review macOS Console (Console.app) for Sandbox deny reports.",
		},
		Severity: "error",
	},
	{
		Code:    "ppd_error",
		Pattern: regexp.MustCompile(`(?i)(unable\s+to\s+open.*ppd|empty\s+ppd\s+file|unable\s+to\s+copy\s+ppd|no\s+such\s+file\s+or\s+directory.*ppd|ppd\s+file\s+.*not\s+found|failed\s+to\s+copy\s+ppd)`),
		Title:   "PPD Driver File Error",
		Explanation: "CUPS was unable to locate, open, or copy the specified PPD driver file.",
		Remedies: []string{
			"Verify that the vendor driver package is fully installed in /Library/Printers or /usr/share/cups/model.",
			"Re-install the manufacturer driver package or upload a custom validated PPD.",
			"Assign the 'Generic PostScript Printer' or 'Driverless IPP Everywhere' driver to restore queue functionality.",
		},
		Severity: "error",
	},
	{
		Code:    "unsupported_format",
		Pattern: regexp.MustCompile(`(?i)(client-error-attributes-or-values-not-supported|unsupported\s+format|document-format-not-supported|mime\s+type\s+not\s+supported|unknown\s+mime\s+type|unable\s+to\s+convert\s+file|job\s+because\s+it\s+(?:cannot\s+be\s+printed|needs\s+too\s+many\s+filters)|no\s+pages\s+were\s+found)`),
		Title:   "Unsupported Document Format",
		Explanation: "The printer or driver filter does not support the MIME type or page attributes of the submitted document.",
		Remedies: []string{
			"Ensure standard CUPS conversion filters (cgpdftops, cgpdftoraster) are installed and intact.",
			"Check if the printer PPD requires PostScript Level 2 or Level 3 emulation.",
			"Try printing the document as an image or flattened PDF.",
		},
		Severity: "error",
	},
	{
		Code:    "quota_disk_full",
		Pattern: regexp.MustCompile(`(?i)(quota\s+exceeded|file\s+too\s+large|job-quota-reached|disk\s+full|no\s+space\s+left\s+on\s+device)`),
		Title:   "Disk Full or Spool Quota Exceeded",
		Explanation: "The Mac's storage drive is full, or the CUPS spool directory (/var/spool/cups) has reached its maximum quota.",
		Remedies: []string{
			"Free up storage space on the Mac startup volume.",
			"Cancel old stalled print jobs in CUPS webui to purge temporary spool files.",
			"Check /var/spool/cups permissions and available inodes.",
		},
		Severity: "error",
	},
	{
		Code:    "invalid_queue",
		Pattern: regexp.MustCompile(`(?i)(destination\s+printer\s+does\s+not\s+exist|unknown\s+destination|invalid\s+printer\s+name)`),
		Title:   "Invalid Queue Destination",
		Explanation: "The target print queue was renamed, deleted, or unregistered from the CUPS spooler.",
		Remedies: []string{
			"Cancel or delete the remaining print job from the spool queue.",
			"Re-assign the document to an active, registered printer queue.",
		},
		Severity: "error",
	},
	{
		Code:    "cupsd_conf_syntax_error",
		Pattern: regexp.MustCompile(`(?i)(unknown\s+(?:policy\s+limit|location\s+limit|directive)\s+.*on\s+line\s+\d+\s+of\s+.*cupsd\.conf|syntax\s+error\s+on\s+line\s+\d+\s+of\s+.*cupsd\.conf)`),
		Title:   "CUPS Configuration File Syntax Error",
		Explanation: "A directive or tag in /private/etc/cups/cupsd.conf is misspelled, unclosed, or nested illegally, preventing CUPS from parsing its security policy.",
		Remedies: []string{
			"Inspect the indicated line in /private/etc/cups/cupsd.conf for unclosed XML-style tags like </Limit> or </Policy>.",
			"Ensure directives like 'Order deny,allow' and '</Limit>' are placed on separate lines.",
			"Restore a clean configuration backup from /private/etc/cups/cupsd.conf.default if necessary.",
		},
		Severity: "error",
	},

	// --- HARDWARE & OPERATIONAL WARNINGS ---
	{
		Code:        "debug_needed",
		Pattern:     regexp.MustCompile(`(?i)try\s+setting\s+the\s+loglevel\s+to\s+"?debug`),
		Title:       "More Detail Needs Debug Logging",
		Explanation: "CUPS is saying that the reason for the problem above this line is only written to the log at the debug level.",
		Remedies: []string{
			"Switch the CUPS log level to Debug with Change, next to the log level at the top of this page.",
			"Print again to reproduce the problem, then Download the log.",
			"Switch the log level back afterwards: debug logging fills the log quickly, and CUPS keeps only about 2 MB of it.",
		},
		Severity: "warning",
	},
	{
		Code:    "media_jam",
		Pattern: regexp.MustCompile(`(?i)(paper\s+jam|media\s+jam|jam\s+in\s+tray|media-jam|paper-jam)`),
		Title:   "Paper Jam Detected",
		Explanation: "A physical sheet of paper is jammed in the feed rollers, fuser, or duplex unit.",
		Remedies: []string{
			"Open the indicated printer access doors (Tray 1/2, rear cover, or duplexer) and gently pull out the jammed sheet.",
			"Check for small torn paper fragments or foreign objects along the paper path.",
			"Close all printer covers firmly, then tap 'Resume Printer' in CUPS webui.",
		},
		Severity: "warning",
	},
	{
		Code:    "out_of_paper",
		Pattern: regexp.MustCompile(`(?i)(media\s+tray\s+empty|paper\s+out|out\s+of\s+paper|tray\s+\d+\s+empty|load\s+paper|out-of-paper|media-empty)`),
		Title:   "Out of Paper / Media Tray Empty",
		Explanation: "The requested paper cassette, bypass tray, or multipurpose feeder is out of paper.",
		Remedies: []string{
			"Load paper of the requested size (Letter, A4, etc.) into the designated printer cassette.",
			"Adjust the paper edge guides inside the cassette snugly against the stack.",
			"Tap 'Resume Printer' or acknowledge the paper prompt on the physical printer panel.",
		},
		Severity: "warning",
	},
	{
		Code:    "toner_supply_low",
		Pattern: regexp.MustCompile(`(?i)(marker-supply-low|marker-supply-empty|toner\s+low|toner\s+empty|ink\s+low|ink\s+empty|cartridge\s+missing|toner\s+exhausted|waste\s+toner\s+full)`),
		Title:   "Consumable Supply Low or Empty",
		Explanation: "Toner, ink, drum unit, or waste toner bottle is near exhaustion or completely empty.",
		Remedies: []string{
			"Check the physical printer display or supply gauges for which color (C, M, Y, K) is depleted.",
			"Have a replacement toner or ink cartridge ready to swap in.",
			"If printing continues, output quality may be degraded or faded.",
		},
		Severity: "warning",
	},
	{
		Code:    "door_open",
		Pattern: regexp.MustCompile(`(?i)(cover\s+open|door\s+open|interlock\s+open|top\s+cover\s+open|cover-open|door-open)`),
		Title:   "Printer Cover or Door Open",
		Explanation: "An access door, toner door, or paper cassette interlock on the printer is open or unlatched.",
		Remedies: []string{
			"Inspect the printer and firmly close all access covers and side doors.",
			"Ensure paper cassettes are pushed all the way in until they click.",
			"Once latched, the printer will re-initialize and resume printing automatically.",
		},
		Severity: "warning",
	},
	{
		Code:    "printer_offline",
		Pattern: regexp.MustCompile(`(?i)(printer\s+is\s+offline|printer\s+offline|device\s+is\s+offline|device\s+offline)`),
		Title:   "Printer Offline / Low-Power Sleep",
		Explanation: "The printer is currently in low-power sleep mode, turned off, or disconnected from the interface.",
		Remedies: []string{
			"Wake the printer by pressing the Power or Wake button on its physical control panel.",
			"Check USB or network cable connections if directly attached.",
			"Tap 'Resume Printer' in CUPS webui once the printer display shows ready.",
		},
		Severity: "warning",
	},
}

// ClassifyError inspects error text and returns structured diagnostic guidance if a known issue is matched.
func ClassifyError(text string) *DiagnosticInfo {
	if strings.TrimSpace(text) == "" {
		return nil
	}

	for _, rule := range diagnosticRules {
		if rule.Pattern.MatchString(text) {
			remedies := make([]string, len(rule.Remedies))
			copy(remedies, rule.Remedies)
			return &DiagnosticInfo{
				Code:        rule.Code,
				Title:       rule.Title,
				Explanation: rule.Explanation,
				Remedies:    remedies,
				Severity:    rule.Severity,
			}
		}
	}

	return nil
}

var (
	// CUPS prefixes each error_log line with a one-letter level:
	// X emerg, A alert, C crit, E error, W warn, N notice, I info, D debug, d debug2.
	logLineRegex   = regexp.MustCompile(`^([XACEWNIDd])\s+\[([^\]]+)\]\s+(.*)$`)
	printerInURL   = regexp.MustCompile(`/printers/(\S+)`)
	jobInMsg       = regexp.MustCompile(`\[Job\s+(\d+)\]`)
	cupsDateFormat = "02/Jan/2006:15:04:05 -0700"
	// The one job line that names the queue: [Job 82] Queued on "Office" by "ann".
	jobQueuedOn = regexp.MustCompile(`^\[Job\s+\d+\]\s+Queued on "([^"]+)"`)
)

// logLevelForCode maps a CUPS level letter to the levels this app shows.
func logLevelForCode(code string) string {
	switch code {
	case "X", "A", "C", "E":
		return "error"
	case "W":
		return "warn"
	case "D", "d":
		return "debug"
	default: // "N", "I"
		return "info"
	}
}

// ParseLogEntries parses every line of CUPS error_log content, oldest first,
// at every level, and annotates each entry with diagnostics.
//
// A line with no timestamp of its own (a continuation line, or one whose date
// can't be read) takes the timestamp of the line before it, so it falls in
// the same time window. Lines before the first timestamp keep a zero time.
func ParseLogEntries(content string) []LogEntry {
	var entries []LogEntry
	var lastTS time.Time
	// strings.Lines has no line-length limit, unlike bufio.Scanner, so one
	// very long line (a debug-level IPP dump) can't end the parse early and
	// silently drop everything after it.
	for raw := range strings.Lines(content) {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}

		matches := logLineRegex.FindStringSubmatch(line)
		if len(matches) != 4 {
			// Unformatted line: treat as generic info/error line
			diag := ClassifyError(line)
			entry := LogEntry{
				Timestamp:  lastTS,
				Level:      "info",
				Message:    line,
				Diagnostic: diag,
			}
			if diag != nil {
				entry.Level = diag.Severity
				if entry.Level == "warning" {
					entry.Level = "warn"
				}
			}
			entries = append(entries, entry)
			continue
		}

		rawDate := matches[2]
		msg := matches[3]

		ts, err := time.Parse(cupsDateFormat, rawDate)
		if err != nil {
			ts = lastTS
		} else {
			lastTS = ts
		}

		printer := printerFromMessage(msg)

		// Extract job ID if mentioned
		var jobID string
		if jMatch := jobInMsg.FindStringSubmatch(msg); len(jMatch) >= 2 {
			jobID = jMatch[1]
		}

		entries = append(entries, LogEntry{
			Timestamp:  ts,
			RawDate:    rawDate,
			Level:      logLevelForCode(matches[1]),
			Message:    msg,
			Printer:    printer,
			JobID:      jobID,
			Diagnostic: ClassifyError(msg),
		})
	}
	attributeJobPrinters(entries)
	for i := range entries {
		entries[i].repeatKey = logRepeatKey(entries[i])
		entries[i].patternKey = logPatternKey(entries[i])
	}
	return entries
}

var (
	// cupsd numbers each connection; the number changes on every request.
	clientInMsg = regexp.MustCompile(`\[Client \d+\]`)
	// A queue in a request's address, to the next space: queue names can
	// hold brackets, as in ".../printers/Office%20(Mobility))".
	printerPathInMsg = regexp.MustCompile(`/printers/\S+`)
)

// printerFromMessage returns the queue named by the first CUPS address in
// msg, such as "(ipp://localhost:631/printers/Office%20(Mobility))", or "".
// Queue names can hold brackets, spaces and other characters, which the
// address percent-encodes, so the name runs to the next space and is decoded;
// a closing bracket that only wraps the address is dropped.
func printerFromMessage(msg string) string {
	m := printerInURL.FindStringSubmatch(msg)
	if m == nil {
		return ""
	}
	name := m[1]
	if i := strings.IndexAny(name, "/?#"); i >= 0 {
		name = name[:i]
	}
	name = strings.TrimRight(name, `.,;:'"`)
	if strings.HasSuffix(name, ")") && strings.Count(name, ")") > strings.Count(name, "(") {
		name = strings.TrimSuffix(name, ")")
	}
	name = strings.TrimSuffix(name, ".ppd") // a queue's PPD, as in "GET /printers/Office.ppd"
	if decoded, err := url.PathUnescape(name); err == nil {
		name = decoded
	}
	if !IsValidPrinterName(name) {
		return ""
	}
	return name
}

// logRepeatKey is what repeats of an entry share: its level, job and message,
// without the parts that change on every repeat (the connection number and
// the queue in a request's address). So a printer that reports "not
// responding" every few seconds, or one request sent to every queue in turn,
// reads as one message.
func logRepeatKey(e LogEntry) string {
	msg := clientInMsg.ReplaceAllString(e.Message, "[Client]")
	msg = printerPathInMsg.ReplaceAllString(msg, "/printers/*")
	return e.Level + "\x00" + e.JobID + "\x00" + msg
}

// logPatternKeyOf is e's pattern key, worked out if it wasn't when parsed.
func logPatternKeyOf(e LogEntry) string {
	if e.patternKey != "" {
		return e.patternKey
	}
	return logPatternKey(e)
}

// logPatternKey is what all entries of one kind share, wherever they are in
// the log: the repeat key without the job, so "[Job 80] The printer is not
// responding." and the same line of job 81 are one kind.
func logPatternKey(e LogEntry) string {
	return e.Level + "\x00" + jobInMsg.ReplaceAllString(clientInMsg.ReplaceAllString(
		printerPathInMsg.ReplaceAllString(e.Message, "/printers/*"), "[Client]"), "[Job]")
}

// maxRowPrinters is the most queue names a row lists; PrinterCount has the rest.
const maxRowPrinters = 20

// burstGap is the quiet time after which a repeat counts as coming back: it
// starts a new run, and with byKind a new burst.
const burstGap = 5 * time.Minute

// groupRepeats folds runs of entries with the same repeat key into rows.
// entries and rows are oldest first.
func groupRepeats(entries []LogEntry) []LogRow {
	return groupEntries(entries, false)
}

// groupEntries folds entries into rows: runs of repeats, or with byKind every
// entry of one kind (logPatternKey) in one row, wherever it is. entries are
// oldest first, and so are the rows, by their newest entry.
func groupEntries(entries []LogEntry, byKind bool) []LogRow {
	var rows []LogRow
	var lastKey string
	rowOf := map[string]int{}         // byKind: the row of each kind
	seen := map[int]map[string]bool{} // the printers, jobs and clients of each row
	clients := map[int]int{}          // how many connections each row's entries name
	starts := map[string]int{}        // runs so far per key and first time, for IDs
	for i, e := range entries {
		var key string
		if byKind {
			if key = e.patternKey; key == "" { // not parsed from a file, as in mock mode
				key = logPatternKey(e)
			}
		} else if key = e.repeatKey; key == "" {
			key = logRepeatKey(e)
		}
		ri, ok := rowOf[key]
		if !byKind {
			ri, ok = len(rows)-1, len(rows) > 0 && key == lastKey
		}
		// A repeat after a quiet spell came back: a new run, or a new burst.
		cameBack := ok && e.Timestamp.Sub(rows[ri].Entry.Timestamp) > burstGap
		if cameBack && !byKind {
			ok = false
		}
		if !ok {
			// The ID names the row by its message, and a run also by its
			// first line, so it stays the same while the row grows and new
			// rows are added after it.
			id := logRowID("p", key)
			if !byKind {
				start := key + "\x00" + e.RawDate
				id = logRowID("r", start, fmt.Sprint(starts[start]))
				starts[start]++
			}
			ri = len(rows)
			rows = append(rows, LogRow{ID: id, Kind: logRowID("p", logPatternKeyOf(e)), FirstRawDate: e.RawDate})
			rowOf[key] = ri
			seen[ri] = map[string]bool{}
		}
		r := &rows[ri]
		if byKind && (r.Count == 0 || cameBack) {
			r.Bursts++
		}
		lastKey = key
		r.Entry = e
		r.Count++
		r.members = append(r.members, i)
		if e.Printer != "" && !seen[ri]["p"+e.Printer] {
			seen[ri]["p"+e.Printer] = true
			r.PrinterCount++
			r.Printers = append(r.Printers, e.Printer)
		}
		if e.JobID != "" && !seen[ri]["j"+e.JobID] {
			seen[ri]["j"+e.JobID] = true
			r.JobCount++
		}
		if c := clientInMsg.FindString(e.Message); c != "" && !seen[ri]["c"+c] {
			seen[ri]["c"+c] = true
			clients[ri]++
		}
	}
	for i := range rows {
		rows[i].Pattern = rowPattern(rows[i], clients[i])
		if p := rows[i].Printers; len(p) > maxRowPrinters {
			rows[i].Printers = p[:maxRowPrinters:maxRowPrinters]
		}
	}
	if byKind {
		// By when each kind was last seen, as the list of runs is.
		sort.SliceStable(rows, func(a, b int) bool {
			ma, mb := rows[a].members, rows[b].members
			return ma[len(ma)-1] < mb[len(mb)-1]
		})
	}
	return rows
}

// rowPattern is a row's message with the parts that differ between its
// entries shown as placeholders, as in "[Client ‹n›] … /printers/‹printer›",
// so a row of many requests doesn't read as being about its newest one. ""
// when the entries don't differ in them.
func rowPattern(r LogRow, clients int) string {
	msg, varies := r.Entry.Message, false
	if clients > 1 {
		msg, varies = clientInMsg.ReplaceAllString(msg, "[Client ‹n›]"), true
	}
	if r.PrinterCount > 1 {
		msg, varies = printerPathInMsg.ReplaceAllStringFunc(msg, printerPathPlaceholder), true
	}
	if r.JobCount > 1 {
		msg, varies = jobInMsg.ReplaceAllString(msg, "[Job ‹n›]"), true
	}
	if !varies {
		return ""
	}
	return msg
}

// printerPathPlaceholder turns "/printers/Office)." into
// "/printers/‹printer›).": the punctuation after the name, and a bracket that
// only wraps the address, stay.
func printerPathPlaceholder(m string) string {
	name := strings.TrimPrefix(m, "/printers/")
	end := len(name)
	for end > 0 {
		c := name[end-1]
		if strings.IndexByte(`.,;:'"`, c) >= 0 ||
			(c == ')' && strings.Count(name[:end], ")") > strings.Count(name[:end], "(")) {
			end--
			continue
		}
		break
	}
	return "/printers/‹printer›" + name[end:]
}

// logKindID names an entry's kind (logPatternKey): the ID of its Summary
// row, and what LogQuery.Hide lists.
func logKindID(e LogEntry) string {
	key := e.patternKey
	if key == "" {
		key = logPatternKey(e)
	}
	return logRowID("p", key)
}

// volumeSteps are the bar widths the volume chart picks from: the first
// that keeps it to maxVolumeBars bars.
var volumeSteps = []time.Duration{
	time.Minute, 2 * time.Minute, 5 * time.Minute, 10 * time.Minute, 15 * time.Minute, 30 * time.Minute,
	time.Hour, 2 * time.Hour, 3 * time.Hour, 6 * time.Hour, 12 * time.Hour, 24 * time.Hour,
}

const maxVolumeBars = 60

// buildVolume counts entries (oldest first) per bar from start to end, by
// level. Bars start on whole steps of local time, so a day's bar starts at
// midnight. nil when end isn't after start, as for a zoom that ends before
// the period begins: there is nothing to chart.
func buildVolume(entries []LogEntry, start, end time.Time) *LogVolume {
	if !end.After(start) {
		return nil
	}
	step := volumeSteps[len(volumeSteps)-1]
	for _, s := range volumeSteps {
		if end.Sub(start) <= s*maxVolumeBars {
			step = s
			break
		}
	}
	_, offset := start.Zone()
	off := time.Duration(offset) * time.Second
	first := start.Add(off).Truncate(step).Add(-off)
	n := int(end.Sub(first)/step) + 1
	if n > maxVolumeBars+1 {
		n = maxVolumeBars + 1
	}
	v := &LogVolume{Start: first, StepSeconds: int(step / time.Second),
		Errors: make([]int, n), Warnings: make([]int, n), Other: make([]int, n)}
	for _, e := range entries {
		i := int(e.Timestamp.Sub(first) / step)
		if i < 0 || i >= n {
			continue
		}
		switch e.Level {
		case "error":
			v.Errors[i]++
		case "warn", "warning":
			v.Warnings[i]++
		default:
			v.Other[i]++
		}
	}
	return v
}

// logRowID hashes parts into a row ID: kind, then 16 hex digits.
func logRowID(kind string, parts ...string) string {
	h := fnv.New64a()
	for _, p := range parts {
		h.Write([]byte(p))
		h.Write([]byte{0})
	}
	return fmt.Sprintf("%s%016x", kind, h.Sum64())
}

const (
	// maxDetailLines is the most of a row's own lines its details list, the
	// oldest half and the newest half if there are more. A row can't outgrow
	// the log, which CUPS keeps to about 2 MB, so this is only a guard.
	maxDetailLines = 10000
	// detailContextRows is how many rows, repeats folded, of the log before a
	// row's first line its details show, looking back at most
	// maxContextScan lines.
	detailContextRows = 10
	maxContextScan    = 500
	// maxDetailValues is the most printers or jobs a row's details count.
	maxDetailValues = 20
)

// rowDetail describes what row r of matched holds. matchedAt[i] is where
// matched[i] is in all, the whole log, oldest first, from which the lines
// just before the row's first line are taken, at every level and for every
// printer, since what set a problem off is often something else.
func rowDetail(r LogRow, matched []LogEntry, matchedAt []int, all []LogEntry) *LogRowDetail {
	d := &LogRowDetail{ID: r.ID, Count: r.Count, Lines: []LogEntry{}, Before: []LogRow{}}
	members := r.members
	if len(members) > maxDetailLines {
		half := maxDetailLines / 2
		d.Omitted = len(members) - maxDetailLines
		members = append(members[:half:half], members[len(members)-half:]...)
	}
	for _, i := range members {
		d.Lines = append(d.Lines, plainEntry(matched[i]))
	}
	printers, jobs := map[string]int{}, map[string]int{}
	for _, i := range r.members {
		if p := matched[i].Printer; p != "" {
			printers[p]++
		}
		if j := matched[i].JobID; j != "" {
			jobs[j]++
		}
	}
	d.Printers, d.PrinterCount = topValues(printers)
	d.Jobs, d.JobCount = topValues(jobs)
	if len(r.members) > 0 {
		// Walk back until the lines make detailContextRows rows.
		first := matchedAt[r.members[0]]
		start, rows, lastKey := first, 0, ""
		for start > 0 && first-start < maxContextScan {
			k := all[start-1].repeatKey
			if k == "" {
				k = logRepeatKey(all[start-1])
			}
			if k != lastKey {
				if rows == detailContextRows {
					break
				}
				rows++
				lastKey = k
			}
			start--
		}
		before := make([]LogEntry, 0, first-start)
		for _, e := range all[start:first] {
			before = append(before, plainEntry(e))
		}
		if b := groupRepeats(before); b != nil {
			d.Before = b
		}
	}
	return d
}

// plainEntry is e without its diagnosis, which the row already shows.
func plainEntry(e LogEntry) LogEntry {
	e.Diagnostic = nil
	return e
}

// topValues returns the most frequent values, at most maxDetailValues, most
// frequent first, and how many values there are.
func topValues(counts map[string]int) ([]LogValueCount, int) {
	out := make([]LogValueCount, 0, len(counts))
	for v, n := range counts {
		out = append(out, LogValueCount{Value: v, Count: n})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Value < out[j].Value
	})
	if len(out) > maxDetailValues {
		out = out[:maxDetailValues]
	}
	return out, len(counts)
}

// attributeJobPrinters sets the printer of job lines that don't name one.
// CUPS names the queue only in a job's "Queued on" line; its other lines
// ("The printer is not responding.", "Job completed.") carry just [Job N].
// Each line takes the queue of the latest "Queued on" line before it for the
// same job, so a job number CUPS reuses later gets its new queue; the few
// lines CUPS writes just before it (the banner pages) take the next one.
// entries must be oldest first; entries that already name a printer are kept.
func attributeJobPrinters(entries []LogEntry) {
	queueOf := func(e LogEntry) string {
		if e.JobID == "" {
			return ""
		}
		if m := jobQueuedOn.FindStringSubmatch(e.Message); m != nil {
			return m[1]
		}
		return ""
	}
	fill := func(i int, printerOf map[string]string) {
		e := &entries[i]
		if q := queueOf(*e); q != "" {
			printerOf[e.JobID] = q
		}
		if e.JobID != "" && e.Printer == "" {
			e.Printer = printerOf[e.JobID]
		}
	}
	printerOf := map[string]string{}
	for i := range entries {
		fill(i, printerOf)
	}
	printerOf = map[string]string{}
	for i := len(entries) - 1; i >= 0; i-- {
		fill(i, printerOf)
	}
}

// ParseErrorLog parses CUPS log content and returns the newest maxLines
// entries that match levelFilter, oldest first.
func ParseErrorLog(content string, maxLines int, levelFilter string) []LogEntry {
	return filterAndLimit(ParseLogEntries(content), maxLines, levelFilter)
}

func filterAndLimit(entries []LogEntry, maxLines int, levelFilter string) []LogEntry {
	if maxLines <= 0 {
		maxLines = 100
	}
	levelFilter = strings.ToLower(strings.TrimSpace(levelFilter))
	var out []LogEntry
	for _, e := range entries {
		if matchesLevel(e.Level, levelFilter) {
			out = append(out, e)
		}
	}
	if len(out) > maxLines {
		out = out[len(out)-maxLines:]
	}
	return out
}

// BuildLogsResponse keeps the entries at or after since (the last q.Hours
// hours), and of q.Printer and q.Job when set, then:
//   - counts errors, warnings and info over all of them, whatever the level
//     filter or line limit, so every view of the logs page agrees;
//   - counts the diagnosed causes of those that match the level, so the top
//     causes describe the level shown, as the list and the chart do;
//   - lists the newest q.Lines entries that match the level, search text and
//     cause, so a search covers the whole period, not just what is listed.
//
// truncated says the log was cut short by the read limit before reaching
// since, so the counts are a minimum.
func BuildLogsResponse(entries []LogEntry, q LogQuery, since time.Time, truncated bool) *LogsResponse {
	// The printer and job narrow the scope like the period does, so the counts
	// and causes describe that printer or job, not the whole server.
	// From and To zoom into part of the period, as a click on the volume
	// chart does.
	if q.From.After(since) {
		since = q.From
	}
	inScope := func(e LogEntry) bool {
		return !e.Timestamp.IsZero() && !e.Timestamp.Before(since) &&
			(q.To.IsZero() || e.Timestamp.Before(q.To)) &&
			(q.Printer == "" || strings.EqualFold(e.Printer, q.Printer)) &&
			(q.Job == "" || e.JobID == q.Job)
	}
	// Hidden kinds leave the list and the volume chart, not the counts.
	hidden := map[string]bool{}
	for _, k := range q.Hide {
		hidden[k] = true
	}
	isHidden := func(e LogEntry) bool {
		return len(hidden) > 0 && hidden[logKindID(e)]
	}
	var inPeriod []LogEntry
	for _, e := range entries {
		if inScope(e) {
			inPeriod = append(inPeriod, e)
		}
	}

	summary := LogSummary{
		Hours:      q.Hours,
		Since:      since,
		Truncated:  truncated,
		Categories: []LogCategory{},
	}
	// Report where the log starts when it doesn't reach back to since, so the
	// page can say the counts cover less time than the setting asks for.
	for _, e := range entries {
		if !e.Timestamp.IsZero() {
			if e.Timestamp.After(since) {
				t := e.Timestamp
				summary.LogStartsAt = &t
			}
			break
		}
	}

	summary.Total = len(inPeriod)
	level := strings.ToLower(strings.TrimSpace(q.Level))
	index := map[string]int{}
	// Lines per CUPS level for each cause, by its index in Categories.
	var levels []map[string]int
	for _, e := range inPeriod {
		switch e.Level {
		case "error":
			summary.Errors++
		case "warn", "warning":
			summary.Warnings++
		case "info":
			summary.Info++
		case "debug":
			summary.Debug++
		}
		// The causes follow the level filter; the level counts above don't.
		if e.Diagnostic == nil || !matchesLevel(e.Level, level) {
			continue
		}
		i, ok := index[e.Diagnostic.Code]
		if !ok {
			sev := "warning"
			if e.Diagnostic.Severity == "error" {
				sev = "error"
			}
			i = len(summary.Categories)
			index[e.Diagnostic.Code] = i
			summary.Categories = append(summary.Categories, LogCategory{
				Code:     e.Diagnostic.Code,
				Title:    e.Diagnostic.Title,
				Severity: sev,
			})
			levels = append(levels, map[string]int{})
		}
		summary.Categories[i].Count++
		levels[i][levelGroup(e.Level)]++
	}
	for i := range summary.Categories {
		summary.Categories[i].Level = mainLevel(levels[i])
	}
	// Most frequent first, so the page's top causes are the top ones; on a tie
	// errors come before warnings, then by name, so the order never jumps.
	sort.SliceStable(summary.Categories, func(a, b int) bool {
		ca, cb := summary.Categories[a], summary.Categories[b]
		if ca.Count != cb.Count {
			return ca.Count > cb.Count
		}
		if ra, rb := levelRank(ca.Level), levelRank(cb.Level); ra != rb {
			return ra < rb
		}
		return ca.Title < cb.Title
	})

	search := strings.ToLower(strings.TrimSpace(q.Search))
	var matched []LogEntry
	var matchedAt []int // where each matched entry is in entries
	hiddenCount := 0
	for i, e := range entries {
		if !inScope(e) {
			continue
		}
		if !matchesLevel(e.Level, level) {
			continue
		}
		if q.Cause != "" && (e.Diagnostic == nil || e.Diagnostic.Code != q.Cause) {
			continue
		}
		if search != "" && !entryContains(e, search) {
			continue
		}
		if isHidden(e) {
			hiddenCount++
			continue
		}
		matched = append(matched, e)
		matchedAt = append(matchedAt, i)
	}

	maxLines := q.Lines
	if maxLines <= 0 {
		maxLines = 100
	}
	if q.Group {
		rows := groupEntries(matched, q.ByKind)
		res := &LogsResponse{Entries: []LogEntry{}, Matched: len(matched), MatchedRows: len(rows), Hidden: hiddenCount, Summary: summary}
		if q.Row != "" {
			for _, r := range rows {
				if r.ID == q.Row {
					res.Detail = rowDetail(r, matched, matchedAt, entries)
					break
				}
			}
			return res
		}
		if q.ByKind {
			// Sort by count, ascending, so the cut below, which keeps the
			// last rows, keeps the most frequent kinds; ties stay in the
			// order they were last seen.
			sort.SliceStable(rows, func(a, b int) bool { return rows[a].Count < rows[b].Count })
		}
		if len(rows) > maxLines {
			rows = rows[len(rows)-maxLines:]
		}
		res.Rows = rows
		// The chart shows what the list holds, over the whole scope.
		end := q.To
		if end.IsZero() {
			end = time.Now()
		}
		res.Volume = buildVolume(matched, since, end)
		return res
	}
	list := matched
	if len(list) > maxLines {
		list = list[len(list)-maxLines:]
	}
	if list == nil {
		list = []LogEntry{}
	}
	return &LogsResponse{Entries: list, Matched: len(matched), Hidden: hiddenCount, Summary: summary}
}

// entryContains reports whether lowered (already lower case) appears in the
// entry's message, printer, job ID, or diagnosis.
func entryContains(e LogEntry, lowered string) bool {
	has := func(s string) bool { return strings.Contains(strings.ToLower(s), lowered) }
	if has(e.Message) || has(e.Printer) || has(e.JobID) {
		return true
	}
	if d := e.Diagnostic; d != nil {
		if has(d.Title) || has(d.Code) || has(d.Explanation) {
			return true
		}
		for _, r := range d.Remedies {
			if has(r) {
				return true
			}
		}
	}
	return false
}

// levelGroup puts a CUPS level in one of the groups the page counts: "error",
// "warn", "info" or "other" (debug and anything else).
func levelGroup(level string) string {
	switch level {
	case "error":
		return "error"
	case "warn", "warning":
		return "warn"
	case "info":
		return "info"
	}
	return "other"
}

// levelOrder lists the level groups from most to least severe.
var levelOrder = []string{"error", "warn", "info", "other"}

// levelRank is a level group's place in levelOrder: 0 is the most severe.
func levelRank(group string) int {
	for i, g := range levelOrder {
		if g == group {
			return i
		}
	}
	return len(levelOrder)
}

// mainLevel is the level group holding most of a cause's lines; on a tie, the
// more severe one.
func mainLevel(counts map[string]int) string {
	best := levelOrder[len(levelOrder)-1]
	for _, g := range levelOrder {
		if counts[g] > counts[best] || (counts[g] == counts[best] && levelRank(g) < levelRank(best)) {
			best = g
		}
	}
	return best
}

func matchesLevel(entryLevel, filter string) bool {
	if filter == "" || filter == "all" {
		return true
	}
	switch strings.ToLower(filter) {
	case "error", "errors":
		return entryLevel == "error"
	case "warn", "warning", "warnings":
		return entryLevel == "warn" || entryLevel == "warning"
	case "problems", "issues", "errors_and_warnings":
		return entryLevel == "error" || entryLevel == "warn" || entryLevel == "warning"
	case "info":
		return entryLevel == "info"
	case "debug":
		return entryLevel == "debug"
	default:
		return entryLevel == filter
	}
}

