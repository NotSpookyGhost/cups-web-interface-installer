package cups

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func logLine(level string, t time.Time, msg string) string {
	return fmt.Sprintf("%s [%s] %s\n", level, t.Format(cupsDateFormat), msg)
}

func TestBuildLogsResponseCountsWholeWindow(t *testing.T) {
	now := time.Now()
	var b strings.Builder
	b.WriteString(logLine("E", now.Add(-48*time.Hour), "[Job 1] Stopped - Filter failed")) // outside 24 h
	for i := 0; i < 30; i++ {
		b.WriteString(logLine("D", now.Add(-2*time.Hour), "noise"))
	}
	b.WriteString(logLine("E", now.Add(-3*time.Hour), "[Job 2] Stopped - Filter failed"))
	b.WriteString(logLine("W", now.Add(-90*time.Minute), "[Job 3] Printer is offline."))
	b.WriteString(logLine("C", now.Add(-time.Hour), "Unable to open \"/Library/Printers/PPDs/x\" - No such file or directory"))
	b.WriteString(logLine("I", now.Add(-time.Minute), "Listening to 127.0.0.1:631"))

	entries := ParseLogEntries(b.String())
	since := now.Add(-24 * time.Hour)

	for _, tc := range []struct {
		lines int
		level string
	}{{5, "all"}, {1, "problems"}, {1000, "error"}, {10, "info"}} {
		res := BuildLogsResponse(entries, LogQuery{Lines: tc.lines, Level: tc.level, Hours: 24}, since, false)
		s := res.Summary
		// The critical ("C") line counts as an error; the 48-hour-old error doesn't.
		if s.Errors != 2 || s.Warnings != 1 {
			t.Errorf("%d/%s: expected 2 errors and 1 warning, got %d and %d", tc.lines, tc.level, s.Errors, s.Warnings)
		}
		if s.Info != 1 || s.Debug != 30 || s.Total != 34 {
			t.Errorf("%d/%s: expected 1 info, 30 debug, 34 in all, got %d, %d, %d", tc.lines, tc.level, s.Info, s.Debug, s.Total)
		}
		if len(res.Entries) > tc.lines {
			t.Errorf("%d/%s: listed %d entries, over the limit", tc.lines, tc.level, len(res.Entries))
		}
		for _, e := range res.Entries {
			if e.Timestamp.Before(since) {
				t.Errorf("%d/%s: listed an entry from outside the window: %s", tc.lines, tc.level, e.Message)
			}
		}
		if s.LogStartsAt != nil {
			t.Errorf("log reaches back past the window, LogStartsAt should be unset")
		}
	}

	// A one-hour window only holds the critical line and the info line.
	short := BuildLogsResponse(entries, LogQuery{Lines: 100, Level: "all", Hours: 1}, now.Add(-time.Hour-time.Second), false)
	if short.Summary.Errors != 1 || short.Summary.Warnings != 0 || len(short.Entries) != 2 {
		t.Errorf("1 h window: got %d errors, %d warnings, %d entries", short.Summary.Errors, short.Summary.Warnings, len(short.Entries))
	}
}

func TestBuildLogsResponseReportsShortLog(t *testing.T) {
	now := time.Now()
	start := now.Add(-2 * time.Hour)
	entries := ParseLogEntries(logLine("E", start, "boom"))
	s := BuildLogsResponse(entries, LogQuery{Lines: 10, Level: "all", Hours: 24}, now.Add(-24*time.Hour), false).Summary
	if s.LogStartsAt == nil || !s.LogStartsAt.Equal(start.Truncate(time.Second)) {
		t.Errorf("expected LogStartsAt %v, got %v", start, s.LogStartsAt)
	}
}

func TestParseLogEntriesInheritsTimestamp(t *testing.T) {
	now := time.Now().Truncate(time.Second)
	content := "orphan line before any date\n" +
		logLine("E", now, "first") +
		"  continuation of first\n" +
		"E [not a date] second\n"
	entries := ParseLogEntries(content)
	if len(entries) != 4 {
		t.Fatalf("expected 4 entries, got %d", len(entries))
	}
	if !entries[0].Timestamp.IsZero() {
		t.Errorf("a line before any date should have no timestamp")
	}
	for _, e := range entries[1:] {
		if !e.Timestamp.Equal(now) {
			t.Errorf("%q: expected inherited timestamp %v, got %v", e.Message, now, e.Timestamp)
		}
	}
}

func TestParseLogEntriesLongLine(t *testing.T) {
	// Longer than the 1 MB line limit the parser used to have: the line after it must still be read.
	now := time.Now().Truncate(time.Second)
	content := logLine("D", now, strings.Repeat("x", 1<<20+1)) + logLine("E", now, "after the long line")
	entries := ParseLogEntries(content)
	if len(entries) != 2 || entries[1].Message != "after the long line" {
		t.Fatalf("expected the long line and the one after it, got %d entries", len(entries))
	}
}

func TestParseLogEntriesLevels(t *testing.T) {
	now := time.Now()
	want := map[string]string{"X": "error", "A": "error", "C": "error", "E": "error", "W": "warn", "N": "info", "I": "info", "D": "debug", "d": "debug"}
	for code, level := range want {
		e := ParseLogEntries(logLine(code, now, "msg"))
		if len(e) != 1 || e[0].Level != level || e[0].Timestamp.IsZero() {
			t.Errorf("%s: expected one %s entry with a timestamp, got %+v", code, level, e)
		}
	}
}

func withLogDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	old := logDirs
	logDirs = []string{dir}
	t.Cleanup(func() { logDirs = old })
	return dir
}

func TestCLIGetLogsReadsRotatedLog(t *testing.T) {
	dir := withLogDir(t)
	now := time.Now()
	rotated := logLine("E", now.Add(-10*time.Hour), "[Job 1] Stopped - Filter failed") +
		logLine("E", now.Add(-30*time.Hour), "too old, but out of order on purpose")
	current := logLine("E", now.Add(-time.Hour), "[Job 2] Stopped - Filter failed")
	if err := os.WriteFile(filepath.Join(dir, "error_log.O"), []byte(rotated), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "error_log"), []byte(current), 0644); err != nil {
		t.Fatal(err)
	}

	a := NewCLIAdapter()
	res, err := a.GetLogs(LogQuery{Lines: 100, Level: "all", Hours: 24})
	if err != nil {
		t.Fatal(err)
	}
	if res.Summary.Errors != 2 {
		t.Errorf("expected errors from both files within 24 h (2), got %d", res.Summary.Errors)
	}

	// A 2-hour window is covered by the current file alone.
	res, err = a.GetLogs(LogQuery{Lines: 100, Level: "all", Hours: 2})
	if err != nil {
		t.Fatal(err)
	}
	if res.Summary.Errors != 1 {
		t.Errorf("expected 1 error in 2 h, got %d", res.Summary.Errors)
	}
}

func TestCLIGetLogsNoRotatedLog(t *testing.T) {
	dir := withLogDir(t)
	start := time.Now().Add(-3 * time.Hour)
	if err := os.WriteFile(filepath.Join(dir, "error_log"), []byte(logLine("W", start, "x")), 0644); err != nil {
		t.Fatal(err)
	}
	res, err := NewCLIAdapter().GetLogs(LogQuery{Lines: 100, Level: "all", Hours: 24})
	if err != nil {
		t.Fatal(err)
	}
	if res.Summary.Warnings != 1 || res.Summary.LogStartsAt == nil || res.Summary.Truncated {
		t.Errorf("expected 1 warning, LogStartsAt set and not truncated, got %+v", res.Summary)
	}
}

func TestCLIGetLogsNoLogFile(t *testing.T) {
	withLogDir(t)
	res, err := NewCLIAdapter().GetLogs(LogQuery{Lines: 100, Level: "all", Hours: 24})
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Entries) != 0 || res.Summary.Errors != 0 {
		t.Errorf("expected an empty response, got %+v", res)
	}
}

func TestLogFileCacheRereadsChangedFile(t *testing.T) {
	dir := withLogDir(t)
	path := filepath.Join(dir, "error_log")
	now := time.Now()
	if err := os.WriteFile(path, []byte(logLine("E", now.Add(-time.Minute), "one")), 0644); err != nil {
		t.Fatal(err)
	}
	a := NewCLIAdapter()
	if res, _ := a.GetLogs(LogQuery{Lines: 100, Level: "all", Hours: 1}); res.Summary.Errors != 1 {
		t.Fatalf("expected 1 error, got %d", res.Summary.Errors)
	}
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = f.WriteString(logLine("E", now, "two"))
	f.Close()
	if res, _ := a.GetLogs(LogQuery{Lines: 100, Level: "all", Hours: 1}); res.Summary.Errors != 2 {
		t.Errorf("expected the appended error to be counted, got %d", res.Summary.Errors)
	}
}

func TestReadTailLogTruncates(t *testing.T) {
	path := filepath.Join(t.TempDir(), "log")
	if err := os.WriteFile(path, []byte("0123456789"), 0644); err != nil {
		t.Fatal(err)
	}
	got, truncated, err := readTailLog(path, 4)
	if err != nil || got != "6789" || !truncated {
		t.Errorf("expected tail %q truncated, got %q %v %v", "6789", got, truncated, err)
	}
	got, truncated, _ = readTailLog(path, 100)
	if got != "0123456789" || truncated {
		t.Errorf("expected whole file, got %q truncated=%v", got, truncated)
	}
}

// Search and cause filter every entry in the period before the line limit,
// so an older match is found even when only the newest entry is listed.
func TestBuildLogsResponseSearchAndCause(t *testing.T) {
	now := time.Now()
	var b strings.Builder
	b.WriteString(logLine("E", now.Add(-20*time.Hour), "[Job 7] Stopped - Filter failed for ipp://localhost/printers/Accounts"))
	for i := 0; i < 50; i++ {
		b.WriteString(logLine("I", now.Add(-time.Hour), "routine"))
	}
	b.WriteString(logLine("E", now.Add(-time.Minute), "[Job 8] Stopped - Filter failed"))
	entries := ParseLogEntries(b.String())
	since := now.Add(-24 * time.Hour)
	base := BuildLogsResponse(entries, LogQuery{Lines: 1, Level: "all", Hours: 24}, since, false)

	for _, tc := range []struct {
		name    string
		q       LogQuery
		matched int
	}{
		{"printer, any case", LogQuery{Search: "ACCOUNTS"}, 1},
		{"job id", LogQuery{Search: "7"}, 1},
		{"diagnosis title", LogQuery{Search: "filter"}, 2},
		{"remedy text only", LogQuery{Search: strings.ToLower(entries[0].Diagnostic.Remedies[0][:12])}, 2},
		{"cause", LogQuery{Cause: "filter_failed"}, 2},
		{"cause and search", LogQuery{Cause: "filter_failed", Search: "job 8"}, 1},
		{"cause with other level", LogQuery{Cause: "filter_failed", Level: "info"}, 0},
		{"unknown cause", LogQuery{Cause: "nope"}, 0},
		{"no match", LogQuery{Search: "zzz"}, 0},
	} {
		tc.q.Lines, tc.q.Hours = 1, 24
		if tc.q.Level == "" {
			tc.q.Level = "all"
		}
		res := BuildLogsResponse(entries, tc.q, since, false)
		if res.Matched != tc.matched {
			t.Errorf("%s: matched %d, want %d", tc.name, res.Matched, tc.matched)
		}
		if want := min(tc.matched, 1); len(res.Entries) != want {
			t.Errorf("%s: listed %d, want %d", tc.name, len(res.Entries), want)
		}
		// Search and cause never change the summary; a level narrows only its causes.
		if res.Summary.Errors != base.Summary.Errors ||
			(tc.q.Level == "all" && len(res.Summary.Categories) != len(base.Summary.Categories)) {
			t.Errorf("%s: the summary must ignore the search, got %+v", tc.name, res.Summary)
		}
	}
}

func TestReadCupsdLogLevel(t *testing.T) {
	dir := t.TempDir()
	old := cupsdConfPaths
	t.Cleanup(func() { cupsdConfPaths = old })

	for _, tc := range []struct{ conf, want string }{
		{"LogLevel info\nMaxLogSize 1m\n", "info"},
		{"# LogLevel debug\nListen localhost:631\n", "warn"}, // cupsd's default
		{"LogLevel DEBUG2\n", "debug2"},
	} {
		p := filepath.Join(dir, "cupsd.conf")
		if err := os.WriteFile(p, []byte(tc.conf), 0644); err != nil {
			t.Fatal(err)
		}
		cupsdConfPaths = []string{p}
		if got := readCupsdLogLevel(); got != tc.want {
			t.Errorf("%q: got %q, want %q", tc.conf, got, tc.want)
		}
	}

	cupsdConfPaths = []string{filepath.Join(dir, "missing.conf")}
	if got := readCupsdLogLevel(); got != "" {
		t.Errorf("unreadable cupsd.conf: got %q, want empty", got)
	}
}

func TestAttributeJobPrinters(t *testing.T) {
	now := time.Now().Add(-time.Hour)
	at := func(s int) time.Time { return now.Add(time.Duration(s) * time.Second) }
	log := logLine("I", at(0), `[Job 80] Adding start banner page "none".`) +
		logLine("I", at(1), `[Job 80] Queued on "こんにちは" by "ann".`) +
		logLine("E", at(2), `[Job 80] The printer is not responding.`) +
		logLine("E", at(3), `[Job 81] The printer is not responding.`) + // never queued in this log
		logLine("E", at(4), `[Job 82] Stopped - Filter failed for ipp://localhost/printers/Named`) +
		logLine("I", at(5), `[Job 82] Queued on "Other" by "ann".`) +
		logLine("I", at(6), `[Job 80] Queued on "Reused" by "bob".`) + // CUPS reused the number
		logLine("I", at(7), `[Job 80] Job completed.`)

	var got []string
	for _, e := range ParseLogEntries(log) {
		got = append(got, e.Printer)
	}
	want := []string{"こんにちは", "こんにちは", "こんにちは", "", "Named", "Other", "Reused", "Reused"}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Errorf("printers = %q, want %q", got, want)
	}
}

func TestBuildLogsResponseScopesToPrinterAndJob(t *testing.T) {
	now := time.Now().Add(-time.Hour)
	log := logLine("I", now, `[Job 1] Queued on "Office" by "ann".`) +
		logLine("E", now, `[Job 1] Stopped - Filter failed`) +
		logLine("I", now, `[Job 2] Queued on "Lab" by "ann".`) +
		logLine("E", now, `[Job 2] Stopped - Filter failed`) +
		logLine("W", now, `[Job 2] Printer is offline.`) +
		logLine("E", now, `[Job 12] Stopped - Filter failed`)
	entries := ParseLogEntries(log)
	since := now.Add(-time.Minute)

	// Case is ignored, as CUPS ignores it in queue names.
	office := BuildLogsResponse(entries, LogQuery{Lines: 100, Level: "all", Hours: 24, Printer: "office"}, since, false)
	if office.Summary.Total != 2 || office.Summary.Errors != 1 || office.Summary.Warnings != 0 || office.Matched != 2 {
		t.Errorf("printer=office: total %d, errors %d, warnings %d, matched %d; want 2, 1, 0, 2",
			office.Summary.Total, office.Summary.Errors, office.Summary.Warnings, office.Matched)
	}

	// Job 1 is exactly job 1, not job 12.
	job := BuildLogsResponse(entries, LogQuery{Lines: 100, Level: "error", Hours: 24, Job: "1"}, since, false)
	if job.Summary.Total != 2 || job.Matched != 1 || job.Entries[0].JobID != "1" {
		t.Errorf("job=1: total %d, matched %d; want 2 and 1", job.Summary.Total, job.Matched)
	}
	if len(job.Summary.Categories) != 1 || job.Summary.Categories[0].Count != 1 {
		t.Errorf("job=1: causes %+v, want one with a count of 1", job.Summary.Categories)
	}
}

func TestCLIGetLogsAttributesJobsAcrossRotation(t *testing.T) {
	dir := withLogDir(t)
	now := time.Now()
	rotated := logLine("I", now.Add(-3*time.Hour), `[Job 5] Queued on "Office" by "ann".`)
	current := logLine("E", now.Add(-time.Hour), `[Job 5] The printer is not responding.`)
	if err := os.WriteFile(filepath.Join(dir, "error_log.O"), []byte(rotated), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "error_log"), []byte(current), 0644); err != nil {
		t.Fatal(err)
	}

	a := NewCLIAdapter()
	res, err := a.GetLogs(LogQuery{Lines: 100, Level: "error", Hours: 24, Printer: "Office"})
	if err != nil {
		t.Fatal(err)
	}
	if res.Matched != 1 {
		t.Errorf("expected the current file's job line under Office, matched %d", res.Matched)
	}
}

func TestGroupRepeats(t *testing.T) {
	now := time.Now().Add(-time.Hour)
	at := func(s int) time.Time { return now.Add(time.Duration(s) * time.Second) }
	notPossible := func(client int, queue string) string {
		return fmt.Sprintf("[Client %d] Returning IPP client-error-not-possible for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/%s) from localhost.", client, queue)
	}
	log := logLine("E", at(0), notPossible(182, "Office")) +
		logLine("E", at(1), notPossible(186, "Lab")) +
		// A bracket in the queue name doesn't end the address early.
		logLine("E", at(2), notPossible(190, "Test%5B1%5D(Mobility)")) +
		logLine("E", at(3), notPossible(194, "Office")) +
		logLine("I", at(4), "Saving job.cache...") +
		logLine("E", at(5), "[Job 7] The printer is not responding.") +
		logLine("E", at(6), "[Job 7] The printer is not responding.") +
		logLine("E", at(7), "[Job 8] The printer is not responding.") // another job: its own row

	rows := groupRepeats(ParseLogEntries(log))
	var counts []int
	for _, r := range rows {
		counts = append(counts, r.Count)
	}
	if fmt.Sprint(counts) != "[4 1 2 1]" {
		t.Fatalf("row counts = %v, want [4 1 2 1]", counts)
	}
	burst := rows[0]
	if !strings.Contains(burst.Entry.Message, "[Client 194]") || !strings.Contains(burst.FirstRawDate, at(0).Format("15:04:05")) {
		t.Errorf("burst row: newest %q, first %q; want the 194 request and the first time", burst.Entry.Message, burst.FirstRawDate)
	}
	// Each queue is listed once, in the order of the run, with its full name.
	if burst.PrinterCount != 3 || strings.Join(burst.Printers, ",") != "Office,Lab,Test[1](Mobility)" {
		t.Errorf("burst printers = %v (%d), want Office,Lab,Test[1](Mobility) (3)", burst.Printers, burst.PrinterCount)
	}
}

func TestGroupRepeatsCapsPrinters(t *testing.T) {
	var b strings.Builder
	now := time.Now().Add(-time.Hour)
	for i := 0; i < 30; i++ {
		b.WriteString(logLine("E", now, fmt.Sprintf("[Client %d] Returning IPP client-error-not-possible for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/Q%d) from localhost.", i, i)))
	}
	rows := groupRepeats(ParseLogEntries(b.String()))
	if len(rows) != 1 || rows[0].PrinterCount != 30 || len(rows[0].Printers) != maxRowPrinters || rows[0].Printers[0] != "Q0" {
		t.Errorf("got %d rows, %d printers (%d listed, first %q); want 1, 30, %d, Q0",
			len(rows), rows[0].PrinterCount, len(rows[0].Printers), rows[0].Printers[0], maxRowPrinters)
	}
}

func TestBuildLogsResponseGroupedLimitsRows(t *testing.T) {
	now := time.Now().Add(-time.Hour)
	var b strings.Builder
	b.WriteString(logLine("E", now, "Older error"))
	for i := 0; i < 500; i++ {
		b.WriteString(logLine("E", now, fmt.Sprintf("[Client %d] Returning IPP client-error-not-possible for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/Q) from localhost.", i)))
	}
	b.WriteString(logLine("W", now, "Newest warning"))
	entries := ParseLogEntries(b.String())
	since := now.Add(-time.Minute)

	// Two rows are the burst and the warning: the burst isn't cut at the
	// limit, and it doesn't push the older error off the page by its size.
	res := BuildLogsResponse(entries, LogQuery{Lines: 2, Level: "all", Hours: 24, Group: true}, since, false)
	if res.Matched != 502 || res.MatchedRows != 3 || len(res.Rows) != 2 || len(res.Entries) != 0 {
		t.Fatalf("matched %d, rows %d, listed %d rows and %d entries; want 502, 3, 2, 0",
			res.Matched, res.MatchedRows, len(res.Rows), len(res.Entries))
	}
	if res.Rows[0].Count != 500 || res.Rows[1].Entry.Message != "Newest warning" {
		t.Errorf("rows = %d× %q, %q; want the 500 burst then the warning", res.Rows[0].Count, res.Rows[0].Entry.Message, res.Rows[1].Entry.Message)
	}

	// Filtering comes first: on the errors tab the burst follows the older error.
	errs := BuildLogsResponse(entries, LogQuery{Lines: 100, Level: "error", Hours: 24, Group: true}, since, false)
	if errs.MatchedRows != 2 || errs.Rows[0].Entry.Message != "Older error" {
		t.Errorf("errors: %d rows, first %q; want 2 rows from the older error", errs.MatchedRows, errs.Rows[0].Entry.Message)
	}
}

func TestPrinterFromMessage(t *testing.T) {
	for _, tc := range []struct{ msg, want string }{
		{"Returning IPP client-error-not-possible for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/Office) from localhost.", "Office"},
		{"for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/TestPrinter_%5Bhome%5D(Mobility)) from localhost.", "TestPrinter_[home](Mobility)"},
		// CUPS queue names can't hold a space, so this address names no queue.
		{"for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/TestPrinter_%5Bhome%5D%20(Mobility)) from localhost.", ""},
		{"(ipp://localhost:631/printers/192.168.1.65_[Willems_MacBook_Pro_4.local](Mobility)) from localhost.", "192.168.1.65_[Willems_MacBook_Pro_4.local](Mobility)"},
		{"(ipp://localhost:631/printers/%E3%81%93%E3%82%93%E3%81%AB%E3%81%A1%E3%81%AF) from localhost.", "こんにちは"},
		{"[Job 7] Stopped - Filter failed for ipp://localhost/printers/Named", "Named"},
		{`"GET /printers/Office.ppd HTTP/1.1"`, "Office"},
		{"Saving /etc/cups/printers.conf...", ""},
		{"/Library/Printers/Canon/filter/rastertoiradv crashed", ""},
		{"(ipp://localhost:631/printers/-flag) from localhost.", ""}, // not a valid queue name
	} {
		if got := printerFromMessage(tc.msg); got != tc.want {
			t.Errorf("printerFromMessage(%.50q) = %q, want %q", tc.msg, got, tc.want)
		}
	}
}

func TestBuildLogsResponseRowDetail(t *testing.T) {
	now := time.Now().Add(-time.Hour)
	at := func(s int) time.Time { return now.Add(time.Duration(s) * time.Second) }
	var b strings.Builder
	b.WriteString(logLine("I", at(0), "Printer Office modified by \"admin\"."))
	for i := 0; i < 50; i++ {
		q := []string{"Office", "Lab"}[i%2]
		if i%5 == 4 {
			q = "Test"
		}
		b.WriteString(logLine("E", at(1+i), fmt.Sprintf("[Client %d] Returning IPP client-error-not-possible for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/%s) from localhost.", i, q)))
	}
	since := now.Add(-time.Minute)
	q := LogQuery{Lines: 100, Level: "error", Hours: 24, Group: true}

	entries := ParseLogEntries(b.String())
	list := BuildLogsResponse(entries, q, since, false)
	if len(list.Rows) != 1 || list.Rows[0].ID == "" {
		t.Fatalf("rows = %+v, want one burst with an ID", list.Rows)
	}
	id := list.Rows[0].ID

	// The ID holds while the run grows.
	grown := ParseLogEntries(b.String() + logLine("E", at(60), "[Client 99] Returning IPP client-error-not-possible for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/Lab) from localhost."))
	if got := BuildLogsResponse(grown, q, since, false).Rows[0].ID; got != id {
		t.Errorf("ID changed from %s to %s as the run grew", id, got)
	}

	q.Row = id
	res := BuildLogsResponse(entries, q, since, false)
	d := res.Detail
	if d == nil {
		t.Fatal("no detail for the row")
	}
	if d.Count != 50 || len(d.Lines) != 50 || d.Omitted != 0 {
		t.Errorf("count %d, %d lines, %d omitted; want all 50", d.Count, len(d.Lines), d.Omitted)
	}
	if !strings.Contains(d.Lines[0].Message, "[Client 0]") || !strings.Contains(d.Lines[len(d.Lines)-1].Message, "[Client 49]") {
		t.Errorf("lines run %q to %q; want the oldest and newest", d.Lines[0].Message, d.Lines[len(d.Lines)-1].Message)
	}
	if !strings.Contains(d.Lines[25].Message, "[Client 25]") {
		t.Errorf("line 25 is %q; want the lines in order", d.Lines[25].Message)
	}

	// Past maxDetailLines, the oldest and newest halves, the rest counted.
	big := make([]LogEntry, maxDetailLines+7)
	pos := make([]int, len(big))
	r := LogRow{Count: len(big)}
	for i := range big {
		big[i] = LogEntry{Timestamp: now, Level: "error", Message: fmt.Sprintf("line %d", i)}
		pos[i] = i
		r.members = append(r.members, i)
	}
	if bd := rowDetail(r, big, pos, big); len(bd.Lines) != maxDetailLines || bd.Omitted != 7 ||
		bd.Lines[maxDetailLines-1].Message != fmt.Sprintf("line %d", len(big)-1) {
		t.Errorf("capped: %d lines, %d omitted, last %q", len(bd.Lines), bd.Omitted, bd.Lines[len(bd.Lines)-1].Message)
	}
	if d.PrinterCount != 3 || fmt.Sprint(d.Printers) != "[{Lab 20} {Office 20} {Test 10}]" {
		t.Errorf("printers = %v (%d)", d.Printers, d.PrinterCount)
	}
	// What came before is read whatever the level filter: the info line.
	if len(d.Before) != 1 || !strings.Contains(d.Before[0].Entry.Message, "modified by") {
		t.Errorf("before = %+v, want the info line", d.Before)
	}
	if len(res.Rows) != 0 {
		t.Errorf("a detail request listed %d rows", len(res.Rows))
	}

	// Repeats before it fold, so the details reach back past them.
	var noisy strings.Builder
	noisy.WriteString(logLine("I", at(0), "Printer Office modified by \"admin\"."))
	for i := 0; i < 30; i++ {
		noisy.WriteString(logLine("I", at(0), fmt.Sprintf("[Client %d] Limiting Get-Jobs response to 500 jobs.", i)))
	}
	noisy.WriteString(logLine("E", at(1), "Something failed"))
	q.Row = ""
	noisyEntries := ParseLogEntries(noisy.String())
	q.Row = BuildLogsResponse(noisyEntries, q, since, false).Rows[0].ID
	nd := BuildLogsResponse(noisyEntries, q, since, false).Detail
	if nd == nil || len(nd.Before) != 2 || nd.Before[1].Count != 30 || !strings.Contains(nd.Before[0].Entry.Message, "modified by") {
		t.Errorf("before = %+v, want the change, then 30 Get-Jobs lines as one row", nd)
	}

	q.Row = "r0000000000000000"
	if res := BuildLogsResponse(entries, q, since, false); res.Detail != nil {
		t.Error("an unknown row has details")
	}
}

func TestGroupEntriesByKind(t *testing.T) {
	now := time.Now().Add(-time.Hour)
	at := func(s int) time.Time { return now.Add(time.Duration(s) * time.Second) }
	notPossible := func(client int, queue string) string {
		return fmt.Sprintf("[Client %d] Returning IPP client-error-not-possible for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/%s) from localhost.", client, queue)
	}
	log := logLine("E", at(0), notPossible(1, "Office")) +
		logLine("E", at(1), notPossible(2, "Lab")) +
		logLine("E", at(2), "[Job 7] The printer is not responding.") +
		logLine("E", at(3), "[Job 8] The printer is not responding.") +
		logLine("E", at(600), notPossible(3, "Office")) + // the same kind, back 10 minutes later
		logLine("W", at(601), "[Job 8] The printer is not responding.") // another level: another kind
	entries := ParseLogEntries(log)

	runs := groupEntries(entries, false)
	kinds := groupEntries(entries, true)
	if len(runs) != 5 || len(kinds) != 3 {
		t.Fatalf("%d runs and %d kinds, want 5 and 3", len(runs), len(kinds))
	}
	// Oldest first by when each was last seen: not responding, the requests, the warning.
	notResponding, requests := kinds[0], kinds[1]
	if notResponding.Count != 2 || notResponding.JobCount != 2 || notResponding.Bursts != 1 {
		t.Errorf("not responding: %d lines, %d jobs, %d bursts; want 2, 2, 1", notResponding.Count, notResponding.JobCount, notResponding.Bursts)
	}
	if requests.Count != 3 || requests.Bursts != 2 || requests.PrinterCount != 2 || !strings.Contains(requests.FirstRawDate, at(0).Format("15:04:05")) {
		t.Errorf("requests: %d lines, %d bursts, %d printers, first %s; want 3, 2, 2, the first time", requests.Count, requests.Bursts, requests.PrinterCount, requests.FirstRawDate)
	}
	if !strings.HasPrefix(requests.ID, "p") || !strings.HasPrefix(runs[0].ID, "r") {
		t.Errorf("IDs %s and %s: want p for a kind and r for a run", requests.ID, runs[0].ID)
	}

	if requests.Pattern != "[Client ‹n›] Returning IPP client-error-not-possible for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/‹printer›) from localhost." {
		t.Errorf("requests pattern = %q", requests.Pattern)
	}
	if notResponding.Pattern != "[Job ‹n›] The printer is not responding." {
		t.Errorf("not responding pattern = %q", notResponding.Pattern)
	}

	// A kind's details cover all of it, wherever it is.
	since := now.Add(-time.Minute)
	res := BuildLogsResponse(entries, LogQuery{Lines: 100, Level: "all", Hours: 24, Group: true, ByKind: true, Row: requests.ID}, since, false)
	if res.Detail == nil || len(res.Detail.Lines) != 3 || res.Detail.PrinterCount != 2 {
		t.Errorf("detail = %+v, want 3 lines on 2 printers", res.Detail)
	}
}

func TestGroupRepeatsSplitsAtQuietSpells(t *testing.T) {
	now := time.Now().Add(-time.Hour)
	at := func(s int) time.Time { return now.Add(time.Duration(s) * time.Second) }
	line := "[Job 7] The printer is not responding."
	// Every 30 seconds for a minute, then again 10 minutes later: two runs.
	log := logLine("E", at(0), line) + logLine("E", at(30), line) + logLine("E", at(60), line) +
		logLine("E", at(660), line) + logLine("E", at(690), line)
	rows := groupRepeats(ParseLogEntries(log))
	if len(rows) != 2 || rows[0].Count != 3 || rows[1].Count != 2 {
		t.Fatalf("got %d rows; want runs of 3 and 2", len(rows))
	}
	if rows[0].ID == rows[1].ID {
		t.Error("the two runs share an ID")
	}
	// Repeats of one connection and printer have no pattern to show.
	if rows[0].Pattern != "" {
		t.Errorf("pattern = %q, want none", rows[0].Pattern)
	}
}

func TestPrinterPathPlaceholder(t *testing.T) {
	for in, want := range map[string]string{
		"/printers/Office":                         "/printers/‹printer›",
		"/printers/Office).":                       "/printers/‹printer›).",
		"/printers/Test%5B1%5D(Mobility))":         "/printers/‹printer›)",
		"/printers/192.168.1.65_[Mac](Mobility)),": "/printers/‹printer›),",
	} {
		if got := printerPathPlaceholder(in); got != want {
			t.Errorf("%s: got %s, want %s", in, got, want)
		}
	}
}

func TestBuildLogsResponseHideAndZoom(t *testing.T) {
	now := time.Now().Add(-2 * time.Hour).Truncate(time.Hour)
	at := func(m int) time.Time { return now.Add(time.Duration(m) * time.Minute) }
	var b strings.Builder
	for i := 0; i < 20; i++ {
		b.WriteString(logLine("E", at(i), fmt.Sprintf("[Client %d] Returning IPP client-error-not-possible for CUPS-Add-Modify-Printer (ipp://localhost:631/printers/Q%d) from localhost.", i, i)))
	}
	b.WriteString(logLine("E", at(30), "[Job 7] The printer is not responding."))
	b.WriteString(logLine("W", at(90), "Something to warn about"))
	entries := ParseLogEntries(b.String())
	since := now.Add(-time.Hour)
	q := LogQuery{Lines: 100, Level: "all", Hours: 24, Group: true, ByKind: true}

	all := BuildLogsResponse(entries, q, since, false)
	if len(all.Rows) != 3 || all.Volume == nil {
		t.Fatalf("%d rows, volume %v; want 3 kinds and a volume", len(all.Rows), all.Volume)
	}
	sum := func(xs []int) (n int) {
		for _, x := range xs {
			n += x
		}
		return n
	}
	if sum(all.Volume.Errors) != 21 || sum(all.Volume.Warnings) != 1 {
		t.Errorf("volume: %d errors, %d warnings; want 21 and 1", sum(all.Volume.Errors), sum(all.Volume.Warnings))
	}
	if n := len(all.Volume.Errors); n > maxVolumeBars+1 || all.Volume.StepSeconds < 60 {
		t.Errorf("%d bars of %ds", n, all.Volume.StepSeconds)
	}

	// Hiding the requests' kind leaves them out of the list and the chart,
	// not the counts; a timeline row names the same kind.
	// Summary rows come least frequent first, so the page's newest-first
	// order puts the most frequent at the top.
	requests := all.Rows[len(all.Rows)-1]
	if requests.Count != 20 {
		t.Fatalf("last kind has %d lines, want the 20 requests", requests.Count)
	}
	// Cut to one row, Summary keeps the most frequent kind, though the
	// others were seen later.
	one := q
	one.Lines = 1
	if r := BuildLogsResponse(entries, one, since, false).Rows; len(r) != 1 || r[0].ID != requests.ID {
		t.Errorf("one row: %+v; want the 20 requests", r)
	}
	if tl := groupRepeats(entries); tl[0].Kind != requests.ID {
		t.Errorf("timeline row kind %s, want the summary row's ID %s", tl[0].Kind, requests.ID)
	}
	q.Hide = []string{requests.ID}
	hid := BuildLogsResponse(entries, q, since, false)
	if len(hid.Rows) != 2 || hid.Hidden != 20 || hid.Summary.Errors != 21 || sum(hid.Volume.Errors) != 1 {
		t.Errorf("hidden: %d rows, %d hidden, %d errors counted, %d charted; want 2, 20, 21, 1",
			len(hid.Rows), hid.Hidden, hid.Summary.Errors, sum(hid.Volume.Errors))
	}

	// From and To zoom into part of the period, counts included.
	q.Hide = nil
	q.From, q.To = at(25), at(60)
	zoom := BuildLogsResponse(entries, q, since, false)
	if zoom.Matched != 1 || zoom.Summary.Total != 1 || !zoom.Volume.Start.After(at(-1)) {
		t.Errorf("zoomed: %d matched, %d total, volume from %v; want the one job line", zoom.Matched, zoom.Summary.Total, zoom.Volume.Start)
	}

	// A zoom that ends before the period starts holds nothing, and has no
	// chart, rather than failing.
	q.From, q.To = time.Unix(10, 0), time.Unix(20, 0)
	if empty := BuildLogsResponse(entries, q, since, false); empty.Matched != 0 || len(empty.Rows) != 0 || empty.Volume != nil {
		t.Errorf("empty zoom: %d matched, %d rows, volume %v; want nothing", empty.Matched, len(empty.Rows), empty.Volume)
	}
}

func TestBuildLogsResponseRanksCauses(t *testing.T) {
	now := time.Now()
	// n lines of one cause at one CUPS level. The cause's own severity is the
	// opposite of what most of its lines say, as request_not_possible is a
	// "warning" cause whose lines CUPS logs as errors.
	at := func(code, title, level string, n int) []LogEntry {
		severity := "error"
		if level == "error" {
			severity = "warning"
		}
		d := &DiagnosticInfo{Code: code, Title: title, Severity: severity}
		out := make([]LogEntry, n)
		for i := range out {
			out[i] = LogEntry{Timestamp: now.Add(-time.Minute), Level: level, Message: code, Diagnostic: d}
		}
		return out
	}
	var entries []LogEntry
	// Seen first but rarest, so first-seen order would put it on top.
	entries = append(entries, at("rare", "Rare", "error", 1)...)
	// Ties at 3: error lines before warn lines, then by title.
	entries = append(entries, at("warn_b", "B warning", "warn", 3)...)
	entries = append(entries, at("err_z", "Z error", "error", 3)...)
	entries = append(entries, at("err_a", "A error", "error", 3)...)
	// Mostly error lines, a few warnings: an error cause, ranked by all 9.
	entries = append(entries, at("most", "Most", "error", 6)...)
	entries = append(entries, at("most", "Most", "warning", 3)...)
	// Even split: the more severe level wins.
	entries = append(entries, at("split", "Split", "info", 1)...)
	entries = append(entries, at("split", "Split", "warn", 1)...)
	// Debug lines count as other.
	entries = append(entries, at("dbg", "Debug only", "debug", 2)...)

	res := BuildLogsResponse(entries, LogQuery{Lines: 10, Level: "all", Hours: 24}, now.Add(-24*time.Hour), false)
	var got []string
	for _, c := range res.Summary.Categories {
		got = append(got, c.Code+":"+c.Level)
	}
	want := "most:error err_a:error err_z:error warn_b:warn split:warn dbg:other rare:error"
	if strings.Join(got, " ") != want {
		t.Errorf("causes in order\n got %s\nwant %s", strings.Join(got, " "), want)
	}
}

func TestBuildLogsResponseCausesFollowLevel(t *testing.T) {
	now := time.Now()
	line := func(level, code string) LogEntry {
		return LogEntry{Timestamp: now.Add(-time.Minute), Level: level, Message: code,
			Diagnostic: &DiagnosticInfo{Code: code, Title: code, Severity: "error"}}
	}
	entries := []LogEntry{line("error", "e1"), line("error", "e1"), line("warn", "w1"), line("error", "mixed"), line("warn", "mixed")}
	since := now.Add(-24 * time.Hour)
	for _, tc := range []struct {
		level string
		want  string // code:count, most frequent first
	}{
		{"all", "e1:2 mixed:2 w1:1"},
		{"error", "e1:2 mixed:1"},
		{"warn", "mixed:1 w1:1"},
		{"info", ""},
	} {
		t.Run(tc.level, func(t *testing.T) {
			res := BuildLogsResponse(entries, LogQuery{Lines: 10, Level: tc.level, Hours: 24}, since, false)
			var got []string
			for _, c := range res.Summary.Categories {
				got = append(got, fmt.Sprintf("%s:%d", c.Code, c.Count))
			}
			if strings.Join(got, " ") != tc.want {
				t.Errorf("causes %q, want %q", strings.Join(got, " "), tc.want)
			}
			// The level counts stay the same on every level.
			if res.Summary.Errors != 3 || res.Summary.Warnings != 2 {
				t.Errorf("level counts %d errors/%d warnings, want 3/2", res.Summary.Errors, res.Summary.Warnings)
			}
		})
	}
}
