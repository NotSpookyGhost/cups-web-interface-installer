import React, { useState, useEffect, useId, useRef } from 'react';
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
  // The CUPS settings as loaded, so Apply sends them only when one changed
  // (cupsctl restarts CUPS), and the log level only when it changed.
  const [loadedSettings, setLoadedSettings] = useState<ServerSettings | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Why the CUPS settings couldn't be loaded. Kept apart from error, so it
  // stays visible after applying the settings that did load.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);
  // Hides "Changes applied." after a moment; replaced on each apply, so an
  // earlier apply's timer can't hide a later message.
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(savedTimer.current), []);
  const titleId = useId();
  const dialogRef = useModalDialog(isOpen, onClose);

  // Starting this web interface at login (a macOS LaunchAgent). The status as
  // loaded, and the checkbox as the admin left it; Apply saves the difference.
  const [launchAgent, setLaunchAgent] = useState<LaunchAgentStatus | null>(null);
  const [startAtLogin, setStartAtLogin] = useState(false);

  const fetchLaunchAgent = async () => {
    try {
      const status = await api.getLaunchAgentStatus();
      setLaunchAgent(status);
      setStartAtLogin(status.installed);
    } catch {
      // Unknown status: the setting stays hidden.
      setLaunchAgent(null);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setLoadError(null);
      setSavedSuccess(false);
      setLoading(true);
      setLaunchAgent(null);
      api
        .getServerSettings()
        .then((s) => {
          setSettings(s);
          setLoadedSettings(s);
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'Failed to load CUPS server settings';
          setLoadError(`CUPS settings could not be loaded: ${msg}`);
        })
        .finally(() => setLoading(false));

      fetchLaunchAgent();
    }
  }, [isOpen]);

  const logLevelChanged = !!settings?.log_level && settings.log_level !== loadedSettings?.log_level;
  const cupsChanged =
    !!settings &&
    !!loadedSettings &&
    (settings.share_printers !== loadedSettings.share_printers ||
      settings.remote_printers !== loadedSettings.remote_printers ||
      logLevelChanged);
  const startAtLoginChanged = !!launchAgent?.supported && startAtLogin !== launchAgent.installed;
  const hasChanges = cupsChanged || startAtLoginChanged;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasChanges) return;

    setSaving(true);
    setError(null);
    setSavedSuccess(false);

    try {
      // CUPS settings first, and only when one changed: cupsctl restarts CUPS.
      if (cupsChanged && settings) {
        try {
          // Send the log level only when it changed, so applying other
          // settings never resets a level set elsewhere.
          const { log_level: _unchangedLevel, ...rest } = settings;
          await api.setServerSettings(logLevelChanged ? settings : rest);
          setLoadedSettings(settings);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to update server settings';
          setError(`CUPS settings were not applied: ${msg}`);
          return;
        }
      }

      if (startAtLoginChanged) {
        try {
          await api.setStartAtLogin(startAtLogin);
          await fetchLaunchAgent();
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to change starting at login';
          setError(
            cupsChanged
              ? `CUPS settings were applied, but starting at login was not changed: ${msg}`
              : `Starting at login was not changed: ${msg}`
          );
          return;
        }
      }

      setSavedSuccess(true);
      if (onSuccess) onSuccess();
      clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSavedSuccess(false), 3000);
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
            {[loadError, error].filter(Boolean).map((msg) => (
              <div
                key={msg}
                role="alert"
                className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 flex items-start space-x-2.5"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-xs text-rose-800 dark:text-rose-300">{msg}</p>
              </div>
            ))}

            {savedSuccess && (
              <div
                role="status"
                aria-live="polite"
                className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 flex items-center space-x-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <p className="text-xs text-emerald-800 dark:text-emerald-300 font-medium">
                  Changes applied.
                </p>
              </div>
            )}

            {loading ? (
              <div className="py-12 flex flex-col items-center justify-center space-y-3">
                <Loader2 className="w-7 h-7 animate-spin text-blue-600" aria-hidden="true" />
                <p className="text-xs text-slate-500 dark:text-slate-400">Querying CUPS daemon via cupsctl...</p>
              </div>
            ) : settings && (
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
              </div>
            )}

            {/* This web interface: starting at login (macOS only) */}
            {launchAgent?.supported && (
              <section aria-labelledby="settings-webui-heading" className="space-y-2 pt-2">
                <h4
                  id="settings-webui-heading"
                  className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                >
                  This web interface
                </h4>
                <div className="flex items-start space-x-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                  <Power className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                  <div className="flex-1">
                    <label
                      htmlFor="setting-start-at-login"
                      className="text-sm leading-5 font-semibold text-slate-900 dark:text-white block cursor-pointer"
                    >
                      Start when you log in
                    </label>
                    <p
                      id="setting-start-at-login-desc"
                      className="text-xs leading-[18px] text-slate-500 dark:text-slate-400 mt-1"
                    >
                      Runs this web interface in the background each time you log in to this Mac. The change
                      takes effect at your next login; nothing is started or stopped now.
                    </p>
                  </div>
                  <input
                    id="setting-start-at-login"
                    aria-describedby="setting-start-at-login-desc"
                    type="checkbox"
                    checked={startAtLogin}
                    onChange={(e) => setStartAtLogin(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 mt-0.5 cursor-pointer"
                  />
                </div>
              </section>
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
              disabled={saving || loading || !hasChanges}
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
