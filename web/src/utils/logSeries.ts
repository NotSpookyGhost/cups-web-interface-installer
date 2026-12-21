// The log levels' colours, bottom up in the volume chart: errors sit on the
// baseline, where they're easiest to compare. Each is named in the level
// filter above the chart and in the tooltip, never by colour alone; the
// filter's and the causes' dots use the same classes.
export const LOG_SERIES = [
  { key: 'errors', label: 'Errors', className: 'bg-red-500 dark:bg-red-500' },
  { key: 'warnings', label: 'Warnings', className: 'bg-amber-400 dark:bg-amber-400' },
  { key: 'other', label: 'Other', className: 'bg-slate-300 dark:bg-slate-500' },
] as const;

export type LogSeriesKey = (typeof LOG_SERIES)[number]['key'];

/** A series' dot colour, by key. */
export const LOG_SERIES_DOT = Object.fromEntries(LOG_SERIES.map((s) => [s.key, s.className])) as Record<
  LogSeriesKey,
  string
>;
