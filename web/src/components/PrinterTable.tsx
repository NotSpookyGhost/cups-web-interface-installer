import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Printer as PrinterIcon,
  Star,
  Sliders,
  MoreVertical,
  Trash2,
  Copy,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Plus,
  Layers,
  Network,
  FileText,
  ScrollText,
} from 'lucide-react';
import type { Printer } from '../types/cups';
import type { ConfigModalTab } from './PrinterConfigModal';
import { formatAlert } from '../utils/format';
import {
  SearchField,
  TableToolbar,
  tableCardClass,
  toolbarButtonClass,
  toolbarPrimaryButtonClass,
} from './Toolbar';

interface PrinterTableProps {
  printers: Printer[];
  onPause: (name: string) => Promise<void>;
  onResume: (name: string) => Promise<void>;
  onSetDefault: (name: string) => Promise<void>;
  onPurge: (name: string) => Promise<void>;
  onDefaultOptions: (printer: Printer) => void;
  onConfigure: (printer: Printer, tab?: ConfigModalTab) => void;
  onDelete: (printer: Printer) => void;
  onDuplicate: (printer: Printer) => void;
  onAddPrinter: () => void;
  onOpenServerSettings: () => void;
  onPrintTestPage: (name: string) => Promise<void>;
  /** Opens the Logs page on this queue's entries. */
  onViewLogs: (printer: Printer) => void;
}

// Where the open "More options" menu sits in the window.
interface MenuPlacement {
  right: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

export const PrinterTable: React.FC<PrinterTableProps> = ({
  printers,
  onPause,
  onResume,
  onSetDefault,
  onPurge,
  onDefaultOptions,
  onConfigure,
  onDelete,
  onDuplicate,
  onAddPrinter,
  onOpenServerSettings,
  onPrintTestPage,
  onViewLogs,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeKebab, setActiveKebab] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  // menuRef wraps the open row's "More options" button; popoverRef is the menu itself,
  // which is rendered on document.body so the table's scroll box can't cut it off.
  const menuRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [menuPlacement, setMenuPlacement] = useState<MenuPlacement | null>(null);

  // Puts keyboard focus back on the open menu's "More options" button.
  const focusMenuButton = () => menuRef.current?.querySelector('button')?.focus();

  // Close kebab menu when clicking outside or pressing Escape
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setActiveKebab(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        focusMenuButton();
        setActiveKebab(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Place the open menu next to its button: below it when there is room, otherwise above.
  // The menu doesn't follow the page, so it closes when anything scrolls or the window resizes.
  useLayoutEffect(() => {
    if (!activeKebab) {
      setMenuPlacement(null);
      return;
    }
    const anchor = menuRef.current;
    const menu = popoverRef.current;
    if (!anchor || !menu) return;

    const gap = 8; // space between the button and the menu
    const margin = 8; // space kept between the menu and the window edge
    const rect = anchor.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const viewportWidth = document.documentElement.clientWidth;
    const fullHeight = menu.scrollHeight + (menu.offsetHeight - menu.clientHeight);
    const roomBelow = viewportHeight - rect.bottom - gap - margin;
    const roomAbove = rect.top - gap - margin;
    const openUp = fullHeight > roomBelow && roomAbove > roomBelow;

    setMenuPlacement({
      right: Math.max(margin, viewportWidth - rect.right),
      top: openUp ? undefined : rect.bottom + gap,
      bottom: openUp ? viewportHeight - rect.top + gap : undefined,
      maxHeight: Math.max(openUp ? roomAbove : roomBelow, 0),
    });

    const closeMenu = (event: Event) => {
      // Scrolling inside the menu itself must not close it.
      if (event.target instanceof Node && popoverRef.current?.contains(event.target)) return;
      setActiveKebab(null);
    };
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('resize', closeMenu);
    return () => {
      window.removeEventListener('scroll', closeMenu, true);
      window.removeEventListener('resize', closeMenu);
    };
  }, [activeKebab]);

  // The menu is the last thing on the page, not next to its button, so the Tab key alone
  // wouldn't reach it. Once the menu is in place, focus moves to its first item.
  useEffect(() => {
    if (!menuPlacement) return;
    const menu = popoverRef.current;
    if (menu && !menu.contains(document.activeElement)) {
      menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    }
  }, [menuPlacement]);

  // Keys inside the open menu. The arrow keys, Home and End move between the items. Tab
  // closes the menu and carries on from the "More options" button, as it would if the menu
  // sat next to it.
  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      focusMenuButton();
      setActiveKebab(null);
      return;
    }
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')
    );
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next: number;
    switch (event.key) {
      case 'ArrowDown':
        next = (current + 1) % items.length;
        break;
      case 'ArrowUp':
        next = current <= 0 ? items.length - 1 : current - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = items.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault(); // otherwise the arrow keys would also scroll the page
    items[next].focus();
  };

  const filteredPrinters = printers
    .filter((p) => {
      const q = searchQuery.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        (p.info && p.info.toLowerCase().includes(q)) ||
        (p.location && p.location.toLowerCase().includes(q)) ||
        (p.uri && p.uri.toLowerCase().includes(q)) ||
        (p.arch_readiness && p.arch_readiness.label.toLowerCase().includes(q)) ||
        (p.arch_readiness?.driver_model && p.arch_readiness.driver_model.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  const isEnabledSince = (msg?: string) => {
    if (!msg) return false;
    const lower = msg.toLowerCase().trim();
    // These repeat what the status already says, so they are not shown again.
    return lower.startsWith('enabled since') || lower.startsWith('disabled since') || lower === 'ready to print';
  };

  const handleToggleState = async (printer: Printer) => {
    setActionLoading(printer.name);
    try {
      if (printer.state === 'stopped') {
        await onResume(printer.name);
      } else {
        await onPause(printer.name);
      }
    } finally {
      setActionLoading(null);
    }
  };

  const handleMakeDefault = async (printer: Printer) => {
    setActiveKebab(null);
    setActionLoading(printer.name);
    try {
      await onSetDefault(printer.name);
    } finally {
      setActionLoading(null);
    }
  };

  const handlePurge = async (printer: Printer) => {
    setActiveKebab(null);
    setActionLoading(printer.name);
    try {
      await onPurge(printer.name);
    } finally {
      setActionLoading(null);
    }
  };

  // Status is shown as a dot and a word. Green means healthy; red means the queue needs attention.
  const getStateBadge = (state: string) => {
    const healthy = 'bg-blue-600 dark:bg-blue-400';
    const problem = 'bg-red-600 dark:bg-red-400';
    switch (state) {
      case 'idle':
        return { dot: healthy, label: 'Ready' };
      case 'printing':
        return { dot: `${healthy} animate-pulse`, label: 'Printing' };
      case 'stopped':
        return { dot: problem, label: 'Paused' };
      case 'error':
      default:
        return { dot: problem, label: state === 'error' ? 'Error' : state };
    }
  };

  const getArchBadge = (printer: Printer) => {
    const plain = 'text-sm text-slate-600 dark:text-slate-300 group-hover:underline';
    if (!printer.arch_readiness) {
      return <span className={plain}>Driver (PPD)</span>;
    }

    const { status, label } = printer.arch_readiness;
    switch (status) {
      case 'universal':
      case 'native_arm64':
        return <span className={plain}>Universal</span>;
      case 'rosetta_dependent':
        return (
          <span className="inline-flex flex-col items-start text-left">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-600 dark:text-amber-400 group-hover:underline">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Intel only</span>
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">Needs Rosetta 2</span>
          </span>
        );
      case 'driverless':
        return <span className={plain}>Driverless</span>;
      case 'missing_binary':
      default:
        return (
          <span className="text-sm font-semibold text-red-600 dark:text-red-400 group-hover:underline">
            {label || 'Missing binary'}
          </span>
        );
    }
  };

  return (
    <div className="space-y-4">
      <div className={tableCardClass}>
        <TableToolbar
          search={
            <SearchField
              id="printer-search-input"
              label="Search printer queues"
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search queues, drivers, locations…"
            />
          }
          actions={
            <>
              <button
                type="button"
                onClick={onOpenServerSettings}
                className={toolbarButtonClass}
                title="Configure CUPS daemon parameters (cupsctl)"
              >
                CUPS Settings
              </button>
              <button
                type="button"
                onClick={onAddPrinter}
                className={toolbarPrimaryButtonClass}
                title="Create a new CUPS printer queue"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add Printer Queue</span>
              </button>
            </>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-900/60 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider border-b border-slate-200 dark:border-slate-700">
                <th className="py-3 px-4 sm:px-5">Queue</th>
                <th className="hidden sm:table-cell py-3 px-4">Status</th>
                <th className="hidden xl:table-cell py-3 px-4">Driver</th>
                <th className="hidden lg:table-cell py-3 px-4">Location &amp; Connection</th>
                <th className="hidden md:table-cell py-3 px-4 text-right">Jobs</th>
                <th className="py-3 px-4 sm:px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {filteredPrinters.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    <PrinterIcon className="w-8 h-8 mx-auto mb-2 opacity-40" aria-hidden="true" />
                    <p className="font-semibold text-sm text-slate-900 dark:text-white">
                      No matching printers found
                    </p>
                    <p className="text-xs mt-0.5">
                      Try adjusting your search query or clear the filter.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredPrinters.map((printer) => {
                  const stateStyle = getStateBadge(printer.state);
                  const isMenuOpen = activeKebab === printer.name;

                  return (
                    <tr
                      key={printer.name}
                      className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      {/* Queue / Printer Name Column: takes the remaining width and truncates,
                          so long queue names never push the Actions column out of view */}
                      <td className="py-3 px-4 sm:px-5 w-full max-w-0 align-top">
                        <div className="flex items-center space-x-3 min-w-[11rem]">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                              <span
                                className="font-semibold text-[15px] font-[family-name:var(--font-display)] text-slate-900 dark:text-white truncate min-w-0 max-w-full"
                                title={printer.name}
                              >
                                {printer.name}
                              </span>

                              {/* Compact Status Indicator for screens where Status column is hidden (< sm) */}
                              <span
                                className="sm:hidden inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 shrink-0"
                              >
                                <span className={`w-2 h-2 rounded-full ${stateStyle.dot}`} aria-hidden="true" />
                                <span>{stateStyle.label}</span>
                              </span>

                              {printer.is_default && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-sm text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shrink-0">
                                  Default
                                </span>
                              )}

                              {printer.is_class && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-sm text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shrink-0">
                                  Pool
                                </span>
                              )}
                            </div>

                            <p
                              className="text-[13px] text-slate-500 dark:text-slate-400 truncate"
                              title={printer.info || printer.name}
                            >
                              {printer.info || printer.name}
                            </p>

                            {/* Alerts as one line of text: red for errors, orange for warnings */}
                            {printer.alerts && printer.alerts.length > 0 && (
                              <p className="text-[13px] mt-0.5 truncate">
                                {printer.alerts.map((alert, index) => {
                                  const { label, severity } = formatAlert(alert);
                                  return (
                                    <span
                                      key={alert}
                                      className={
                                        severity === 'error'
                                          ? 'text-red-600 dark:text-red-400'
                                          : 'text-amber-600 dark:text-amber-400'
                                      }
                                    >
                                      {index > 0 && <span className="text-slate-400"> · </span>}
                                      {label}
                                    </span>
                                  );
                                })}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Status Column: Hidden on < sm */}
                      <td className="hidden sm:table-cell py-3 px-4 whitespace-nowrap align-top">
                        <div className="flex items-center gap-2 text-sm text-slate-900 dark:text-white">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${stateStyle.dot}`} />
                          <span>{stateStyle.label}</span>
                        </div>

                        {printer.diagnostic && (
                          <p
                            className="ml-4 text-[13px] text-red-600 dark:text-red-400 truncate max-w-[170px]"
                            title={`${printer.diagnostic.title}: ${printer.diagnostic.explanation}`}
                          >
                            {printer.diagnostic.title}
                          </p>
                        )}

                        {printer.state_message && !isEnabledSince(printer.state_message) && !printer.diagnostic && (
                          <p
                            className="ml-4 text-[13px] text-slate-500 dark:text-slate-400 max-w-[170px] truncate"
                            title={printer.state_message}
                          >
                            {printer.state_message}
                          </p>
                        )}
                      </td>

                      {/* Driver (PPD) & Arch Readiness: Hidden on < xl */}
                      <td className="hidden xl:table-cell py-3 px-4 whitespace-nowrap align-top">
                        <button
                          type="button"
                          onClick={() => onConfigure(printer, 'audit')}
                          className="group inline-flex items-center space-x-1 hover:opacity-85 transition cursor-pointer"
                          title="Click to view Mach-O architecture & driver audit"
                        >
                          {getArchBadge(printer)}
                        </button>
                      </td>

                      {/* Location & Connection Column: Hidden on < lg */}
                      <td className="hidden lg:table-cell py-3 px-4 align-top">
                        <div className="text-sm text-slate-600 dark:text-slate-300">
                          <span className="block truncate max-w-[240px]" title={printer.location || 'Not set'}>
                            {printer.location || 'Not set'}
                          </span>
                        </div>
                        <div
                          className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate max-w-[240px]"
                          title={printer.uri}
                        >
                          {printer.uri}
                        </div>
                      </td>

                      {/* Jobs Column: Hidden on < md */}
                      <td className="hidden md:table-cell py-3 px-4 text-right whitespace-nowrap align-top tabular-nums text-sm">
                        <span
                          className={
                            printer.queued_jobs_count > 0
                              ? 'font-semibold text-slate-900 dark:text-white'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                          title={`${printer.queued_jobs_count} ${printer.queued_jobs_count === 1 ? 'job' : 'jobs'} queued`}
                        >
                          {printer.queued_jobs_count}
                        </span>
                      </td>

                      {/* Actions Column: Always visible */}
                      <td className="py-2.5 px-4 sm:px-5 text-right whitespace-nowrap align-top">
                        <div className="inline-flex items-center space-x-2">
                          {/* Inline Pause / Resume Toggle */}
                          <button
                            type="button"
                            onClick={() => handleToggleState(printer)}
                            disabled={actionLoading === printer.name}
                            className={`inline-flex items-center justify-center h-8 min-w-[4.5rem] px-3 rounded-md text-[13px] font-semibold transition-colors cursor-pointer ${
                              printer.state === 'stopped'
                                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 hover:border-blue-600 dark:hover:border-blue-400'
                                : 'text-blue-700 dark:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                            }`}
                            title={printer.state === 'stopped' ? 'Resume printer queue' : 'Pause printer queue'}
                          >
                            {printer.state === 'stopped' ? 'Resume' : 'Pause'}
                          </button>

                          {/* Kebab Menu Container */}
                          <div className="relative inline-block text-left" ref={isMenuOpen ? menuRef : undefined}>
                            <button
                              type="button"
                              onClick={() => setActiveKebab(isMenuOpen ? null : printer.name)}
                              className="p-2 rounded-md text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer"
                              id={`queue-actions-${encodeURIComponent(printer.name)}`}
                              title="More options"
                              aria-label={`More options for ${printer.name}`}
                              aria-haspopup="menu"
                              aria-expanded={isMenuOpen}
                            >
                              <MoreVertical className="w-4 h-4" aria-hidden="true" />
                            </button>

                            {/* Dropdown Popover: rendered on document.body with a fixed position,
                                because the table's scroll box would cut it off. It stays hidden
                                for the first render, until its position has been worked out. */}
                            {isMenuOpen && createPortal(
                              <div
                                ref={popoverRef}
                                role="menu"
                                aria-label={`Actions for ${printer.name}`}
                                onKeyDown={handleMenuKeyDown}
                                // Choosing an item puts focus back on the ⋮ button before the item
                                // runs, so a dialog it opens returns focus there when it closes.
                                onClickCapture={(e) => {
                                  if ((e.target as Element).closest('[role="menuitem"]')) focusMenuButton();
                                }}
                                style={
                                  menuPlacement
                                    ? {
                                        top: menuPlacement.top,
                                        bottom: menuPlacement.bottom,
                                        right: menuPlacement.right,
                                        maxHeight: menuPlacement.maxHeight,
                                      }
                                    : { top: 0, right: 0, visibility: 'hidden' }
                                }
                                className="fixed w-52 overflow-y-auto text-left rounded-2xl shadow-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 py-1.5 z-40"
                              >
                                <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-700 mb-1">
                                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">
                                    Queue: {printer.name}
                                  </p>
                                </div>

                                {/* Print Test Page Option */}
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setActiveKebab(null);
                                    onPrintTestPage(printer.name);
                                  }}
                                  className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 flex items-center space-x-2.5 transition cursor-pointer"
                                >
                                  <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                                  <span>Print Test Page</span>
                                </button>

                                {/* View Logs: the Logs page narrowed to this queue */}
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setActiveKebab(null);
                                    onViewLogs(printer);
                                  }}
                                  className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 flex items-center space-x-2.5 transition cursor-pointer"
                                >
                                  <ScrollText className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                                  <span>View Logs</span>
                                </button>

                                {/* Default Options */}
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setActiveKebab(null);
                                    onDefaultOptions(printer);
                                  }}
                                  className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 flex items-center space-x-2.5 transition cursor-pointer"
                                >
                                  <Sliders className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                                  <span>Default Options...</span>
                                </button>

                                {/* Queue Details Option */}
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setActiveKebab(null);
                                    onConfigure(printer, 'details');
                                  }}
                                  className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 flex items-center space-x-2.5 transition cursor-pointer"
                                >
                                  <Network className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                                  <span>Queue Details &amp; URI...</span>
                                </button>

                                {/* Swap Driver Option */}
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setActiveKebab(null);
                                    onConfigure(printer, 'driver');
                                  }}
                                  className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 flex items-center space-x-2.5 transition cursor-pointer"
                                >
                                  <Layers className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                                  <span>Swap Driver / PPD...</span>
                                </button>

                                {/* Make Default Option */}
                                {!printer.is_default ? (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => handleMakeDefault(printer)}
                                    className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 flex items-center space-x-2.5 transition cursor-pointer"
                                  >
                                    <Star className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                                    <span>Make Default</span>
                                  </button>
                                ) : (
                                  <div className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center space-x-2.5 cursor-default">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-500" aria-hidden="true" />
                                    <span>Current Default</span>
                                  </div>
                                )}

                                {/* Purge Jobs (if queue has jobs) */}
                                {printer.queued_jobs_count > 0 && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => handlePurge(printer)}
                                    className="w-full text-left px-3.5 py-2 text-xs font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center space-x-2.5 transition cursor-pointer"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                                    <span>Purge All Jobs ({printer.queued_jobs_count})</span>
                                  </button>
                                )}

                                <div className="border-t border-slate-100 dark:border-slate-700 my-1" />

                                {/* Duplicate Queue Option (classes can't be duplicated) */}
                                {!printer.is_class && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setActiveKebab(null);
                                      onDuplicate(printer);
                                    }}
                                    className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 flex items-center space-x-2.5 transition cursor-pointer"
                                  >
                                    <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                                    <span>Duplicate Queue...</span>
                                  </button>
                                )}

                                {/* Delete Queue Option */}
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setActiveKebab(null);
                                    onDelete(printer);
                                  }}
                                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center space-x-2.5 transition cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                                  <span>Delete Queue...</span>
                                </button>
                              </div>,
                              document.body
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
