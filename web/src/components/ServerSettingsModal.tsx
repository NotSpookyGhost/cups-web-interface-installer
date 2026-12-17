import React, { useState, useEffect, useId } from 'react';
import {
  X,
  Settings,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Share2,
  Globe,
  FileCode,
  Save,
  Power,
  Trash2,
} from 'lucide-react';
import type { ServerSettings, LaunchAgentStatus } from '../types/cups';
import { api } from '../api/client';
import { useModalDialog } from '../utils/useModalDialog';
import { Select } from './Select';
import { LOG_LEVEL_LABEL, LOG_LEVEL_OPTIONS, formatLogLevel } from '../utils/format';

interface ServerSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  /** A setting to move focus to once loaded, such as from the Logs page's Change link. */
  focusSetting?: 'log_level';
}

export const ServerSettingsModal: React.FC<ServerSettingsModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  focusSetting,
}) => {
  const [settings, setSettings] = useState<ServerSettings | null>(null);
  // The log level as loaded, so it is sent only when the admin changes it.
  const [loadedLogLevel, setLoadedLogLevel] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const titleId = useId();
  const dialogRef = useModalDialog(isOpen, onClose);

  // macOS LaunchAgent state
  const [launchAgent, setLaunchAgent] = useState<LaunchAgentStatus | null>(null);
  const [launchAgentLoading, setLaunchAgentLoading] = useState(false);
  const [launchAgentActionLoading, setLaunchAgentActionLoading] = useState(false);
  const [launchAgentMsg, setLaunchAgentMsg] = useState<string | null>(null);

  const fetchLaunchAgent = async () => {
    try {
      setLaunchAgentLoading(true);
      const status = await api.getLaunchAgentStatus();
      setLaunchAgent(status);
    } catch {
      // Ignore background error if unsupported
    } finally {
      setLaunchAgentLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setSavedSuccess(false);
      setLoading(true);
      setLaunchAgentMsg(null);
      api
        .getServerSettings()
        .then((s) => {
          setSettings(s);
          setLoadedLogLevel(s.log_level);
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'Failed to load CUPS server settings';
          setError(msg);
        })
        .finally(() => setLoading(false));

      fetchLaunchAgent();
    }
  }, [isOpen]);

  const handleManageLaunchAgent = async (action: 'install' | 'uninstall') => {
    setLaunchAgentActionLoading(true);
    setLaunchAgentMsg(null);
    try {
      const res = await api.manageLaunchAgent(action);
      setLaunchAgentMsg(res.message);
      await fetchLaunchAgent();
      setTimeout(() => setLaunchAgentMsg(null), 4000);
    } catch (err: any) {
      setError(err?.message || `Failed to ${action} LaunchAgent`);
    } finally {
      setLaunchAgentActionLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;

    setSaving(true);
    setError(null);
    setSavedSuccess(false);

    try {
      // Send the log level only when it changed, so applying other settings
      // never resets a level set elsewhere.
      const { log_level, ...rest } = settings;
      await api.setServerSettings(log_level && log_level !== loadedLogLevel ? settings : rest);
      setLoadedLogLevel(log_level);
      setSavedSuccess(true);
      if (onSuccess) onSuccess();
      setTimeout(() => {
        setSavedSuccess(false);
      }, 3000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update server settings';
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  // Opened from a link to one setting: focus it once the settings have loaded.
  const settingsLoaded = !loading && settings !== null;
  useEffect(() => {
    if (isOpen && settingsLoaded && focusSetting === 'log_level') {
      document.getElementById('setting-log-level')?.focus();
    }
  }, [isOpen, settingsLoaded, focusSetting]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative w-full max-w-lg max-h-[calc(100dvh-2rem)] flex flex-col bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden animate-in zoom-in-95 duration-200 focus:outline-none"
      >
        
        {/* Header */}
        <div className="shrink-0 px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-2xl">
              <Settings className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id={titleId} className="text-base font-bold text-slate-900 dark:text-white">
                CUPS Server Settings
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Settings for the CUPS print service on this computer
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-xl text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body: scrolls on short screens, so the footer's buttons stay in view */}
        <form onSubmit={handleSave} className="flex flex-col min-h-0">
          <div className="p-6 space-y-4 overflow-y-auto min-h-0">
            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 flex items-start space-x-2.5"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-xs text-rose-800 dark:text-rose-300">{error}</p>
              </div>
            )}

            {savedSuccess && (
              <div
                role="status"
                aria-live="polite"
                className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 flex items-center space-x-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <p className="text-xs text-emerald-800 dark:text-emerald-300 font-medium">
                  CUPS server configuration applied successfully.
                </p>
              </div>
            )}

            {loading || !settings ? (
              <div className="py-12 flex flex-col items-center justify-center space-y-3">
                <Loader2 className="w-7 h-7 animate-spin text-blue-600" aria-hidden="true" />
                <p className="text-xs text-slate-500 dark:text-slate-400">Querying CUPS daemon via cupsctl...</p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Setting 1: Share Printers */}
                <div className="flex items-start space-x-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                  <Share2 className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                  <div className="flex-1">
                    <label
                      htmlFor="setting-share-printers"
                      className="text-sm leading-5 font-semibold text-slate-900 dark:text-white block cursor-pointer"
                    >
                      Share connected printers on the local network
                    </label>
                    <p
                      id="setting-share-printers-desc"
                      className="text-xs leading-[18px] text-slate-500 dark:text-slate-400 mt-1"
                    >
                      Enables cupsd to broadcast shared queues to other devices using Bonjour / mDNS.
                    </p>
                  </div>
                  <input
                    id="setting-share-printers"
                    aria-describedby="setting-share-printers-desc"
                    type="checkbox"
                    checked={settings.share_printers}
                    onChange={(e) =>
                      setSettings({ ...settings, share_printers: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 mt-0.5 cursor-pointer"
                  />
                </div>

                {/* Setting 2: Remote Any / Internet Access */}
                <div className="flex items-start space-x-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                  <Globe className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
                  <div className="flex-1">
                    <label
                      htmlFor="setting-remote-printers"
                      className="text-sm leading-5 font-semibold text-slate-900 dark:text-white block cursor-pointer"
                    >
                      Allow printing from the Internet (Remote Any)
                    </label>
                    <p
                      id="setting-remote-printers-desc"
                      className="text-xs leading-[18px] text-slate-500 dark:text-slate-400 mt-1"
                    >
                      Allows CUPS to accept connections and print jobs from any IP address beyond the local network.
                    </p>
                  </div>
                  <input
                    id="setting-remote-printers"
                    aria-describedby="setting-remote-printers-desc"
                    type="checkbox"
                    checked={settings.remote_printers}
                    onChange={(e) =>
                      setSettings({ ...settings, remote_printers: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 mt-0.5 cursor-pointer"
                  />
                </div>

                {/* Setting 3: CUPS log level (named as on the Logs page) */}
                <div className="flex items-start space-x-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                  <FileCode className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                  <div className="flex-1">
                    <label
                      htmlFor="setting-log-level"
                      className="text-sm leading-5 font-semibold text-slate-900 dark:text-white block cursor-pointer"
                    >
                      {LOG_LEVEL_LABEL}
                    </label>
                    <p
                      id="setting-log-level-desc"
                      className="text-xs leading-[18px] text-slate-500 dark:text-slate-400 mt-1"
                    >
                      What CUPS writes to its log, shown on the Logs page. Info adds routine activity; Debug adds
                      everything and is for troubleshooting. Both fill the log faster, so CUPS replaces it sooner
                      and older errors drop out of longer periods.
                    </p>
                    <Select
                      id="setting-log-level"
                      aria-describedby="setting-log-level-desc"
                      value={settings.log_level ?? ''}
                      onChange={(e) => setSettings({ ...settings, log_level: e.target.value })}
                      wrapperClassName="mt-3 w-56"
                    >
                      {!settings.log_level && (
                        <option value="" disabled>
                          Unknown
                        </option>
                      )}
                      {settings.log_level &&
                        !LOG_LEVEL_OPTIONS.some((o) => o.value === settings.log_level) && (
                          <option value={settings.log_level}>{formatLogLevel(settings.log_level)} (current)</option>
                        )}
                      {LOG_LEVEL_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                {/* PaperCut Info Callout */}
                <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-900/40 text-xs leading-[18px] text-blue-800 dark:text-blue-300 [&_code]:text-[0.9em] flex items-start space-x-2">
                  <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-px" aria-hidden="true" />
                  <span>
                    Changes are applied to the live daemon instantly via <code>cupsctl</code> and survive service reloads.
                  </span>
                </div>

                {/* macOS Background Service (LaunchAgent) */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start space-x-3">
                      <Power className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm leading-5 font-semibold text-slate-900 dark:text-white">
                            macOS Login Auto-Start (LaunchAgent)
                          </h4>
                          {launchAgentLoading ? (
                            <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
                              Checking...
                            </span>
                          ) : launchAgent?.installed ? (
                            <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              Active
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
                              Not Installed
                            </span>
                          )}
                        </div>
                        <p className="text-xs leading-[18px] text-slate-500 dark:text-slate-400 mt-1 [&_code]:text-[0.9em]">
                          Registers <code>cups-webui</code> under <code>~/Library/LaunchAgents</code> to start automatically in the background when logging into macOS.
                        </p>
                      </div>
                    </div>
                  </div>

                  {launchAgentMsg && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 p-2 rounded-lg border border-emerald-200 dark:border-emerald-800"
                    >
                      {launchAgentMsg}
                    </div>
                  )}

                  {launchAgent?.supported && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                      {/* Cut the folder, not the file name, when space runs out. */}
                      <span
                        className="flex min-w-0 text-xs text-slate-500 dark:text-slate-400 font-mono"
                        title={launchAgent.plist_path}
                      >
                        <span className="truncate">
                          {launchAgent.plist_path
                            .replace(/[^/]*$/, '')
                            .replace(/^.*\/LaunchAgents\/$/, '~/Library/LaunchAgents/')}
                        </span>
                        <span className="shrink-0">{launchAgent.plist_path.replace(/^.*\//, '')}</span>
                      </span>
                      {launchAgent.installed ? (
                        <button
                          type="button"
                          disabled={launchAgentActionLoading}
                          onClick={() => handleManageLaunchAgent('uninstall')}
                          className="inline-flex shrink-0 items-center gap-1.5 h-9 px-3.5 text-sm font-semibold rounded-lg text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 border border-rose-200 dark:border-rose-800 transition disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                          <span>Remove Auto-Start</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={launchAgentActionLoading}
                          onClick={() => handleManageLaunchAgent('install')}
                          className="inline-flex shrink-0 items-center gap-1.5 h-9 px-3.5 text-sm font-semibold rounded-lg text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800 transition disabled:opacity-50 cursor-pointer"
                        >
                          <Power className="w-4 h-4" aria-hidden="true" />
                          <span>Enable Auto-Start</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="shrink-0 px-6 py-4 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end space-x-2.5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center h-9 px-4 rounded-lg text-sm font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-750 transition cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={saving || loading || !settings}
              className="inline-flex items-center space-x-1.5 h-9 px-4 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Applying...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" aria-hidden="true" />
                  <span>Apply Changes</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
