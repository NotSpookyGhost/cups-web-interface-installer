import type { LogEntry, LogsResponse, SystemStatus } from '../types/cups';
import { formatLogLevel, formatLogPeriod } from './format';

/**
 * One log line as text, as CUPS wrote it but with the level spelled out. The
 * message already carries "[Job N]"; the printer is added when asked, because
 * most job lines don't name it.
 */
export function formatLogLine(entry: LogEntry, withPrinter: boolean): string {
  const printer = withPrinter && entry.printer ? `[${entry.printer}] ` : '';
  return `[${entry.raw_date}] ${entry.level.toUpperCase().padEnd(5)} ${printer}${entry.message}`;
}

/** A row of the logs list: an entry, and how many times in a row it repeats. */
export interface LogRow {
  /** The newest of the repeats. */
  entry: LogEntry;
  /** 1 when the entry doesn't repeat. */
  count: number;
  /** The oldest of the repeats; the same as entry when count is 1. */
  oldest: LogEntry;
  /** The printers the repeats name, newest first, each once. */
  printers: string[];
}

/**
 * A message with the parts that change on every repeat taken out: cupsd's
 * connection number ("[Client 182]"), which counts up with each request, and
 * the queue in a request's address (to the next space: queue names can hold
 * brackets), so one request sent to every queue in turn reads as one message.
 */
function repeatKey(e: LogEntry): string {
  const message = e.message.replace(/\[Client \d+\]/g, '[Client]').replace(/\/printers\/\S+/g, '/printers/*');
  return `${e.level}\u0000${e.job_id ?? ''}\u0000${message}`;
}

/**
 * Folds runs of the same message (same level and job) into one row, so a
 * printer that reports "not responding" every few seconds, or one request
 * sent to every queue, takes one line. entries are newest first, as the page
 * lists them.
 */
export function collapseRepeats(entries: LogEntry[]): LogRow[] {
  const rows: LogRow[] = [];
  let lastKey = '';
  for (const entry of entries) {
    const k = repeatKey(entry);
    const last = rows[rows.length - 1];
    if (last && k === lastKey) {
      last.count++;
      last.oldest = entry;
      if (entry.printer && !last.printers.includes(entry.printer)) last.printers.push(entry.printer);
    } else {
      rows.push({ entry, count: 1, oldest: entry, printers: entry.printer ? [entry.printer] : [] });
      lastKey = k;
    }
  }
  return rows;
}

/** What the download covers, as chosen on the page. */
export interface LogExportScope {
  printer: string;
  job: string;
  /** The level tab's label, such as "Errors"; empty for all levels. */
  level: string;
  search: string;
  /** The root-cause chip's title, or empty. */
  cause: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-12-18 10:42:05 +11:00", in this browser's time zone. */
function formatStamp(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

/**
 * The text of a logs download: a header that says where the log came from and
 * what was chosen, so whoever reads it (a colleague, a vendor) needn't ask,
 * then the entries, oldest first as in the log file.
 */
export function buildLogExport(
  data: LogsResponse,
  scope: LogExportScope,
  status: SystemStatus | null,
  now: Date = new Date()
): string {
  const s = data.summary;
  const out: string[] = [];
  const field = (name: string, value: string) => out.push(`${`${name}:`.padEnd(14)}${value}`);

  out.push('CUPS error log export');
  field('Exported', formatStamp(now));
  if (status?.cups_version) field('CUPS', status.cups_version);
  if (status?.os_version) field('macOS', status.os_version);
  if (data.log_level) field('Log level', formatLogLevel(data.log_level));
  field('Period', `Last ${formatLogPeriod(s.hours)} (from ${formatStamp(new Date(s.since))})`);
  if (scope.printer) field('Printer', scope.printer);
  if (scope.job) field('Job', `#${scope.job}`);
  if (scope.level) field('Level', scope.level);
  if (scope.search) field('Search', `"${scope.search}"`);
  if (scope.cause) field('Cause', scope.cause);
  const listed = data.entries.length;
  field(
    'Entries',
    listed < data.matched
      ? `the newest ${listed.toLocaleString()} of ${data.matched.toLocaleString()}`
      : `${listed.toLocaleString()}`
  );
  if (s.log_starts_at) {
    field('Note', `the log starts ${formatStamp(new Date(s.log_starts_at))}; CUPS had removed anything older`);
  }
  if (s.truncated) {
    field('Note', 'the log was too large to read in full, so older entries may be missing');
  }

  if (s.categories.length > 0) {
    out.push('', 'Likely causes found:');
    for (const c of s.categories) {
      out.push(`  ${String(c.count).padStart(5)} x ${c.title} (${c.code})`);
    }
  }

  out.push('', '-'.repeat(72), '');
  for (const e of data.entries) {
    out.push(formatLogLine(e, !scope.printer));
    if (e.diagnostic) out.push(`    -> Likely cause: ${e.diagnostic.title} (${e.diagnostic.code})`);
  }
  out.push('');
  return out.join('\n');
}

/** "cups-log-Office-job12-20261218-1042.txt"; the printer is kept to safe characters. */
export function logExportFileName(scope: Pick<LogExportScope, 'printer' | 'job'>, now: Date = new Date()): string {
  const parts = ['cups-log'];
  if (scope.printer) parts.push(scope.printer.replace(/[^A-Za-z0-9_.-]/g, '_'));
  if (scope.job) parts.push(`job${scope.job}`);
  parts.push(`${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`);
  return `${parts.join('-')}.txt`;
}

/** Saves text as a file through the browser's download. */
export function downloadText(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before letting go of it.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
