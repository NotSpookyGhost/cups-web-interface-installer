import type { LogEntry, LogRow, LogsResponse, SystemStatus } from '../types/cups';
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

/**
 * A row as one line of text: its newest entry, and for a repeated row how
 * often and since when, and the queues it covers.
 */
export function formatLogRow(row: LogRow, withPrinter: boolean): string {
  const printers = row.printer_count ?? 0;
  const line = formatLogLine(row.entry, withPrinter && printers <= 1);
  if (row.count === 1) return line;
  const across = printers > 1 ? `, ${printers} printers` : '';
  return `${line} (x${row.count} since ${row.first_raw_date}${across})`;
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
  /** The stretch of time zoomed into, as the page names it, or empty. */
  range?: string;
  /** How many kinds of lines were hidden. */
  hiddenKinds?: number;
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
  if (status?.app_version) field('cups-webui', status.app_version);
  if (status?.cups_version) field('CUPS', status.cups_version);
  if (status?.os_version) field('macOS', status.os_version);
  if (data.log_level) field('Log level', formatLogLevel(data.log_level));
  field('Period', `Last ${formatLogPeriod(s.hours)} (from ${formatStamp(new Date(s.since))})`);
  if (scope.printer) field('Printer', scope.printer);
  if (scope.job) field('Job', `#${scope.job}`);
  if (scope.level) field('Level', scope.level);
  if (scope.search) field('Search', `"${scope.search}"`);
  if (scope.cause) field('Cause', scope.cause);
  if (scope.range) field('Time', scope.range);
  if (scope.hiddenKinds) {
    field('Hidden', `${scope.hiddenKinds} kind${scope.hiddenKinds === 1 ? '' : 's'} of line, ${(data.hidden ?? 0).toLocaleString()} lines`);
  }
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
