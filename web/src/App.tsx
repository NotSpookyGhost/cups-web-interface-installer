import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from './api/client';
import type { Printer, Job, SystemStatus } from './types/cups';
import { Navbar } from './components/Navbar';
import { PrinterTable } from './components/PrinterTable';
import { JobQueueTable } from './components/JobQueueTable';
import { StuckJobsBanner } from './components/StuckJobsBanner';
import { QueueDefaultsPage } from './components/QueueDefaultsPage';
import { PrinterConfigModal, type ConfigModalTab } from './components/PrinterConfigModal';
import { DeletePrinterModal } from './components/DeletePrinterModal';
import { BulkDefaultsModal, type BulkDefaultsOutcome } from './components/BulkDefaultsModal';
import { DuplicatePrinterModal } from './components/DuplicatePrinterModal';
import { FleetAuditModal } from './components/FleetAuditModal';
import { AddPrinterModal } from './components/AddPrinterModal';
import { ServerSettingsModal } from './components/ServerSettingsModal';
import { LogsViewer } from './components/LogsViewer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { logPeriodCovering } from './utils/format';
import { shownName } from './utils/queueName';
import { summarizeIssues, type IssueFilter } from './utils/queueIssues';
import {
  Printer as PrinterIcon,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Pause,
} from 'lucide-react';

export function App() {
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [activeJobs, setActiveJobs] = useState<Job[]>([]);
  const [completedJobs, setCompletedJobs] = useState<Job[]>([]);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Top-level navigation tab: 'printers' | 'jobs' | 'logs'
  const [activeTab, setActiveTab] = useState<'printers' | 'jobs' | 'logs'>('printers');
  // What a printer's or job's "View Logs" narrowed the Logs page to. Each
  // opening gets a new key, so the page starts again from it.
  const [logsScope, setLogsScope] = useState<{ printer?: string; job?: string; minPeriodHours?: number }>({});
  const [logsScopeKey, setLogsScopeKey] = useState(0);
  // What a line of the Print queues box narrowed the queue list to.
  const [issueFilter, setIssueFilter] = useState<IssueFilter | null>(null);

  // The tabs open the Logs page on every printer.
  const selectTab = (next: 'printers' | 'jobs' | 'logs') => {
    if (next === 'logs' && (logsScope.printer || logsScope.job)) {
      setLogsScope({});
      setLogsScopeKey((k) => k + 1);
    }
    setActiveTab(next);
  };

  const openLogs = (scope: { printer?: string; job?: string; minPeriodHours?: number }) => {
    setLogsScope(scope);
    setLogsScopeKey((k) => k + 1);
    setActiveTab('logs');
    document.getElementById('tab-logs')?.focus();
  };

  const [defaultsPrinter, setDefaultsPrinter] = useState<Printer | null>(null);
  const queueScroll = useRef(0);
  const openDefaults = (printer: Printer) => {
    queueScroll.current = window.scrollY;
    setActiveTab('printers');
    setDefaultsPrinter(printer);
  };
  const closeDefaults = (printer: Printer) => {
    setDefaultsPrinter(null);
    requestAnimationFrame(() => {
      window.scrollTo(0, queueScroll.current);
      (document.getElementById(`queue-actions-${encodeURIComponent(printer.name)}`)
        ?? document.getElementById('tab-printers'))?.focus({ preventScroll: true });
    });
  };

  // Modal states for PPD configuration & Rosetta 2 audit
  const [configModalPrinter, setConfigModalPrinter] = useState<Printer | null>(null);
  const [configModalTab, setConfigModalTab] = useState<ConfigModalTab>('details');
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [isFleetAuditOpen, setIsFleetAuditOpen] = useState(false);

  // Phase 4 modals: Add Printer & Server Settings
  const [isAddPrinterOpen, setIsAddPrinterOpen] = useState(false);
  const [isServerSettingsOpen, setIsServerSettingsOpen] = useState(false);
  // Which setting to focus when the dialog opens from a link, such as the Logs page's.
  const [serverSettingsFocus, setServerSettingsFocus] = useState<'log_level' | undefined>(undefined);

  // Delete printer modal state
  const [deleteModalPrinter, setDeleteModalPrinter] = useState<Printer | null>(null);
  // The queue being duplicated stays set after the dialog closes, so it can
  // animate out; each opening gets a new key, so it starts fresh.
  const [duplicateModalPrinter, setDuplicateModalPrinter] = useState<Printer | null>(null);
  const [isDuplicateOpen, setIsDuplicateOpen] = useState(false);
  const [duplicateSession, setDuplicateSession] = useState(0);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteSession, setDeleteSession] = useState(0);
  const [selectedQueues, setSelectedQueues] = useState<Set<string>>(new Set());
  const [bulkTargets, setBulkTargets] = useState<Printer[]>([]);
  const [bulkSession, setBulkSession] = useState(0);
  const [bulkOpen, setBulkOpen] = useState(false);
  const openBulkDefaults = (targets: Printer[]) => {
    setBulkTargets(targets);
    setBulkSession(n => n + 1);
    setBulkOpen(true);
  };

  // Dark mode (defaults to light mode)
  // Follow the system appearance until the user picks a theme with the toggle.
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const stored = localStorage.getItem('theme');
    if (stored === 'dark' || stored === 'light') {
      return stored === 'dark';
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const toggleDarkMode = () => {
    const next = !darkMode;
    localStorage.setItem('theme', next ? 'dark' : 'light');
    setDarkMode(next);
  };

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 3500);
  };

  const fetchData = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    try {
      const [sysStatus, prs, actJobs, compJobs] = await Promise.all([
        api.getSystemStatus(),
        api.getPrinters(),
        api.getJobs('active'),
        api.getJobs('completed'),
      ]);
      setStatus(sysStatus);
      const sortedPrs = [...prs].sort((a, b) =>
        shownName(a).localeCompare(shownName(b), undefined, { sensitivity: 'base' }) ||
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      );
      setPrinters(sortedPrs);
      setSelectedQueues(previous => new Set(sortedPrs.filter(p => previous.has(p.name) && !p.is_class).map(p => p.name)));
      setActiveJobs(actJobs);
      setCompletedJobs(compJobs);
      setError(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to communicate with CUPS backend';
      setError(msg);
    } finally {
      if (isInitial) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData(true);

    // Real-time updates via Server-Sent Events (SSE)
    const unsubscribe = api.subscribeEvents((event) => {
      if (event.type === 'job_update' || event.type === 'printer_update') {
        fetchData(false);
      }
    });

    // 5-second polling fallback
    const interval = setInterval(() => {
      fetchData(false);
    }, 5000);

    return () => {
      unsubscribe();
      clearInterval(interval);
    };
  }, [fetchData]);

  // Printer Actions
  const handlePausePrinter = async (name: string) => {
    try {
      await api.pausePrinter(name);
      showToast(`Printer "${name}" paused`);
      await fetchData(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to pause printer';
      showToast(msg, 'error');
    }
  };

  const handleResumePrinter = async (name: string) => {
    try {
      await api.resumePrinter(name);
      showToast(`Printer "${name}" resumed`);
      await fetchData(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to resume printer';
      showToast(msg, 'error');
    }
  };

  const handleSetDefaultPrinter = async (name: string) => {
    // Optimistically update printer state immediately
    setPrinters((prev) =>
      prev
        .map((p) => ({
          ...p,
          is_default: p.name === name,
        }))
        .sort((a, b) => shownName(a).localeCompare(shownName(b), undefined, { sensitivity: 'base' }) ||
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    );
    try {
      await api.setDefaultPrinter(name);
      showToast(`Printer "${name}" set as default`);
      await fetchData(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to set default printer';
      showToast(msg, 'error');
      await fetchData(false);
    }
  };

  const handlePurgePrinter = async (name: string) => {
    try {
      await api.purgePrinter(name);
      showToast(`Queue "${name}" purged`);
      await fetchData(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to purge queue';
      showToast(msg, 'error');
    }
  };

  const handleBulkFinished = async ({ set, complete }: BulkDefaultsOutcome) => {
    if (complete && set.length) showToast(`Queue defaults verified on ${set.length} ${set.length === 1 ? 'queue' : 'queues'}`);
    await fetchData(false);
  };

  const handleDeletePrinter = async (name: string) => {
    try {
      await api.deletePrinter(name);
      showToast(`Printer queue "${name}" deleted`);
      await fetchData(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete printer queue';
      showToast(msg, 'error');
      throw err;
    }
  };

  // Job Actions
  const handleCancelJob = async (id: string) => {
    try {
      await api.cancelJob(id);
      showToast(`Print job #${id} cancelled`);
      await fetchData(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to cancel job';
      showToast(msg, 'error');
    }
  };

  const handleHoldJob = async (id: string) => {
    try {
      await api.holdJob(id);
      showToast(`Print job #${id} held indefinitely`);
      await fetchData(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to hold job';
      showToast(msg, 'error');
    }
  };

  const handleReleaseJob = async (id: string) => {
    try {
      await api.releaseJob(id);
      showToast(`Print job #${id} released`);
      await fetchData(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to release job';
      showToast(msg, 'error');
    }
  };

  const handleRestartJob = async (id: string) => {
    try {
      await api.restartJob(id);
      showToast(`Print job #${id} restarted for printing`);
      await fetchData(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to restart job';
      showToast(msg, 'error');
    }
  };

  const handlePrintTestPage = async (printerName: string) => {
    try {
      const jobId = await api.printTestPage(printerName);
      showToast(`Diagnostic test page sent to "${printerName}" (CUPS Job #${jobId})`);
      await fetchData(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to submit test page';
      showToast(msg, 'error');
    }
  };

  const stuckJobs = activeJobs.filter((j) => j.is_stuck);
  const diagnosticIssueCount =
    printers.filter((p) => p.diagnostic || p.state === 'error' || p.state === 'stopped').length +
    activeJobs.filter((j) => j.diagnostic || j.is_stuck).length;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <Navbar
        status={status}
        loading={loading}
        onRefresh={() => fetchData(false)}
        darkMode={darkMode}
        onToggleDarkMode={toggleDarkMode}
        onOpenFleetAudit={defaultsPrinter ? undefined : () => setIsFleetAuditOpen(true)}
      />

      {/* Floating Toast Notification */}
      <div
        role={toast?.type === 'error' ? 'alert' : 'status'}
        aria-live={toast?.type === 'error' ? 'assertive' : 'polite'}
        aria-atomic="true"
        className="fixed bottom-6 right-6 z-50"
      >
        {toast && (
          <div
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl shadow-lg border text-xs font-medium animate-fade-in ${
              toast.type === 'success'
                ? 'bg-brand-600 text-white border-brand-500'
                : 'bg-rose-600 text-white border-rose-500'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{toast.message}</span>
          </div>
        )}
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {defaultsPrinter && (
          <QueueDefaultsPage
            key={defaultsPrinter.name}
            printer={defaultsPrinter}
            onCancel={() => closeDefaults(defaultsPrinter)}
            onSaved={() => {
              closeDefaults(defaultsPrinter);
              showToast(`Defaults saved for "${defaultsPrinter.name}"`);
              void fetchData(false);
            }}
          />
        )}
        <div hidden={!!defaultsPrinter} className="space-y-8">
        {/* Error Banner */}
        {error && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300 text-xs flex items-center space-x-3"
          >
            <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" aria-hidden="true" />
            <div>
              <span className="font-semibold">Backend Communication Error:</span> {error}
            </div>
          </div>
        )}

        {/* Stuck Jobs Alert (Persistent Notification if any job is stuck) */}
        {stuckJobs.length > 0 && (
          <StuckJobsBanner stuckJobs={stuckJobs} printers={printers} onCancelJob={handleCancelJob} />
        )}

        {/* Summary strip */}
        {(() => {
          const { kinds, queuesWithIssues } = summarizeIssues(printers);
          // Up to three lines: every kind when there are three or fewer, else the first two and a count.
          const shownKinds = kinds.length <= 3 ? kinds : kinds.slice(0, 2);
          const showIssues = (filter: IssueFilter) => {
            const same = issueFilter?.key === filter.key;
            setIssueFilter(same ? null : filter);
            selectTab('printers');
          };
          const issueLine =
            'inline-flex items-center gap-1 text-xs font-semibold text-left hover:underline cursor-pointer';
          const cell = 'px-5 py-4 min-w-0';
          const label = 'text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400';
          const value = 'font-semibold text-slate-900 dark:text-white mt-1 truncate';
          const hint = 'text-xs text-slate-500 dark:text-slate-400';
          const attention = 'text-xs font-semibold text-amber-700 dark:text-amber-400';
          return (
            <div className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md divide-slate-200 dark:divide-slate-700 max-lg:[&>*:nth-child(n+3)]:border-t max-lg:[&>*:nth-child(even)]:border-l lg:divide-x [&>*]:border-slate-200 dark:[&>*]:border-slate-700">
              <div className={cell}>
                <h2 className={label}>Print queues</h2>
                <p className={`${value} text-2xl`}>{printers.length}</p>
                {kinds.length === 0 ? (
                  <p className={hint}>All accepting jobs</p>
                ) : (
                  // Each line shows the queues with that kind of issue; clicking it again shows all.
                  <ul className="mt-0.5 space-y-0.5">
                    {shownKinds.map(({ issue, count }) => {
                      const active = issueFilter?.key === issue.key;
                      const Icon =
                        issue.severity === 'error'
                          ? AlertCircle
                          : issue.severity === 'warning'
                            ? AlertTriangle
                            : issue.severity === 'paused'
                              ? Pause
                              : null;
                      const colour =
                        issue.severity === 'error'
                          ? 'text-red-600 dark:text-red-400'
                          : issue.severity === 'warning'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-700 dark:text-slate-300';
                      return (
                        <li key={issue.key} className="flex">
                          <button
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              showIssues({ key: issue.key, description: issue.phrase(2).replace(/^2 /, '') })
                            }
                            className={`${issueLine} ${colour} ${active ? 'underline' : ''}`}
                          >
                            {Icon && <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                            {issue.phrase(count)}
                          </button>
                        </li>
                      );
                    })}
                    {kinds.length > 3 && (
                      <li className="flex">
                        <button
                          type="button"
                          aria-pressed={issueFilter?.key === null}
                          onClick={() => showIssues({ key: null, description: 'with an issue' })}
                          className={`${issueLine} text-brand-700 dark:text-brand-400 ${issueFilter?.key === null ? 'underline' : ''}`}
                        >
                          and {kinds.length - 2} more kinds, {queuesWithIssues} queues in all
                        </button>
                      </li>
                    )}
                  </ul>
                )}
              </div>
              <div className={cell}>
                <h2 className={label}>Active jobs</h2>
                <p className={`${value} text-2xl`}>{activeJobs.length}</p>
                <p className={stuckJobs.length > 0 ? attention : hint}>
                  {stuckJobs.length > 0 ? `${stuckJobs.length} stuck` : 'None stuck'}
                </p>
              </div>
              <div className={cell}>
                <h2 className={label}>Default printer</h2>
                {(() => {
                  const queue = status?.default_printer;
                  const printer = queue ? printers.find((p) => p.name === queue) : undefined;
                  const shown = printer ? shownName(printer) : queue;
                  return (
                    <p
                      className={`${value} text-base leading-8 truncate`}
                      title={shown && shown !== queue ? `${shown} (queue name: ${queue})` : shown || 'None'}
                    >
                      {shown || 'Not set'}
                    </p>
                  );
                })()}
                <p className={hint}>Used when no printer is chosen</p>
              </div>
              <div className={cell}>
                <h2 className={label}>Print system</h2>
                <p className={`${value} text-base leading-8`}>CUPS {status?.cups_version || '2.x'}</p>
                <p className={status && !status.daemon_running ? 'text-xs font-semibold text-red-600 dark:text-red-400' : hint}>
                  {status ? (status.daemon_running ? 'Running' : 'Not running') : 'Checking…'}
                </p>
              </div>
            </div>
          );
        })()}

        {/* Top-Level Navigation Tabs */}
        {(() => {
          const tabs: Array<'printers' | 'jobs' | 'logs'> = ['printers', 'jobs', 'logs'];
          const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
            const idx = tabs.indexOf(activeTab);
            let nextIdx = idx;
            if (e.key === 'ArrowRight') {
              nextIdx = (idx + 1) % tabs.length;
            } else if (e.key === 'ArrowLeft') {
              nextIdx = (idx - 1 + tabs.length) % tabs.length;
            } else if (e.key === 'Home') {
              nextIdx = 0;
            } else if (e.key === 'End') {
              nextIdx = tabs.length - 1;
            } else {
              return;
            }
            e.preventDefault();
            const nextTab = tabs[nextIdx];
            selectTab(nextTab);
            document.getElementById(`tab-${nextTab}`)?.focus();
          };
          const tab = (active: boolean) =>
            `inline-flex items-center gap-2 pt-2 pb-2.5 text-[15px] font-semibold border-b-[3px] -mb-px transition-colors cursor-pointer whitespace-nowrap ${
              active
                ? 'text-slate-900 dark:text-white border-brand-600 dark:border-brand-400'
                : 'text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white'
            }`;
          const count = 'text-sm font-normal text-slate-500 dark:text-slate-400';
          const problem = 'text-sm font-semibold text-red-600 dark:text-red-400';
          return (
            <div
              role="tablist"
              aria-label="Dashboard sections"
              onKeyDown={handleTabKeyDown}
              className="flex items-center gap-7 border-b border-slate-200 dark:border-slate-700 overflow-x-auto"
            >
              <button
                type="button"
                role="tab"
                id="tab-printers"
                aria-selected={activeTab === 'printers'}
                aria-controls="tabpanel-printers"
                tabIndex={activeTab === 'printers' ? 0 : -1}
                onClick={() => selectTab('printers')}
                className={tab(activeTab === 'printers')}
              >
                <span>Printers &amp; Queues</span>
                <span className={count}>{printers.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                id="tab-jobs"
                aria-selected={activeTab === 'jobs'}
                aria-controls="tabpanel-jobs"
                tabIndex={activeTab === 'jobs' ? 0 : -1}
                onClick={() => selectTab('jobs')}
                className={tab(activeTab === 'jobs')}
              >
                <span>Print Jobs</span>
                {stuckJobs.length > 0 ? (
                  <span className={problem} title={`${stuckJobs.length} stuck job(s)`}>
                    {stuckJobs.length} stuck
                  </span>
                ) : (
                  <span className={count}>{activeJobs.length}</span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                id="tab-logs"
                aria-selected={activeTab === 'logs'}
                aria-controls="tabpanel-logs"
                tabIndex={activeTab === 'logs' ? 0 : -1}
                onClick={() => selectTab('logs')}
                className={tab(activeTab === 'logs')}
              >
                <span>Logs &amp; Diagnostics</span>
                {diagnosticIssueCount > 0 && (
                  <span className={problem}>
                    {diagnosticIssueCount} {diagnosticIssueCount === 1 ? 'issue' : 'issues'}
                  </span>
                )}
              </button>
            </div>
          );
        })()}

        {/* Tab 1: Printers & Queues Table View */}
        {activeTab === 'printers' && (
          <div id="tabpanel-printers" role="tabpanel" aria-labelledby="tab-printers" className="space-y-4">
            <ErrorBoundary where="the Printers tab">
              {loading && printers.length === 0 ? (
                <div className="h-64 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-6 animate-pulse" />
              ) : printers.length === 0 ? (
                <div className="bg-white dark:bg-slate-800/90 rounded-2xl border border-slate-200 dark:border-slate-700 p-12 text-center text-slate-500 dark:text-slate-400">
                  <PrinterIcon className="w-10 h-10 mx-auto mb-3 opacity-40" aria-hidden="true" />
                  <p className="font-semibold text-base text-slate-900 dark:text-white">
                    No Printers Configured
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    CUPS does not currently have any active printer destinations registered.
                  </p>
                </div>
              ) : (
                <PrinterTable
                  printers={printers}
                  onPause={handlePausePrinter}
                  onResume={handleResumePrinter}
                  onSetDefault={handleSetDefaultPrinter}
                  onPurge={handlePurgePrinter}
                  onDefaultOptions={openDefaults}
                  onConfigure={(p, tab) => {
                    setConfigModalPrinter(p);
                    setConfigModalTab(tab || 'details');
                    setIsConfigModalOpen(true);
                  }}
                  selected={selectedQueues}
                  onSelectedChange={setSelectedQueues}
                  onSetDefaultsSelected={openBulkDefaults}
                  onDelete={(p) => {
                    setDeleteModalPrinter(p);
                    setDeleteSession(n => n + 1);
                    setIsDeleteModalOpen(true);
                  }}
                  onDuplicate={(p) => {
                    setDuplicateModalPrinter(p);
                    setDuplicateSession((n) => n + 1);
                    setIsDuplicateOpen(true);
                  }}
                  onAddPrinter={() => setIsAddPrinterOpen(true)}
                  onOpenServerSettings={() => {
                    setServerSettingsFocus(undefined);
                    setIsServerSettingsOpen(true);
                  }}
                  onPrintTestPage={handlePrintTestPage}
                  onViewLogs={(p) => openLogs({ printer: p.name })}
                  issueFilter={issueFilter}
                  onClearIssueFilter={() => setIssueFilter(null)}
                />
              )}
            </ErrorBoundary>
          </div>
        )}

        {/* Tab 2: Print Jobs & Document Queue */}
        {activeTab === 'jobs' && (
          <div id="tabpanel-jobs" role="tabpanel" aria-labelledby="tab-jobs" className="space-y-4">
            <ErrorBoundary where="the Print Jobs tab">
              <JobQueueTable
                activeJobs={activeJobs}
                completedJobs={completedJobs}
                onCancelJob={handleCancelJob}
                onHoldJob={handleHoldJob}
                onReleaseJob={handleReleaseJob}
                onRestartJob={handleRestartJob}
                onViewLogs={(job) =>
                  // The job alone, not its printer too: once CUPS rotates away the
                  // line that names the printer, the job's other lines name none.
                  openLogs({ job: job.id, minPeriodHours: logPeriodCovering(job.submitted_at) })
                }
              />
            </ErrorBoundary>
          </div>
        )}

        {/* Tab 3: System Logs & Intelligent Diagnostics Engine */}
        {activeTab === 'logs' && (
          <div id="tabpanel-logs" role="tabpanel" aria-labelledby="tab-logs">
            <ErrorBoundary key={logsScopeKey} where="the Logs tab">
              <LogsViewer
                initialPrinter={logsScope.printer}
                initialJob={logsScope.job}
                minPeriodHours={logsScope.minPeriodHours}
                liveStatus={(printer, job) => {
                  if (job) {
                    const j = [...activeJobs, ...completedJobs].find((x) => x.id === job);
                    return j ? { name: `Job #${j.id}${j.printer ? ` on ${j.printer}` : ''}`, state: j.state, reason: j.state_reason } : null;
                  }
                  const p = printers.find((x) => x.name.toLowerCase() === printer.toLowerCase());
                  return p ? { name: `Printer ${p.name}`, state: p.state, reason: p.state_message || undefined } : null;
                }}
                onOpenServerSettings={() => {
                  setServerSettingsFocus('log_level');
                  setIsServerSettingsOpen(true);
                }}
              />
            </ErrorBoundary>
          </div>
        )}

        {/* Slide-over Drawer for PPD Configuration, Details, Driver & Rosetta 2 Audit */}
        <PrinterConfigModal
          printer={configModalPrinter}
          initialTab={configModalTab}
          isOpen={isConfigModalOpen}
          onClose={() => setIsConfigModalOpen(false)}
          onSaveSuccess={() => fetchData(false)}
        />

        {/* Phase 4: Add Printer Modal (Right-side slide drawer with Safe Naming) */}
        <AddPrinterModal
          isOpen={isAddPrinterOpen}
          existingPrinters={printers}
          onClose={() => setIsAddPrinterOpen(false)}
          onSuccess={(newName) => {
            showToast(`Print queue "${newName}" created successfully!`);
            fetchData(false);
          }}
          onConfigureCreated={(printer) => {
            openDefaults(printer);
            fetchData(false);
          }}
        />

        {/* Phase 4: CUPS Server Settings Modal (cupsctl) */}
        <ServerSettingsModal
          isOpen={isServerSettingsOpen}
          focusSetting={serverSettingsFocus}
          onClose={() => setIsServerSettingsOpen(false)}
          onSuccess={() => {
            showToast('Settings applied');
            fetchData(false);
          }}
        />

        {/* Delete Confirmation Modal */}
        <DeletePrinterModal
          key={`delete-${deleteSession}`}
          printer={deleteModalPrinter}
          isOpen={isDeleteModalOpen}
          onClose={() => setIsDeleteModalOpen(false)}
          onConfirmDelete={handleDeletePrinter}
        />

        {bulkTargets.length > 0 && (
          <BulkDefaultsModal key={`bulk-defaults-${bulkSession}`}
            printers={bulkTargets}
            isOpen={bulkOpen}
            onClose={() => setBulkOpen(false)}
            onFinished={handleBulkFinished}
          />
        )}
        {/* Duplicate queue drawer */}
        {duplicateModalPrinter && (
          <DuplicatePrinterModal
            key={`duplicate-${duplicateSession}`}
            isOpen={isDuplicateOpen}
            printer={duplicateModalPrinter}
            existingPrinters={printers}
            onClose={() => setIsDuplicateOpen(false)}
            onDuplicated={(newName) => {
              showToast(`Queue duplicated as "${newName}"`);
              fetchData(false);
            }}
            onEditCopy={(copy) => {
              openDefaults(copy);
              void fetchData(false);
            }}
          />
        )}

        {/* Fleet Audit Modal */}
        <FleetAuditModal
          printers={printers}
          isOpen={isFleetAuditOpen}
          onClose={() => setIsFleetAuditOpen(false)}
          onSelectPrinterForAudit={(printer) => {
            setConfigModalPrinter(printer);
            setConfigModalTab('audit');
            setIsConfigModalOpen(true);
          }}
        />
        </div>
      </main>

      {/* Footer */}
      <footer className="mt-auto border-t border-slate-200 dark:border-slate-800 bg-white/50 dark:bg-slate-900/50 py-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto px-4 space-y-3">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
            <p>
              &copy; Copyright 1999-2026. PaperCut Software Pty Ltd. • Released under the{' '}
              <a
                href="https://opensource.org/licenses/MIT"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
              >
                MIT Open Source License
              </a>
            </p>
            <p>
              Bound strictly to loopback{' '}
              <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">{window.location.host}</code> • Designed for macOS &amp; UNIX
            </p>
          </div>
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs leading-relaxed text-slate-500 dark:text-slate-400 text-center">
            Copyright &copy; 2007-2022 Apple Inc. CUPS 2.2 and earlier are provided under the terms of the{' '}
            <a
              href="https://www.cups.org/doc/old-license.html"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
            >
              GNU GPL2 and LGPL2 with exceptions
            </a>{' '}
            while CUPS 2.3 and later are provided under the terms of the{' '}
            <a
              href="https://www.cups.org/doc/license.html"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
            >
              Apache License, Version 2.0
            </a>
            . CUPS, the CUPS logo, and macOS are trademarks of{' '}
            <a
              href="https://www.apple.com/legal/intellectual-property/trademark/appletmlist.html"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
            >
              Apple Inc.
            </a>{' '}
            All other trademarks are the property of their respective owners.{' '}
            <a
              href="https://www.apple.com/legal/privacy/en-ww/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
            >
              Apple Privacy Policy
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
