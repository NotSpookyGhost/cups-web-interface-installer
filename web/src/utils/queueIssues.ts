import type { Printer } from '../types/cups';
import { formatAlert } from './format.ts';

/**
 * Something about a queue that needs the admin: a printer alert, a driver
 * that needs Rosetta 2 or is missing, a problem found in the logs, or a
 * paused queue. The Print queues box counts queues by kind, and its lines
 * filter the queue list to one kind.
 */
export interface QueueIssue {
  /** Same for every queue with this kind of issue. */
  key: string;
  /** Errors stop printing; they come first in the box. */
  severity: 'error' | 'warning' | 'paused' | 'info';
  /** Words after a count of queues: "3 out of paper", "1 paused". */
  phrase: (count: number) => string;
}

// Words for the alerts formatAlert names. Others use the alert's own label.
const ALERT_PHRASES: Record<string, string> = {
  'Paper out / tray empty': 'out of paper',
  'Paper jam': 'with a paper jam',
  'Low toner / ink': 'low on toner or ink',
  'Toner empty': 'out of toner',
  'Driver filter failed': 'with a failed driver filter',
  'Cover / door open': 'with a cover or door open',
  'Printer offline': 'offline',
};

/**
 * Alerts the list doesn't show under a queue's name: "paused" repeats the
 * Status column, and "none" says there is nothing to report.
 */
export function isShownAlert(alert: string): boolean {
  return alert !== 'paused' && alert !== 'none';
}

/** The kinds of issue a queue has, each kind once. */
export function queueIssues(printer: Printer): QueueIssue[] {
  const issues: QueueIssue[] = [];
  for (const alert of printer.alerts ?? []) {
    if (!isShownAlert(alert)) continue;
    const { label, severity } = formatAlert(alert);
    const words = ALERT_PHRASES[label] ?? `reporting ${label.toLowerCase()}`;
    issues.push({ key: `alert:${label}`, severity, phrase: (n) => `${n} ${words}` });
  }
  const arch = printer.arch_readiness;
  if (arch?.rosetta_required) {
    issues.push({ key: 'rosetta', severity: 'warning', phrase: (n) => `${n} ${n === 1 ? 'needs' : 'need'} Rosetta 2` });
  } else if (arch?.status === 'missing_binary') {
    issues.push({ key: 'missing-driver', severity: 'error', phrase: (n) => `${n} missing a driver program` });
  }
  if (printer.diagnostic) {
    const { code, title, severity } = printer.diagnostic;
    issues.push({ key: `diagnostic:${code}`, severity, phrase: (n) => `${n} with ${title.toLowerCase()}` });
  }
  if (printer.state === 'stopped') {
    issues.push({ key: 'paused', severity: 'paused', phrase: (n) => `${n} paused` });
  }
  // One entry per kind: two alerts can share a label.
  return issues.filter((issue, i) => issues.findIndex((other) => other.key === issue.key) === i);
}

/** One kind of issue across all queues, with how many queues have it. */
export interface IssueSummary {
  issue: QueueIssue;
  count: number;
}

/** Kinds of issue across the queues: errors first, then the most common. */
export function summarizeIssues(printers: Printer[]): { kinds: IssueSummary[]; queuesWithIssues: number } {
  const byKey = new Map<string, IssueSummary>();
  let queuesWithIssues = 0;
  for (const printer of printers) {
    const issues = queueIssues(printer);
    if (issues.length > 0) queuesWithIssues++;
    for (const issue of issues) {
      const entry = byKey.get(issue.key);
      if (entry) entry.count++;
      else byKey.set(issue.key, { issue, count: 1 });
    }
  }
  const kinds = [...byKey.values()].sort(
    (a, b) =>
      Number(b.issue.severity === 'error') - Number(a.issue.severity === 'error') ||
      b.count - a.count ||
      a.issue.key.localeCompare(b.issue.key)
  );
  return { kinds, queuesWithIssues };
}

/**
 * What the queue list is narrowed to from the Print queues box: one kind of
 * issue, or every queue with any issue.
 */
export interface IssueFilter {
  /** An issue key, or null for any issue. */
  key: string | null;
  /** Says what the list shows, after "queues": "out of paper", "with an issue". */
  description: string;
}

export function matchesIssueFilter(printer: Printer, filter: IssueFilter): boolean {
  const issues = queueIssues(printer);
  return filter.key === null ? issues.length > 0 : issues.some((issue) => issue.key === filter.key);
}
