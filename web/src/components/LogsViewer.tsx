import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import { apiClient, type LogsQuery } from '../api/client';
import { LogRowDetails } from './LogRowDetails';
import { LogVolumeChart } from './LogVolumeChart';
import { LOG_SERIES_DOT as SERIES_DOT } from '../utils/logSeries';
import { Select } from './Select';
import {
  SearchField,
  TableToolbar,
  tableCardClass,
  type SegmentOption,
} from './Toolbar';
import type { LogCategory, LogRow, LogSummary, LogVolume } from '../types/cups';
import { buildLogExport, downloadText, formatLogLine, logExportFileName } from '../utils/logExport';
import {
  LOG_LEVEL_LABEL,
  LOG_PERIOD_OPTIONS,
  formatLogLevel,
  formatLogPeriod,
  splitLogTimestamp,
} from '../utils/format';
import {
  AlertTriangle,
  XCircle,
  CheckCircle2,
  Info,
  RefreshCw,
  Check,
  Copy,
  Wrench,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Terminal,
  Download,
  Repeat,
  X,
} from 'lucide-react';

// Live, Paused and Refresh: plain text with a dot, not boxed buttons, so the
// toolbar's only boxes are the period and the search. The text colour is set
// per button, as two colour classes on one element don't reliably combine.
const quietButtonClass =
  'inline-flex items-center gap-1.5 h-9 px-2 rounded-lg text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50';
const quietText = 'text-slate-700 dark:text-slate-200';

// The period is remembered in this browser, so the page opens on the last one used.
const PERIOD_STORAGE_KEY = 'cups-webui.logs.periodHours';
const DEFAULT_PERIOD_HOURS = 24;
// The server limits search text to this length.
const MAX_SEARCH_LENGTH = 200;
// Wait this long after the last keystroke before searching.
const SEARCH_DELAY_MS = 250;
// "Show more" steps, in rows.
const LINE_STEPS = [100, 250, 500, 1000];
// Copy and Download take the newest this many lines, as many as the server
// lists (MaxLogLines in internal/cups/types.go): nearly all CUPS keeps.
const MAX_EXPORT_LINES = 10000;
// Scrolled this far past the top of the list counts as reading further down.
const SCROLLED_DOWN_PX = 120;

// Hidden kinds last for this browser tab's session, across the page's tabs.
const HIDDEN_STORAGE_KEY = 'cups-webui.logs.hiddenKinds';
// The server takes at most this many hidden kinds (maxLogHide in
// internal/api/handlers.go); hiding one more lets the oldest show again.
const MAX_HIDDEN_KINDS = 50;

function loadHidden(): string[] {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(HIDDEN_STORAGE_KEY) ?? '[]');
    if (Array.isArray(stored)) {
      return stored.filter((k) => typeof k === 'string' && /^p[0-9a-f]{16}$/.test(k)).slice(-MAX_HIDDEN_KINDS);
    }
  } catch {
    // Storage blocked or garbled: nothing hidden.
  }
  return [];
}

/** "17 Dec, 21:00 – 21:30", for a stretch of time in Unix seconds. */
function formatRange(from: number, to: number): string {
  const a = new Date(from * 1000);
  const b = new Date(to * 1000);
  const day: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
  const time: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  return `${a.toLocaleString(undefined, day)} – ${b.toLocaleString(undefined, a.toDateString() === b.toDateString() ? time : day)}`;
}

function loadPeriod(): number {
  try {
    const stored = Number(window.localStorage.getItem(PERIOD_STORAGE_KEY));
    if ((LOG_PERIOD_OPTIONS as readonly number[]).includes(stored)) return stored;
  } catch {
    // Storage blocked: use the default.
  }
  return DEFAULT_PERIOD_HOURS;
}

/** What CUPS says right now about the job or printer the page is narrowed to. */
export interface LiveScopeStatus {
  /** "Job #84 on Office" or "Printer Office". */
  name: string;
  /** CUPS's state, such as "pending" or "stopped". */
  state: string;
  /** Why, in CUPS's words, when it says. */
  reason?: string;
}

interface LogsViewerProps {
  /** Opens the CUPS Settings dialog, where debug logging is switched on or off. */
  onOpenServerSettings?: () => void;
  /** Opens the page on one queue's logs, as a printer's "View Logs" does. */
  initialPrinter?: string;
  /** Opens the page on one job's logs, as a job's "Logs" button does. */
  initialJob?: string;
  /**
   * The period must reach back this far, so a job's logs are in it. A longer
   * remembered period is kept; this one isn't remembered.
   */
  minPeriodHours?: number;
  /**
   * Looks up CUPS's live status of a job or printer, for a page narrowed to
   * one that has nothing in the log: often the reason is only there.
   */
  liveStatus?: (printer: string, job: string) => LiveScopeStatus | null;
}

// How many causes the overview lists; the rest are on their rows.
const TOP_CAUSES = 3;

// A row's cause, coloured by the level CUPS logged the line at, like the
// level filter and the top causes, not by the cause's own rating: a cause
// rated "often harmless" on an error line still shows as an error.
const DIAG_TONE = {
  error: {
    border: 'border-l-2 border-l-red-500',
    chip: 'bg-red-50 hover:bg-red-100 text-red-700 dark:bg-red-950/60 dark:hover:bg-red-900/80 dark:text-red-300 border border-red-200 dark:border-red-800',
    box: 'bg-red-50/50 dark:bg-red-950/20 border-red-200 dark:border-red-900/50',
    badge: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
    bullet: 'bg-red-500',
  },
  warn: {
    border: 'border-l-2 border-l-amber-500',
    chip: 'bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:hover:bg-amber-900/80 dark:text-amber-300 border border-amber-200 dark:border-amber-800',
    box: 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
    bullet: 'bg-amber-500',
  },
  other: {
    border: 'border-l-2 border-l-slate-400',
    chip: 'bg-slate-50 hover:bg-slate-100 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-600',
    box: 'bg-slate-50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-700',
    badge: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
    bullet: 'bg-slate-400',
  },
};
const diagTone = (level: string) =>
  level === 'error' ? DIAG_TONE.error : level === 'warn' || level === 'warning' ? DIAG_TONE.warn : DIAG_TONE.other;

// A cause's dot and spoken level, by the level CUPS logged its lines at.
const CAUSE_LEVEL: Record<LogCategory['level'], { dot: string; label: string }> = {
  error: { dot: SERIES_DOT.errors, label: 'Errors:' },
  warn: { dot: SERIES_DOT.warnings, label: 'Warnings:' },
  info: { dot: SERIES_DOT.other, label: 'Info:' },
  other: { dot: SERIES_DOT.other, label: 'Other:' },
};

// The level tabs' names, also used in the download's header.
const LEVEL_LABELS: Record<string, string> = { all: 'All', error: 'Errors', warn: 'Warnings', info: 'Info' };

// Timeline lists entries in order, repeats in a row folded; Summary folds
// each kind of entry into one row, most frequent first.
const VIEW_OPTIONS: SegmentOption<'timeline' | 'summary'>[] = [
  { key: 'timeline', label: 'Timeline' },
  { key: 'summary', label: 'Summary' },
];

// Levels at which CUPS doesn't write info entries.
const QUIET_LOG_LEVELS = ['none', 'emerg', 'alert', 'crit', 'error', 'warn'];

export const LogsViewer: React.FC<LogsViewerProps> = ({
  onOpenServerSettings,
  initialPrinter = '',
  initialJob = '',
  minPeriodHours,
  liveStatus,
}) => {
  // Rows of repeated entries, as the server grouped them, oldest first.
  const [logRows, setLogRows] = useState<LogRow[]>([]);
  const [matchedRows, setMatchedRows] = useState<number>(0);
  const [summary, setSummary] = useState<LogSummary | null>(null);
  const [matched, setMatched] = useState<number>(0);
  const [logLevel, setLogLevel] = useState<string>('');
  const [periodHours, setPeriodHours] = useState<number>(() => Math.max(loadPeriod(), minPeriodHours ?? 0));
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [lineCount, setLineCount] = useState<number>(LINE_STEPS[0]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  // The search text sent to the server, once typing pauses.
  const [appliedSearch, setAppliedSearch] = useState<string>('');
  // A root-cause chip's diagnostic code, or '' for none.
  const [causeFilter, setCauseFilter] = useState<string>('');
  // The queue and job the page is narrowed to, or '' for all. Unlike the
  // filters above, they narrow the counts too.
  const [printerFilter, setPrinterFilter] = useState<string>(initialPrinter);
  const [jobFilter, setJobFilter] = useState<string>(initialJob);
  // Only the newest request may update the page, so a slow response for an
  // older search can't replace newer results.
  const requestSeq = useRef(0);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  // What Copy last did: "Copied 1,234 lines", or why it couldn't.
  const [copyNote, setCopyNote] = useState<{ text: string; ok: boolean } | null>(null);
  const [copying, setCopying] = useState<boolean>(false);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  // Keyed by row ID, so they stay with their row as new rows arrive.
  const [expandedDiagnostics, setExpandedDiagnostics] = useState<Record<string, boolean>>({});
  const [openDetails, setOpenDetails] = useState<Record<string, boolean>>({});
  // Timeline lists runs of repeats as they happened; Summary folds each kind
  // of entry into one row, most frequent first.
  const [summaryView, setSummaryView] = useState<boolean>(false);
  // Kinds of lines hidden as noise, and the stretch of time zoomed into
  // from the volume chart (Unix seconds), or null for the whole period.
  const [hiddenKinds, setHiddenKinds] = useState<string[]>(loadHidden);
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const [volume, setVolume] = useState<LogVolume | null>(null);
  const [hiddenCount, setHiddenCount] = useState<number>(0);
  // The level and filtering the list now on screen was fetched with. Until a
  // new answer arrives, the empty message and the count describe the old
  // list, so a click doesn't flash a wrong, differently sized message.
  const [shown, setShown] = useState<{ level: string; filtering: boolean }>({ level: 'all', filtering: false });

  const changeHidden = (kinds: string[]) => {
    setHiddenKinds(kinds);
    setLineCount(LINE_STEPS[0]);
    try {
      window.sessionStorage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify(kinds));
    } catch {
      // Storage blocked: hidden until the page is reloaded.
    }
  };

  // What the list shows, apart from its length; a row's details read the same.
  const filters = useMemo<LogsQuery>(
    () => ({
      level: levelFilter,
      hours: periodHours,
      search: appliedSearch,
      cause: causeFilter,
      printer: printerFilter,
      job: jobFilter,
      byKind: summaryView,
      from: range?.from,
      to: range?.to,
      hide: hiddenKinds,
    }),
    [levelFilter, periodHours, appliedSearch, causeFilter, printerFilter, jobFilter, summaryView, range, hiddenKinds],
  );

  // While you read, Live keeps asking but doesn't change the list: it only
  // counts what's new, as Grafana and Logz.io do.
  const [pendingNew, setPendingNew] = useState<number>(0);
  const matchedRef = useRef(0);

  const fetchLogs = useCallback(async (hold = false) => {
    const seq = ++requestSeq.current;
    try {
      if (!hold) setLoading(true);
      setError(null);
      const data = await apiClient.getLogs({ ...filters, lines: lineCount, group: true });
      if (seq !== requestSeq.current) return;
      if (hold) {
        setPendingNew(Math.max(0, data.matched - matchedRef.current));
        return;
      }
      setPendingNew(0);
      matchedRef.current = data.matched;
      setLogRows(data.rows ?? []);
      setMatchedRows(data.matched_rows ?? 0);
      setMatched(data.matched);
      setSummary(data.summary);
      setLogLevel(data.log_level ?? '');
      setVolume(data.volume ?? null);
      setHiddenCount(data.hidden ?? 0);
      setShown({ level: filters.level ?? 'all', filtering: !!filters.search || !!filters.cause });
      // A cause that no longer occurs in the period has no chip to turn it off.
      if (causeFilter && !data.summary.categories.some((c) => c.code === causeFilter)) {
        setCauseFilter('');
      }
    } catch (err: any) {
      if (seq !== requestSeq.current) return;
      setError(err?.message || 'Failed to fetch logs');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [lineCount, filters, causeFilter]);

  // Search once typing pauses, from the first page of results.
  useEffect(() => {
    const next = searchQuery.trim();
    if (next === appliedSearch) return;
    const timer = setTimeout(() => {
      setAppliedSearch(next);
      setLineCount(LINE_STEPS[0]);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchQuery, appliedSearch]);

  // " for job #12" or " for Office", to name the scope in the page's sentences.
  const scopeText = jobFilter ? ` for job #${jobFilter}` : printerFilter ? ` for ${printerFilter}` : '';

  const narrowTo = (printer: string, job: string) => {
    setPrinterFilter(printer);
    setJobFilter(job);
    setLineCount(LINE_STEPS[0]);
  };

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  // Reading: a row is open, or the list is scrolled down. Live then holds
  // the list still, so it doesn't move under you.
  const listRef = useRef<HTMLDivElement>(null);
  const [scrolledDown, setScrolledDown] = useState<boolean>(false);

  // When a filter changes, the list keeps reaching at least the bottom of
  // the window. Otherwise a shorter answer (Info to Warnings, scrolled down)
  // makes the page shorter than the scroll position, and the browser pulls
  // the filters you just clicked up or down. A change made from inside the
  // list (a row's printer, Hide) counts from the window's top, so the page
  // never keeps a blank stretch you'd be left looking at. Set before paint,
  // on the DOM directly, so it costs no extra render.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const top = Math.max(0, list.getBoundingClientRect().top);
    list.style.minHeight = `${Math.max(0, Math.round(window.innerHeight - top))}px`;
  }, [filters]);
  useEffect(() => {
    const onScroll = () => {
      const top = listRef.current?.getBoundingClientRect().top ?? 0;
      setScrolledDown(top < -SCROLLED_DOWN_PX);
    };
    // Capture: the page may scroll inside a container rather than the window.
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', onScroll, { capture: true });
  }, []);
  const reading = autoRefresh && (scrolledDown || Object.values(openDetails).some(Boolean));
  const readingRef = useRef(reading);
  useEffect(() => {
    const wasReading = readingRef.current;
    readingRef.current = reading;
    // Done reading: catch up at once.
    if (wasReading && !reading && autoRefresh) fetchLogs();
  }, [reading, autoRefresh, fetchLogs]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      fetchLogs(readingRef.current);
    }, 5000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchLogs]);

  // Closes the open rows and goes back to the newest, which resumes Live.
  const catchUp = () => {
    setOpenDetails({});
    listRef.current?.scrollIntoView({ block: 'nearest' });
    window.scrollTo({ top: 0 });
  };

  const toggleDiagnostic = (id: string) => {
    setExpandedDiagnostics((prev) => ({ ...prev, [id]: !prev[id] }));
  };
  const toggleDetails = (id: string) => {
    setOpenDetails((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // The server has already filtered and grouped; show the newest first, or
  // in the summary the most frequent.
  const rows = useMemo(() => {
    const newest = [...logRows].reverse();
    return summaryView ? newest.sort((a, b) => b.count - a.count) : newest;
  }, [logRows, summaryView]);
  // How many entries the rows shown hold.
  const entriesShown = useMemo(() => logRows.reduce((n, r) => n + r.count, 0), [logRows]);

  // Copies the log lines the filters cover, one per line as CUPS wrote them,
  // not the rows they're grouped into, oldest first.
  const handleCopy = async () => {
    setCopying(true);
    try {
      const data = await apiClient.getLogs({ ...filters, byKind: false, lines: MAX_EXPORT_LINES });
      await navigator.clipboard.writeText(data.entries.map((e) => formatLogLine(e, !printerFilter)).join('\n'));
      const n = data.entries.length;
      setCopyNote({
        ok: true,
        text:
          n < data.matched
            ? `Copied the newest ${n.toLocaleString()} of ${data.matched.toLocaleString()} lines`
            : `Copied ${n.toLocaleString()} line${n === 1 ? '' : 's'}`,
      });
    } catch {
      setCopyNote({ ok: false, text: "Couldn't copy" });
    } finally {
      setCopying(false);
    }
    setTimeout(() => setCopyNote(null), 3000);
  };

  // Downloads every match the server can list, not just the rows shown, with
  // a header that says what was chosen and on which system.
  const handleDownload = async () => {
    setDownloading(true);
    try {
      const [data, status] = await Promise.all([
        apiClient.getLogs({ ...filters, byKind: false, lines: MAX_EXPORT_LINES }),
        // The versions are a courtesy: export without them rather than fail.
        apiClient.getSystemStatus().catch(() => null),
      ]);
      const scope = {
        printer: printerFilter,
        job: jobFilter,
        level: levelFilter === 'all' ? '' : (LEVEL_LABELS[levelFilter] ?? levelFilter),
        search: appliedSearch,
        cause: data.summary.categories.find((c) => c.code === causeFilter)?.title ?? causeFilter,
        range: range ? formatRange(range.from, range.to) : '',
        hiddenKinds: hiddenKinds.length,
      };
      downloadText(logExportFileName(scope), buildLogExport(data, scope, status));
    } catch (err: any) {
      setError(err?.message || 'Failed to download logs');
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyCommand = (cmd: string) => {
    navigator.clipboard.writeText(cmd);
    setCopiedCmd(cmd);
    setTimeout(() => setCopiedCmd(null), 2000);
  };

  const changePeriod = (hours: number) => {
    setPeriodHours(hours);
    setRange(null);
    setLineCount(LINE_STEPS[0]);
    try {
      window.localStorage.setItem(PERIOD_STORAGE_KEY, String(hours));
    } catch {
      // Storage blocked: the choice lasts until the page is reloaded.
    }
  };

  // The server counts over the whole period, so these numbers are the same on
  // every level tab and line limit.
  const stats = useMemo(() => {
    const errors = summary?.errors ?? 0;
    const warnings = summary?.warnings ?? 0;
    return {
      total: summary?.total ?? 0,
      errors,
      warnings,
      info: summary?.info ?? 0,
      categories: summary?.categories ?? [],
    };
  }, [summary]);

  // The period the counts and list cover, as the server applied it.
  const periodLabel = formatLogPeriod(summary?.hours ?? periodHours);
  const nextLineStep = LINE_STEPS.find((n) => n > lineCount);

  // Helper to extract terminal commands from remedy lines
  const parseRemedyLine = (remedy: string) => {
    // Check if the remedy references a command like `softwareupdate --install-rosetta` or `cupsctl ...`
    const commandRegex = /(?:running:\s*|run:\s*|command:\s*)([a-zA-Z0-9_\-\.\/]+(?:\s+[a-zA-Z0-9_\-\.\/=]+)+)/i;
    const match = remedy.match(commandRegex);
    if (match && match[1]) {
      const cmd = match[1].trim();
      const prefix = remedy.substring(0, match.index! + match[0].indexOf(cmd));
      return {
        prefix,
        command: cmd,
      };
    }
    return { prefix: remedy, command: null };
  };

  // What the list holds: "Newest 100 rows · 5,527 of 12,648 lines".
  const noun = (n: number) => (shown.filtering ? (n === 1 ? 'match' : 'matches') : n === 1 ? 'line' : 'lines');
  const folded = rows.length < entriesShown; // repeats fold into fewer rows
  const listSentence =
    matched === 0
      ? `No ${shown.filtering ? 'matches' : 'lines'}${scopeText} in the last ${periodLabel}`
      : rows.length < matchedRows
        ? folded
          ? `Newest ${rows.length.toLocaleString()} rows · ${entriesShown.toLocaleString()} of ${matched.toLocaleString()} ${noun(matched)}`
          : `Newest ${entriesShown.toLocaleString()} of ${matched.toLocaleString()} ${noun(matched)}`
        : `${matched === 1 ? '1' : `All ${matched.toLocaleString()}`} ${noun(matched)}` +
          (folded ? ` in ${rows.length.toLocaleString()} rows` : '');

  const levelOptions = [
    { key: 'all', label: LEVEL_LABELS.all, count: stats.total, dot: '' },
    { key: 'error', label: LEVEL_LABELS.error, count: stats.errors, dot: SERIES_DOT.errors },
    { key: 'warn', label: LEVEL_LABELS.warn, count: stats.warnings, dot: SERIES_DOT.warnings },
    { key: 'info', label: LEVEL_LABELS.info, count: stats.info, dot: SERIES_DOT.other },
  ];

  // The three most frequent causes (the server sorts them), plus the one
  // filtered on if it has dropped out of them, so it can always be cleared.
  const topCauses = stats.categories.slice(0, TOP_CAUSES);
  const activeCause = stats.categories.find((c) => c.code === causeFilter);
  if (activeCause && !topCauses.includes(activeCause)) topCauses.push(activeCause);
  const topHeading =
    stats.categories.length >= TOP_CAUSES ? `Top ${TOP_CAUSES} causes` : stats.categories.length === 1 ? 'Top cause' : `Top ${stats.categories.length} causes`;

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="p-4 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-xl text-red-700 dark:text-red-300 flex items-center gap-3"
        >
          <XCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="text-xs">{error}</span>
        </div>
      )}

      <div className={tableCardClass}>
        <TableToolbar
          growSearch
          filters={
            <>
              {/* Period first: it sets the scope for the counts and the list. */}
              <label htmlFor="logs-period" className="sr-only">
                Period
              </label>
              <Select id="logs-period" value={periodHours} onChange={(e) => changePeriod(Number(e.target.value))}>
                {LOG_PERIOD_OPTIONS.map((h) => (
                  <option key={h} value={h}>
                    Last {formatLogPeriod(h)}
                  </option>
                ))}
              </Select>
            </>
          }
          search={
            <SearchField
              id="logs-search-input"
              label="Search logs"
              value={searchQuery}
              onChange={setSearchQuery}
              maxLength={MAX_SEARCH_LENGTH}
              placeholder="Search messages, printers, causes…"
              grow
            />
          }
          actions={
            <>
              {/* How the list is laid out: a quiet switch, not a second filter. */}
              <div role="tablist" aria-label="List as" className="flex items-center gap-4 px-1">
                {VIEW_OPTIONS.map((o) => {
                  const selected = (summaryView ? 'summary' : 'timeline') === o.key;
                  return (
                    <button
                      key={o.key}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => {
                        setSummaryView(o.key === 'summary');
                        setLineCount(LINE_STEPS[0]);
                      }}
                      className={`h-9 text-sm font-semibold border-b-2 cursor-pointer transition-colors ${
                        selected
                          ? 'border-slate-900 text-slate-900 dark:border-white dark:text-white'
                          : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                      }`}
                    >
                      {o.label}
                    </button>
                  );
                })}
              </div>
              {!autoRefresh && (
                <button type="button" onClick={() => fetchLogs()} disabled={loading} className={`${quietButtonClass} ${quietText}`}>
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
              )}
              {reading ? (
                <button
                  type="button"
                  onClick={catchUp}
                  title="Live holds the list still while a row is open or you've scrolled down. Click to close the rows and show the newest."
                  className={`${quietButtonClass} ${quietText}`}
                >
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                  <span>{pendingNew > 0 ? `Paused · ${pendingNew.toLocaleString()} new` : 'Paused while reading'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  aria-pressed={autoRefresh}
                  onClick={() => setAutoRefresh((on) => !on)}
                  title={autoRefresh ? 'Updating every 5 seconds. Click to pause.' : 'Paused. Click to update every 5 seconds.'}
                  className={`${quietButtonClass} ${autoRefresh ? 'text-brand-700 dark:text-brand-400' : quietText}`}
                >
                  <span className="relative flex h-2 w-2" aria-hidden="true">
                    {autoRefresh && (
                      <span className="absolute inline-flex h-full w-full rounded-full bg-brand-400 opacity-75 animate-ping" />
                    )}
                    <span className={`relative inline-flex h-2 w-2 rounded-full ${autoRefresh ? 'bg-brand-500' : 'bg-slate-400'}`} />
                  </span>
                  <span>{autoRefresh ? 'Live' : 'Paused'}</span>
                </button>
              )}
            </>
          }
        />

        {/* Overview: the level filter and what the page is narrowed to, the
            chart those levels colour, and the top causes beside it. */}
        <div className="flex flex-col lg:flex-row gap-4 lg:gap-8 px-4 pt-3 pb-3 border-b border-slate-200 dark:border-slate-700">
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-1 -ml-2">
              <div role="group" aria-label="Log level" className="flex flex-wrap items-center gap-1">
                {levelOptions.map((o) => {
                  const selected = levelFilter === o.key;
                  return (
                    <button
                      key={o.key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setLevelFilter(o.key);
                        setLineCount(LINE_STEPS[0]);
                      }}
                      className={`inline-flex items-center gap-1.5 h-8 px-2 rounded-md text-sm font-semibold border cursor-pointer transition-colors ${
                        selected
                          ? 'border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white'
                          : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                      }`}
                    >
                      {o.dot && <span className={`h-2 w-2 rounded-full ${o.dot}`} aria-hidden="true" />}
                      <span>{o.label}</span>
                      <span className="font-normal tabular-nums text-slate-500 dark:text-slate-400">
                        {summary ? o.count.toLocaleString() : '–'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* The queue, job or time the page is narrowed to; each chip widens it again. */}
              {(printerFilter || jobFilter || range) && (
                <>
                  <span className="mx-2 h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                  <span className="sr-only">Showing only</span>
                  {printerFilter && (
                    <ScopeChip
                      label={`Printer ${printerFilter}`}
                      clearLabel="Show logs of every printer"
                      onClear={() => narrowTo('', '')}
                    />
                  )}
                  {jobFilter && (
                    <ScopeChip
                      label={`Job #${jobFilter}`}
                      clearLabel={printerFilter ? `Show every job on ${printerFilter}` : 'Show logs of every job'}
                      onClear={() => narrowTo(printerFilter, '')}
                    />
                  )}
                  {range && (
                    <ScopeChip
                      label={formatRange(range.from, range.to)}
                      clearLabel={`Show the whole of the last ${periodLabel}`}
                      onClear={() => {
                        setRange(null);
                        setLineCount(LINE_STEPS[0]);
                      }}
                    />
                  )}
                </>
              )}
            </div>

            {volume && (
              <LogVolumeChart
                // New bars after a zoom or a new period: start without a hover.
                key={`${volume.start}/${volume.step_seconds}`}
                volume={volume}
                onPick={(from, to) => {
                  setRange({ from, to });
                  setLineCount(LINE_STEPS[0]);
                }}
              />
            )}
          </div>

          {/* The most frequent diagnosed causes; each one filters the list.
              The rest are on their rows below, and search finds them by name. */}
          {topCauses.length > 0 && (
            <div className="lg:w-80 shrink-0">
              <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">{topHeading}</h3>
              <ul>
                {topCauses.map((cat) => {
                  const isActive = causeFilter === cat.code;
                  return (
                    <li key={cat.code} className="border-b border-slate-100 dark:border-slate-700/60 last:border-b-0">
                      <button
                        type="button"
                        aria-pressed={isActive}
                        title={isActive ? 'Show every cause again' : 'Show only this cause'}
                        onClick={() => {
                          setCauseFilter(isActive ? '' : cat.code);
                          setLineCount(LINE_STEPS[0]);
                        }}
                        className={`w-[calc(100%+1rem)] flex items-start gap-2 px-2 -mx-2 py-1.5 rounded-md text-sm leading-5 text-left cursor-pointer transition-colors ${
                          isActive
                            ? 'bg-slate-100 dark:bg-slate-700 font-semibold text-slate-900 dark:text-white'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50'
                        }`}
                      >
                        {/* Coloured by the level CUPS logged its lines at, like the
                            level filter and the chart, so the counts agree. */}
                        <span className={`h-2 w-2 mt-1.5 rounded-full shrink-0 ${CAUSE_LEVEL[cat.level].dot}`} aria-hidden="true" />
                        <span className="sr-only">{CAUSE_LEVEL[cat.level].label}</span>
                        {/* A long name wraps rather than losing words; the dot, count
                            and × stay on its first line. */}
                        <span className="flex-1 min-w-0 break-words">{cat.title}</span>
                        <span className="shrink-0 font-normal tabular-nums text-slate-500 dark:text-slate-400">
                          {cat.count.toLocaleString()}
                        </span>
                        {isActive && (
                          <X className="h-3.5 w-3.5 mt-[3px] shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* What the list holds, where it comes from, and the actions on it */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
          <span aria-live="polite" className="mr-auto">
            {summary && listSentence}
            {summary?.truncated && ' (the log is too large to read in full, so the counts may be higher)'}
            {/* Hidden noise stays one click from coming back. */}
            {hiddenKinds.length > 0 && (
              <>
                {` · ${hiddenKinds.length} kind${hiddenKinds.length === 1 ? '' : 's'} hidden`}
                {hiddenCount > 0 && ` (${hiddenCount.toLocaleString()} lines)`}
                {' · '}
                <button
                  type="button"
                  onClick={() => changeHidden([])}
                  style={{ fontFamily: 'inherit' }}
                  className="font-medium text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                >
                  Show
                </button>
              </>
            )}
          </span>
          {/* How much CUPS writes to the log, and where to change it */}
          {logLevel && (
            <p className="text-slate-500 dark:text-slate-400">
              {`${LOG_LEVEL_LABEL}: ${formatLogLevel(logLevel)}`}
              {onOpenServerSettings && (
                <>
                  {' · '}
                  <button
                    type="button"
                    onClick={onOpenServerSettings}
                    aria-label={`Change the ${LOG_LEVEL_LABEL} in CUPS Settings`}
                    // index.css gives buttons the display font outside any layer, which
                    // beats utility classes; this link should read as part of the sentence.
                    style={{ fontFamily: 'inherit' }}
                    className="font-medium text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                  >
                    Change
                  </button>
                </>
              )}
            </p>
          )}
          <span className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
          <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleDownload}
            disabled={matched === 0 || downloading}
            title="Save the matching log lines (the newest 10,000 at most) as a text file, with the CUPS and macOS versions and the filters chosen"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Download className={`h-3.5 w-3.5 ${downloading ? 'animate-pulse' : ''}`} aria-hidden="true" />
            <span>{downloading ? 'Preparing…' : 'Download'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            disabled={rows.length === 0 || copying}
            title="Copy the log lines these filters cover, as CUPS wrote them, one per line (the newest 10,000 at most)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {copyNote?.ok ? (
              <Check className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" aria-hidden="true" />
            ) : (
              !copyNote && <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {/* Always on the page, so screen readers announce what Copy did. */}
            <span
              aria-live="polite"
              className={copyNote ? (copyNote.ok ? 'text-brand-600 dark:text-brand-400' : 'text-red-600 dark:text-red-400') : ''}
            >
              {copyNote ? copyNote.text : copying ? 'Copying…' : 'Copy lines'}
            </span>
          </button>
          </div>
        </div>
        <div className="hidden md:grid md:grid-cols-[148px_84px_1fr_auto] gap-3 py-2.5 px-4 bg-slate-50 dark:bg-slate-900/60 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider border-b border-slate-200 dark:border-slate-700">
          {/* Lined up with the time, past the rows' expand arrows. */}
          <span className="pl-6">Timestamp</span>
          <span>Level</span>
          <span>Event &amp; Queue</span>
          <span className="text-right">Diagnostics</span>
        </div>

        <div ref={listRef} className="divide-y divide-slate-200 dark:divide-slate-700">
          {rows.length === 0 ? (
            <div className="p-12 text-center text-slate-500 dark:text-slate-400">
              {/* Nothing at all for this job or printer: say why, and what CUPS says now. */}
              {(jobFilter || printerFilter) && !shown.filtering && summary && summary.total === 0 ? (
                <NothingLogged
                  scope={jobFilter ? `job #${jobFilter}` : printerFilter}
                  periodLabel={periodLabel}
                  live={liveStatus?.(printerFilter, jobFilter) ?? null}
                  quiet={QUIET_LOG_LEVELS.includes(logLevel)}
                  onOpenServerSettings={onOpenServerSettings}
                />
              ) : !shown.filtering && (shown.level === 'error' || shown.level === 'warn') ? (
                <>
                  <CheckCircle2 className="h-10 w-10 mx-auto text-brand-500 mb-2" aria-hidden="true" />
                  <p className="font-semibold text-sm text-slate-800 dark:text-slate-200">
                    No {shown.level === 'error' ? 'Errors' : 'Warnings'}
                  </p>
                  <p className="text-xs mt-1 text-slate-500 dark:text-slate-400">
                    Nothing in the last {periodLabel}.
                  </p>
                </>
              ) : (
                <>
                  <Info className="h-8 w-8 mx-auto text-slate-400 mb-2" aria-hidden="true" />
                  <p className="font-medium text-sm text-slate-900 dark:text-white">
                    No log entries{scopeText} in the last {periodLabel} match your filter
                  </p>
                  <p className="text-xs mt-1">Try a longer period, another level, or clearing the search.</p>
                </>
              )}
            </div>
          ) : (
            rows.map(({ id, entry, count, first_raw_date: firstRawDate, printers = [], printer_count: printerCount = 0, job_count: jobCount = 0, bursts = 0, pattern, kind }, idx) => {
              const hasDiag = !!entry.diagnostic;
              const isExpanded = !!expandedDiagnostics[id];
              const detailsOpen = !!openDetails[id];
              const tone = diagTone(entry.level);

              let badgeColor = 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300';
              let icon = <Info className="h-3.5 w-3.5 text-brand-600 shrink-0" />;
              if (entry.level === 'error') {
                badgeColor = 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300';
                icon = <XCircle className="h-3.5 w-3.5 text-red-500 shrink-0" />;
              } else if (entry.level === 'warn' || entry.level === 'warning') {
                badgeColor = 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300';
                icon = <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />;
              } else if (entry.level === 'info') {
                badgeColor = 'bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-300';
                icon = <Info className="h-3.5 w-3.5 text-brand-600 shrink-0" />;
              } else if (entry.level === 'debug') {
                badgeColor = 'bg-slate-100 text-slate-600 dark:bg-slate-700/70 dark:text-slate-400';
                icon = <Info className="h-3.5 w-3.5 text-slate-400 shrink-0" />;
              }

              const stamp = splitLogTimestamp(entry.raw_date || '');
              const repeated = count > 1;
              const oldestStamp = repeated ? splitLogTimestamp(firstRawDate || '') : null;
              // A heading where the day changes, as Slack does, so rows needn't repeat it.
              const day = summaryView ? '' : (stamp?.date ?? '');
              const dayHeading = day && day !== (idx > 0 ? splitLogTimestamp(rows[idx - 1].entry.raw_date || '')?.date : '');
              const repeatTitle = summaryView
                ? `Logged ${count} times${bursts > 1 ? ` in ${bursts} bursts` : ''}, from ${firstRawDate} to ${entry.raw_date}`
                : `Logged ${count} times in a row, from ${firstRawDate} to ${entry.raw_date}`;

              return (
                <React.Fragment key={id}>
                {dayHeading && (
                  <h3 className="px-4 py-1.5 bg-slate-100 dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {day}
                  </h3>
                )}
                <div
                  className={`transition-colors ${
                    repeated ? 'bg-slate-50 dark:bg-slate-900/40' : ''
                  } ${
                    hasDiag ? tone.border : ''
                  }`}
                >
                  {/* The line itself. A click anywhere on it, other than on its
                      buttons or when selecting text, opens its details. */}
                  <div
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('button, a')) return;
                      if (window.getSelection()?.toString()) return;
                      toggleDetails(id);
                    }}
                    // group: the arrow and the "Details" hint react to hovering the line.
                    className="group py-3 px-4 flex flex-col md:grid md:grid-cols-[148px_84px_1fr_auto] md:items-start gap-2.5 md:gap-3 text-xs font-mono cursor-pointer transition-colors hover:bg-slate-100 dark:hover:bg-slate-700/50"
                  >
                    <div
                      className="flex items-start gap-2 text-slate-500 dark:text-slate-400 shrink-0 select-none"
                      title={repeated ? repeatTitle : entry.raw_date}
                    >
                      <button
                        type="button"
                        aria-expanded={detailsOpen}
                        onClick={() => toggleDetails(id)}
                        aria-label={detailsOpen ? 'Hide details' : 'Show details'}
                        title={repeated ? 'Which printers and jobs, the lines themselves, and what came just before' : 'What came just before this line'}
                        className="shrink-0 -ml-1 rounded text-slate-600 group-hover:text-slate-900 hover:bg-slate-200 dark:text-slate-300 dark:group-hover:text-white dark:hover:bg-slate-600 cursor-pointer transition-colors"
                      >
                        <ChevronRight className={`h-4 w-4 transition-transform ${detailsOpen ? 'rotate-90' : ''}`} aria-hidden="true" />
                      </button>
                      <span className="shrink-0 mt-0.5" aria-hidden="true">{icon}</span>
                      {stamp ? (
                        // Time first: it is what changes from row to row. On
                        // narrow screens the two sit on one line.
                        <span className="flex flex-row md:flex-col gap-x-2 gap-y-0.5 whitespace-nowrap">
                          <span className="font-semibold text-slate-900 dark:text-white">{stamp.time}</span>
                          {/* A repeated row covers a span of time: say where it starts. */}
                          {repeated && (
                            <span className="font-sans whitespace-normal">
                              from {oldestStamp?.date && oldestStamp.date !== stamp.date ? `${oldestStamp.date} ` : ''}
                              {oldestStamp?.time ?? firstRawDate}
                            </span>
                          )}
                          {/* The timeline names the day above its rows; the summary isn't in time order. */}
                          {summaryView && <span>{stamp.date}</span>}
                        </span>
                      ) : (
                        <span className="truncate">{entry.raw_date}</span>
                      )}
                    </div>

                    <div className="flex flex-row md:flex-col items-start gap-1.5">
                      <span
                        className={`inline-block text-xs px-2 py-0.5 rounded-sm font-bold uppercase tracking-wider ${badgeColor}`}
                      >
                        {entry.level}
                      </span>
                      {repeated && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm font-sans text-xs font-bold bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 whitespace-nowrap"
                          title={repeatTitle}
                          aria-label={`Repeated ${count} times`}
                        >
                          <Repeat className="h-3 w-3" aria-hidden="true" />
                          {count.toLocaleString()}×
                        </span>
                      )}
                      {bursts > 1 && (
                        <span className="font-sans text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap" title={repeatTitle}>
                          {bursts} bursts
                        </span>
                      )}
                    </div>

                    <div className="flex items-start gap-2 flex-wrap min-w-0">
                      {printerCount > 1 ? (
                        // One request sent to many queues: name them on hover.
                        <span
                          className="text-xs px-2 py-0.5 rounded font-medium bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-600 shrink-0"
                          title={printerCount > printers.length ? `${printers.join(', ')}, and ${printerCount - printers.length} more` : printers.join(', ')}
                        >
                          {printerCount} printers
                        </span>
                      ) : entry.printer && (
                        <button
                          type="button"
                          onClick={() => narrowTo(entry.printer || '', '')}
                          title={`Show only the logs of printer ${entry.printer}`}
                          className="text-xs px-2 py-0.5 rounded font-medium bg-brand-50 hover:bg-brand-100 text-brand-700 dark:bg-brand-950/70 dark:hover:bg-brand-900/80 dark:text-brand-300 border border-brand-200 dark:border-brand-800 shrink-0 cursor-pointer transition-colors"
                        >
                          {entry.printer}
                        </button>
                      )}

                      {jobCount > 1 ? (
                        <span className="text-xs px-2 py-0.5 rounded font-medium bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                          {jobCount} jobs
                        </span>
                      ) : entry.job_id && (
                        <button
                          type="button"
                          onClick={() => narrowTo(printerFilter, entry.job_id || '')}
                          title={`Show only the logs of job #${entry.job_id}`}
                          className="text-xs px-2 py-0.5 rounded font-medium bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/80 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0 cursor-pointer transition-colors"
                        >
                          Job #{entry.job_id}
                        </button>
                      )}

                      <span className="text-slate-800 dark:text-slate-200 break-words flex-1 font-mono text-xs leading-relaxed">
                        {pattern ? <PatternText pattern={pattern} /> : entry.message}
                      </span>

                      {/* For a repeated line, say what there is to see behind it. */}
                      {repeated && (
                        <button
                          type="button"
                          onClick={() => toggleDetails(id)}
                          aria-expanded={detailsOpen}
                          className="basis-full text-left font-sans text-xs font-medium text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                        >
                          {detailsOpen ? 'Hide details' : `See all ${count.toLocaleString()} lines ›`}
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-start justify-end gap-1.5">
                      {hasDiag && (
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleDiagnostic(id)}
                          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer shrink-0 ${tone.chip}`}
                        >
                          <Wrench className="h-3 w-3" aria-hidden="true" />
                          <span>{entry.diagnostic?.title}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3 w-3 ml-0.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3 w-3 ml-0.5" aria-hidden="true" />
                          )}
                        </button>
                      )}
                      {/* Pointing at a line shows that it opens, as Datadog and Linear do. */}
                      <span
                        aria-hidden="true"
                        className="hidden md:group-hover:inline-flex items-center gap-0.5 px-1 py-1 font-sans text-xs font-medium text-slate-600 dark:text-slate-300"
                      >
                        {detailsOpen ? 'Hide' : 'Details'}
                        <ChevronRight className="h-3 w-3" aria-hidden="true" />
                      </span>
                    </div>
                  </div>

                  {detailsOpen && (
                    <LogRowDetails
                      filters={filters}
                      rowId={id}
                      count={count}
                      withPrinter={!printerFilter}
                      onPrinter={(p) => narrowTo(p, '')}
                      onJob={(j) => narrowTo(printerFilter, j)}
                      onHide={() => {
                        setOpenDetails((prev) => ({ ...prev, [id]: false }));
                        changeHidden([...hiddenKinds.filter((k) => k !== kind), kind].slice(-MAX_HIDDEN_KINDS));
                      }}
                    />
                  )}

                  {/* Expandable Diagnostic Remediation Box */}
                  {hasDiag && entry.diagnostic && isExpanded && (
                    <div
                      className={`mx-4 mb-3.5 p-3.5 rounded-md border ${tone.box}`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          {tone === DIAG_TONE.error ? (
                            <XCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
                          ) : tone === DIAG_TONE.warn ? (
                            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                          ) : (
                            <Info className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                          )}
                          <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                            Diagnostic Assessment: {entry.diagnostic.title}
                          </h4>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                            code: {entry.diagnostic.code}
                          </span>
                          {/* The line's level, as CUPS logged it */}
                          <span className={`text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded ${tone.badge}`}>
                            {entry.level}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs text-slate-700 dark:text-slate-300 mb-3 leading-relaxed">
                        {entry.diagnostic.explanation}
                      </p>

                      <div>
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-2">
                          Recommended Remediation Checklist:
                        </span>
                        <ul className="space-y-2">
                          {entry.diagnostic.remedies.map((remedy, rIdx) => {
                            const { prefix, command } = parseRemedyLine(remedy);
                            return (
                              <li
                                key={rIdx}
                                className="text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2.5"
                              >
                                <span
                                  className={`inline-block h-1.5 w-1.5 rounded-full mt-1.5 shrink-0 ${tone.bullet}`}
                                  aria-hidden="true"
                                />
                                <div className="flex-1">
                                  <span>{prefix}</span>
                                  {command && (
                                    <div className="mt-1 flex items-center gap-2">
                                      <code className="text-xs font-mono px-2 py-1 rounded bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5">
                                        <Terminal className="h-3 w-3 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                                        {command}
                                      </code>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyCommand(command)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                                        title="Copy command to clipboard"
                                      >
                                        {copiedCmd === command ? (
                                          <>
                                            <Check className="h-2.5 w-2.5 text-brand-600 dark:text-brand-400" aria-hidden="true" />
                                            <span>Copied</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                                            <span>Copy</span>
                                          </>
                                        )}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* The list is cut at the row limit; the counts above never are. */}
        {rows.length < matchedRows && (
          <div className="flex flex-wrap items-center justify-center gap-2 px-4 py-2.5 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500 dark:text-slate-400">
            {nextLineStep ? (
              <button
                type="button"
                onClick={() => setLineCount(nextLineStep)}
                disabled={loading}
                className="px-3 py-1 text-xs font-medium rounded-lg text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-50 cursor-pointer"
              >
                Show newest {Math.min(nextLineStep, matchedRows).toLocaleString()} rows
              </button>
            ) : (
              <span>Only the newest 1,000 rows can be listed: search or pick a level to narrow the list.</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * The page for a job or printer with nothing in the log. At CUPS's default
 * level a job that fails quietly logs nothing, so its live status and the
 * level are what explain the empty page.
 */
const NothingLogged: React.FC<{
  scope: string;
  periodLabel: string;
  live: LiveScopeStatus | null;
  quiet: boolean;
  onOpenServerSettings?: () => void;
}> = ({ scope, periodLabel, live, quiet, onOpenServerSettings }) => (
  <div className="max-w-xl mx-auto text-left space-y-3">
    <p className="flex items-center gap-2 font-medium text-sm text-slate-900 dark:text-white">
      <Info className="h-5 w-5 text-slate-400 shrink-0" aria-hidden="true" />
      CUPS logged nothing for {scope} in the last {periodLabel}
    </p>
    {live && (
      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-xs">
        <span className="font-semibold text-slate-700 dark:text-slate-200">What CUPS says now: </span>
        <span className="text-slate-700 dark:text-slate-300">
          {live.name} is <span className="font-semibold">{live.state}</span>
          {live.reason ? ` — ${live.reason}` : ''}
        </span>
      </div>
    )}
    {quiet ? (
      <p className="text-xs leading-relaxed">
        CUPS is recording errors and warnings only, so a job's ordinary progress, and many reasons it stops, aren't
        written to the log.{' '}
        {onOpenServerSettings ? (
          <>
            To see them,{' '}
            <button
              type="button"
              onClick={onOpenServerSettings}
              style={{ fontFamily: 'inherit' }}
              className="font-medium text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
            >
              switch the log level to Debug
            </button>
            , print again, then switch it back.
          </>
        ) : (
          'Switch the log level to Debug and print again to see them.'
        )}
      </p>
    ) : (
      <p className="text-xs">Try a longer period: CUPS may have logged it earlier.</p>
    )}
  </div>
);

/**
 * A row's pattern, with its placeholders ("‹printer›") muted, so the parts
 * that differ between its lines read as such.
 */
const PatternText: React.FC<{ pattern: string }> = ({ pattern }) => (
  <span title="The parts in grey differ from line to line: open the row to see them">
    {pattern.split(/(‹[^›]+›)/).map((part, i) =>
      part.startsWith('‹') ? (
        <span key={i} className="px-0.5 rounded bg-slate-200/70 text-slate-500 dark:bg-slate-700 dark:text-slate-400">
          {part.slice(1, -1)}
        </span>
      ) : (
        part
      ),
    )}
  </span>
);

/** A chip naming what the page is narrowed to, with a button to widen it. */
const ScopeChip: React.FC<{ label: string; clearLabel: string; onClear: () => void }> = ({
  label,
  clearLabel,
  onClear,
}) => (
  <span className="inline-flex items-center gap-1 h-8 pl-2.5 pr-1 rounded-md text-sm font-semibold text-slate-900 dark:text-white border border-slate-300 dark:border-slate-600">
    {label}
    <button
      type="button"
      onClick={onClear}
      aria-label={clearLabel}
      title={clearLabel}
      className="p-1 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-700 cursor-pointer"
    >
      <X className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  </span>
);
