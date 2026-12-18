package cups

import (
	"bufio"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// logDirs are where cupsd writes error_log. On macOS /var is a link to
// /private/var; the second entry covers a setup where it isn't.
var logDirs = []string{"/var/log/cups", "/private/var/log/cups"}

// cupsdConfPaths are where cupsd.conf lives; /etc is a link to /private/etc on macOS.
var cupsdConfPaths = []string{"/etc/cups/cupsd.conf", "/private/etc/cups/cupsd.conf"}

// readCupsdLogLevel returns cupsd's LogLevel ("warn" when the file doesn't
// set one, as cupsd does), or "" when cupsd.conf can't be read.
func readCupsdLogLevel() string {
	for _, p := range cupsdConfPaths {
		f, err := os.Open(p)
		if err != nil {
			continue
		}
		defer f.Close()
		level := "warn"
		scanner := bufio.NewScanner(f)
		for scanner.Scan() {
			fields := strings.Fields(scanner.Text())
			if len(fields) == 2 && strings.EqualFold(fields[0], "LogLevel") {
				level = strings.ToLower(fields[1])
			}
		}
		if scanner.Err() != nil {
			return ""
		}
		return level
	}
	return ""
}

// maxLogFileBytes is the most read from the end of each log file. CUPS
// rotates error_log at MaxLogSize (1 MB by default), so this only matters
// when an admin has raised that limit or turned rotation off.
const maxLogFileBytes int64 = 8 << 20

// logFileCache keeps the parsed entries of each log file until the file's
// size or modification time changes, so the logs page's 5-second refresh
// doesn't re-parse megabytes of unchanged log.
type logFileCache struct {
	mu    sync.Mutex
	files map[string]cachedLogFile
}

type cachedLogFile struct {
	size      int64
	modTime   time.Time
	entries   []LogEntry
	truncated bool // the file is larger than maxLogFileBytes; only its end was read
}

// read returns the parsed entries of path, oldest first. A missing file
// returns os.ErrNotExist.
func (c *logFileCache) read(path string) ([]LogEntry, bool, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, false, err
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	if f, ok := c.files[path]; ok && f.size == info.Size() && f.modTime.Equal(info.ModTime()) {
		return f.entries, f.truncated, nil
	}

	content, truncated, err := readTailLog(path, maxLogFileBytes)
	if err != nil {
		return nil, false, err
	}
	entries := ParseLogEntries(content)
	if c.files == nil {
		c.files = map[string]cachedLogFile{}
	}
	c.files[path] = cachedLogFile{size: info.Size(), modTime: info.ModTime(), entries: entries, truncated: truncated}
	return entries, truncated, nil
}

// readTailLog reads at most maxBytes from the end of a log file without
// buffering huge files in memory. truncated reports that the start was skipped.
func readTailLog(path string, maxBytes int64) (content string, truncated bool, err error) {
	f, err := os.Open(path)
	if err != nil {
		return "", false, err
	}
	defer f.Close()

	stat, err := f.Stat()
	if err != nil {
		return "", false, err
	}

	size := stat.Size()
	readLen := size
	if size > maxBytes {
		readLen = maxBytes
		truncated = true
		if _, err := f.Seek(size-maxBytes, io.SeekStart); err != nil {
			return "", false, err
		}
	}

	buf := make([]byte, readLen)
	n, err := io.ReadFull(f, buf)
	if err != nil && err != io.ErrUnexpectedEOF && err != io.EOF {
		return "", false, err
	}
	return string(buf[:n]), truncated, nil
}

// firstTimestamp returns the time of the oldest entry that has one.
func firstTimestamp(entries []LogEntry) (time.Time, bool) {
	for _, e := range entries {
		if !e.Timestamp.IsZero() {
			return e.Timestamp, true
		}
	}
	return time.Time{}, false
}

// GetLogs lists and counts entries from the last q.Hours hours of the CUPS
// error log. When the current error_log starts after that, the rotated
// error_log.O is read too, so a recent rotation doesn't reset the counts.
func (a *CLIAdapter) GetLogs(q LogQuery) (*LogsResponse, error) {
	if q.Lines <= 0 {
		q.Lines = 100
	} else if q.Lines > MaxLogLines {
		q.Lines = MaxLogLines
	}
	since := time.Now().Add(-time.Duration(q.Hours) * time.Hour)

	var current string
	for _, dir := range logDirs {
		p := filepath.Join(dir, "error_log")
		if _, err := os.Stat(p); err == nil {
			current = p
			break
		}
	}
	if current == "" {
		res := BuildLogsResponse(nil, q, since, false)
		res.LogLevel = readCupsdLogLevel()
		return res, nil
	}

	entries, truncated, err := a.logCache.read(current)
	if err != nil {
		return nil, err
	}

	// Without a cut-off start, the current file may not reach back far enough:
	// add the rotated file in front of it.
	if first, ok := firstTimestamp(entries); !truncated && (!ok || first.After(since)) {
		older, olderTruncated, err := a.logCache.read(current + ".O")
		switch {
		case err == nil:
			entries = append(append(make([]LogEntry, 0, len(older)+len(entries)), older...), entries...)
			// A job queued before the rotation has its "Queued on" line in
			// the older file. This changes the new slice, not the cache.
			attributeJobPrinters(entries)
			truncated = olderTruncated
		case !errors.Is(err, os.ErrNotExist):
			// Unreadable rotated log: show what we have rather than fail the page.
			truncated = true
		}
	}

	// A cut-off read only matters when what was read doesn't reach since.
	if first, ok := firstTimestamp(entries); truncated && ok && !first.After(since) {
		truncated = false
	}

	res := BuildLogsResponse(entries, q, since, truncated)
	res.LogLevel = readCupsdLogLevel()
	return res, nil
}
