import React, { useEffect, useState } from 'react';
import { apiClient, type LogsQuery } from '../api/client';
import type { LogRowDetail, LogValueCount } from '../types/cups';
import { formatLogLine, formatLogRow } from '../utils/logExport';
import { Check, Copy, EyeOff } from 'lucide-react';

interface LogRowDetailsProps {
  /** The list's filters, which decide what the row holds. */
  filters: LogsQuery;
  rowId: string;
  /** The row's count in the list: when it grows, the details are read again. */
  count: number;
  /** Add the printer to copied lines: the list isn't narrowed to one. */
  withPrinter: boolean;
  onPrinter: (printer: string) => void;
  onJob: (job: string) => void;
  /** Hides every line of this row's kind, to clear noise out of the way. */
  onHide: () => void;
}

/**
 * What is behind one row of the logs list: the printers and jobs it covers,
 * its own lines, and the log lines just before it, which often show what set
 * it off.
 */
export const LogRowDetails: React.FC<LogRowDetailsProps> = ({ filters, rowId, count, withPrinter, onPrinter, onJob, onHide }) => {
  const [detail, setDetail] = useState<LogRowDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    apiClient
      .getLogs({ ...filters, lines: 1, group: true, row: rowId })
      .then((res) => {
        if (!current) return;
        setDetail(res.detail ?? null);
        setError(null);
      })
      .catch((err: any) => {
        if (current) setError(err?.message || 'Failed to read the details');
      });
    return () => {
      current = false;
    };
  }, [filters, rowId, count]);

  const repeated = (detail?.count ?? count) > 1;
  return (
    <div className="mx-4 mb-3.5 p-3.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 space-y-3 text-xs">
      {error ? (
        <p role="alert" className="text-red-700 dark:text-red-300">
          {error}
        </p>
      ) : !detail ? (
        <p className="text-slate-500 dark:text-slate-400">Reading the log…</p>
      ) : (
        <>
          <div className="flex justify-end -mb-2">
            <button
              type="button"
              onClick={onHide}
              title="Leave lines like this out of the list and the chart until you show them again. The counts above still include them."
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer transition-colors"
            >
              <EyeOff className="h-3 w-3" aria-hidden="true" />
              Hide lines like this
            </button>
          </div>
          {repeated && detail.printer_count > 0 && (
            <ValueList label="Printers" values={detail.printers} total={detail.printer_count} onPick={onPrinter} describe={(v) => v} />
          )}
          {repeated && detail.job_count > 0 && (
            <ValueList label="Jobs" values={detail.jobs} total={detail.job_count} onPick={onJob} describe={(v) => `#${v}`} />
          )}
          {repeated && (
            <LineBox
              title={detail.omitted ? `First and last ${detail.lines.length / 2} of ${detail.count.toLocaleString()} lines` : `All ${detail.count} lines`}
              lines={withOmitted(
                detail.lines.map((e) => formatLogLine(e, withPrinter)),
                detail.omitted ?? 0,
              )}
              // The box shows a few; Copy reads and copies all of them.
              copyAll={
                detail.omitted
                  ? {
                      count: detail.count,
                      read: async () => {
                        const res = await apiClient.getLogs({ ...filters, lines: 1, group: true, row: rowId, allLines: true });
                        const all = res.detail;
                        if (!all) throw new Error('That row is no longer in the log');
                        return withOmitted(
                          all.lines.map((e) => formatLogLine(e, withPrinter)),
                          all.omitted ?? 0,
                        );
                      },
                    }
                  : undefined
              }
            />
          )}
          <LineBox
            title={`Just before${repeated ? ' the first one' : ''} (all levels and printers)`}
            lines={detail.before.map((r) => formatLogRow(r, true))}
            empty="Nothing earlier in the log."
          />
        </>
      )}
    </div>
  );
};

const ValueList: React.FC<{
  label: string;
  values: LogValueCount[];
  total: number;
  onPick: (value: string) => void;
  describe: (value: string) => string;
}> = ({ label, values, total, onPick, describe }) => (
  <div className="flex flex-wrap items-center gap-1.5">
    <span className="font-semibold text-slate-600 dark:text-slate-300 mr-1">
      {label} ({total.toLocaleString()})
    </span>
    {values.map((v) => (
      <button
        key={v.value}
        type="button"
        onClick={() => onPick(v.value)}
        title={`Show only the logs of ${label === 'Jobs' ? 'job' : 'printer'} ${describe(v.value)}`}
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-slate-200 cursor-pointer transition-colors"
      >
        {describe(v.value)}
        <span className="text-slate-500 dark:text-slate-400 tabular-nums">{v.count.toLocaleString()}</span>
      </button>
    ))}
    {total > values.length && (
      <span className="text-slate-500 dark:text-slate-400">and {(total - values.length).toLocaleString()} more</span>
    )}
  </div>
);

/** Marks the omitted lines, which sit between the oldest half and the newest half. */
function withOmitted(lines: string[], omitted: number): string[] {
  if (omitted <= 0) return lines;
  const half = lines.length / 2;
  return [...lines.slice(0, half), `… ${omitted.toLocaleString()} more lines …`, ...lines.slice(half)];
}

const LineBox: React.FC<{
  title: string;
  lines: string[];
  empty?: string;
  /** When the box shows only some lines: how many there are, and how to read them all. */
  copyAll?: { count: number; read: () => Promise<string[]> };
}> = ({ title, lines, empty, copyAll }) => {
  const [state, setState] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle');

  const copy = async () => {
    setState('copying');
    try {
      const text = (copyAll ? await copyAll.read() : lines).join('\n');
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
    setTimeout(() => setState('idle'), 2000);
  };

  const label =
    state === 'copying'
      ? 'Copying…'
      : state === 'copied'
        ? 'Copied'
        : state === 'failed'
          ? "Couldn't copy"
          : copyAll
            ? `Copy all ${copyAll.count.toLocaleString()}`
            : 'Copy';

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="font-semibold text-slate-600 dark:text-slate-300">{title}</span>
        {lines.length > 0 && (
          <button
            type="button"
            onClick={copy}
            disabled={state === 'copying'}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer transition-colors"
          >
            {state === 'copied' ? <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
            <span aria-live="polite">{label}</span>
          </button>
        )}
      </div>
      {lines.length === 0 ? (
        <p className="text-slate-500 dark:text-slate-400">{empty}</p>
      ) : (
        <pre className="max-h-64 overflow-auto p-2 rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre">
          {lines.join('\n')}
        </pre>
      )}
    </div>
  );
};
