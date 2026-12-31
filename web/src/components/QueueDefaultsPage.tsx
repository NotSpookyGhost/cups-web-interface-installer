import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Loader2, Save, Search, Sliders, Printer as PrintIcon } from 'lucide-react';
import { api } from '../api/client';
import { QueuePresets } from './QueuePresets';
import type { Printer, PrinterOption } from '../types/cups';
import { booleanChoices, changedDefaults, defaultTabs, optionValue, optionsForTab, selectableChoice, type DefaultsTab } from '../utils/queueDefaults';

interface Props {
  printer: Pick<Printer, 'name' | 'info'>;
  portable?: boolean;
  onCancel: () => void;
  onSaved: () => void;
}

const fieldStyle = 'w-full min-w-0 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-60';

function defaultsFrom(options: PrinterOption[]) {
  return Object.fromEntries(options.map(option => [option.key, optionValue(option)]));
}

export function QueueDefaultsPage({ printer, onCancel, onSaved, portable = false }: Props) {
  const [options, setOptions] = useState<PrinterOption[]>([]);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [useQueueDefaults, setUseQueueDefaults] = useState<ReadonlySet<string>>(new Set());
  const [tab, setTab] = useState<DefaultsTab>('quick');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const errorBox = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const changes = changedDefaults(options, saved, draft, portable ? useQueueDefaults : undefined);
  const count = Object.keys(changes).length;
  const active = defaultTabs.find(item => item.id === tab) ?? defaultTabs[0];
  const visible = optionsForTab(options, tab, query);

  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    let current = true;
    api.getPrinterOptions(printer.name).then(result => {
      if (!current) return;
      const defaults = defaultsFrom(result.general);
      setOptions(result.general);
      setSaved(defaults);
      setDraft(defaults);
      setUseQueueDefaults(new Set());
    }).catch(err => {
      if (current) setLoadError(err instanceof Error ? err.message : 'Could not load queue defaults.');
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [printer.name, loadVersion]);

  useEffect(() => {
    if (saveError || loadError) errorBox.current?.focus();
  }, [saveError, loadError]);

  const update = (option: PrinterOption, value: string) => {
    if (!selectableChoice(option, value)) return;
    setDraft(previous => ({ ...previous, [option.key]: value }));
    setUseQueueDefaults(previous => { const next = new Set(previous); next.delete(option.key); return next; });
    setSaveError(null); setMessage('');
  };

  const save = async () => {
    if (inFlight.current || loading || loadError || !count) return;
    inFlight.current = true;
    setSaving(true);
    setSaveError(null);
    let accepted = false;
    try {
      await api.setPrinterOptions(printer.name, changes);
      accepted = true;
      const latest = await api.getPrinterOptions(printer.name);
      const values = defaultsFrom(latest.general);
      const mismatch = latest.printer_name !== printer.name ||
        Object.entries(changes).some(([key, value]) => !latest.general.some(o => o.key === key && o.driver_default === value && (!portable || o.current_value === value)));
      if (mismatch) {
        if (latest.printer_name === printer.name) {
          setOptions(latest.general);
          setSaved(values);
          setDraft({ ...values, ...Object.fromEntries(latest.general.flatMap(option => {
            const value = changes[option.key];
            return value !== undefined && selectableChoice(option, value) ? [[option.key, value]] : [];
          })) });
        }
        setSaveError('CUPS did not confirm every change. Review the values here before trying again.');
      } else if (portable) {
        setOptions(latest.general); setSaved(values); setDraft(values); setUseQueueDefaults(new Set());
        setMessage('Defaults saved and verified.');
      } else {
        onSaved();
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Unknown error';
      if (portable) {
        try {
          const latest = await api.getPrinterOptions(printer.name);
          if (latest.printer_name === printer.name) {
            const values = defaultsFrom(latest.general);
            setOptions(latest.general); setSaved(values);
            setDraft({ ...values, ...Object.fromEntries(latest.general.flatMap(option => {
              const value = changes[option.key];
              return value !== undefined && selectableChoice(option, value) ? [[option.key, value]] : [];
            })) });
            setUseQueueDefaults(new Set(Object.keys(changes)));
          }
        } catch { /* Preserve current draft until the user reloads. */ }
      }
      setSaveError(accepted ? `CUPS accepted the save, but the result could not be verified. ${reason}` : `Could not confirm all defaults. ${reason}`);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const testPrint = async () => {
    if (inFlight.current || count || loading || loadError || saveError) return;
    inFlight.current = true; setSaving(true); setMessage('');
    try {
      const result = await api.printTestPage(printer.name);
      setMessage(`Test page submitted to CUPS (job ${result.job_id}).`);
    } catch (err) {setMessage('Could not send test page: '+(err instanceof Error ? err.message : 'Unknown error'));}
    finally {inFlight.current = false; setSaving(false);}
  };

  return (
    <section aria-labelledby="queue-defaults-heading" className={`mx-auto max-w-5xl ${portable ? "portable-defaults space-y-3" : "space-y-5"}`}>
      <div className={portable ? "flex items-center gap-2" : "space-y-5"}>
      <button type="button" onClick={onCancel} disabled={saving}
        className="inline-flex shrink-0 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-semibold text-brand-700 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-slate-800 disabled:opacity-60">
        <ArrowLeft size={17} aria-hidden="true" /> Print queues
      </button>
      <div className="flex min-w-0 items-start gap-3">
        {!portable && <span className="grid size-10 shrink-0 place-items-center rounded-md bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
          <Sliders className="size-5" aria-hidden="true" />
        </span>}
        <div className="min-w-0">
          <h2 id="queue-defaults-heading" ref={heading} tabIndex={-1} className={portable ? "break-words text-lg font-semibold tracking-tight" : "text-2xl font-semibold tracking-tight"}>{portable ? printer.info || printer.name : "Queue Defaults"}</h2>
          {!portable && <p className="mt-1 break-words text-sm text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{printer.info || printer.name}</span>
            {printer.info && printer.info !== printer.name && <span className="ml-2 text-slate-500 dark:text-slate-400">({printer.name})</span>}
          </p>}
          {portable ? (printer.info && printer.info !== printer.name && <p className="break-all text-xs text-slate-500 dark:text-slate-400">{printer.name}</p>) : <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Saved on the selected CUPS queue. Existing per-user overrides and saved app presets remain unchanged; network clients may inherit only some settings.</p>}
        </div>
      </div>

      </div>
      {message && <p role="status" className="rounded-md border border-slate-200 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-800">{message}</p>}
      {!loading && !loadError && <QueuePresets compact={portable} printer={printer} options={options} draft={draft} changes={changes} disabled={saving}
        onBusy={busy => { inFlight.current = busy; setSaving(busy); }}
        onApplied={latest => {
          const values = defaultsFrom(latest);
          setOptions(latest); setSaved(values); setDraft(values); setUseQueueDefaults(new Set()); setSaveError(null); setMessage('');
        }} onUnverified={() => {
          setLoading(true); setLoadError(null); setLoadVersion(v => v + 1);
        }} />}

      <form onSubmit={event => { event.preventDefault(); void save(); }} className="overflow-clip rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
        <div role="tablist" aria-label="Queue defaults sections" className="flex overflow-x-auto border-b border-slate-200 bg-slate-50 px-3 dark:border-slate-700 dark:bg-slate-900/50">
          {defaultTabs.map((item, index) => (
            <button key={item.id} ref={el => { tabs.current[index] = el; }} type="button"
              role="tab" id={`defaults-tab-${item.id}`} aria-controls={`defaults-panel-${item.id}`}
              aria-selected={item.id === tab} tabIndex={item.id === tab ? 0 : -1} onClick={() => setTab(item.id)}
              onKeyDown={event => {
                const last = defaultTabs.length - 1;
                const next = event.key === 'ArrowRight' ? (index + 1) % defaultTabs.length
                  : event.key === 'ArrowLeft' ? (index + last) % defaultTabs.length
                  : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1;
                if (next < 0) return;
                event.preventDefault();
                setTab(defaultTabs[next].id);
                tabs.current[next]?.focus();
              }}
              className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500 ${item.id === tab ? 'border-brand-600 text-brand-700 dark:border-brand-400 dark:text-brand-300' : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'}`}>
              {item.label}
            </button>
          ))}
        </div>

        {(loadError || saveError) && (
          <div ref={errorBox} tabIndex={-1} role="alert" className="m-4 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 break-words">
              {loadError || saveError}
              {loadError && (
                <button type="button" className="ml-2 font-semibold underline" onClick={() => {
                  setLoadError(null); setLoading(true); setLoadVersion(value => value + 1);
                }}>Try again</button>
              )}
            </div>
          </div>
        )}

        {defaultTabs.map(item => (
          <div key={item.id} hidden={item.id !== tab} id={`defaults-panel-${item.id}`} role="tabpanel" aria-labelledby={`defaults-tab-${item.id}`}>
            {item.id === tab && (
              <div className={portable ? "p-3" : "min-h-64 p-4 sm:p-6"} aria-busy={loading || saving}>
                {!portable && <><h3 className="text-base font-semibold">{active.label}</h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{active.description}</p></>}

                {tab === 'advanced' && options.length > 0 && (
                  <div className="mt-4 max-w-md">
                    <label htmlFor="defaults-search" className="mb-1 block text-sm font-semibold">Search driver options</label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <input id="defaults-search" type="search" className={`${fieldStyle} pl-9`} value={query}
                        onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
                        onChange={event => setQuery(event.target.value)} placeholder="Search settings or available values" />
                    </div>
                  </div>
                )}

                {loading ? <p role="status" className="mt-6 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Reading saved defaults…</p>
                  : loadError ? null
                  : visible.length === 0 ? (
                    <p className="mt-6 rounded-md border border-dashed border-slate-200 p-4 text-sm text-slate-600 dark:border-slate-600 dark:text-slate-300">
                      {options.length === 0 ? 'This queue does not expose configurable defaults.'
                        : tab === 'advanced' && query.trim() ? 'No driver options match that search.'
                        : tab === 'quick' ? 'No common defaults found. Check the other tabs for this queue’s options.'
                        : 'This queue does not expose settings in this section.'}
                    </p>
                  ) : (
                    <div className={portable && tab === "quick" ? "portable-quick-grid" : "mt-4 divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-700 dark:border-slate-700"}>
                      {visible.map(option => {
                        const value = draft[option.key] ?? '';
                        const binary = booleanChoices(option);
                        const choices = option.choices.filter(choice => selectableChoice(option, choice.name));
                        const shown = choices.some(choice => choice.name === value);
                        const id = `default-input-${option.key}`;
                        const changed = Object.hasOwn(changes, option.key);
                        const quickPortable = portable && tab === 'quick';
                        const userOverride = !!option.driver_default && !!option.current_value && option.driver_default !== option.current_value;
                        const alignUser = portable && userOverride && !changed && selectableChoice(option, option.driver_default!) && (
                          <button type="button" disabled={saving} className="shrink-0 text-xs font-semibold text-brand-700 underline dark:text-brand-300"
                            title={`Current user setting: ${option.choices.find(c => c.name === option.current_value)?.label || option.current_value}. Save to align it with this queue default.`}
                            aria-label={`Use queue default for ${option.display_name || option.key}`}
                            onClick={() => {
                              setDraft(previous => ({ ...previous, [option.key]: option.driver_default! }));
                              setUseQueueDefaults(previous => new Set([...previous, option.key]));
                              setSaveError(null); setMessage('');
                            }}>Use queue default</button>
                        );
                        const notes = <>
                          {changed && <span className="text-xs font-medium text-brand-700 dark:text-brand-300">Changed</span>}
                          {!option.driver_default && <p className="text-xs text-amber-700 dark:text-amber-400">Queue default could not be read; displayed value may be a user override.</p>}
                          {!portable && userOverride && <div className="text-xs text-amber-700 dark:text-amber-400">This user has a different value ({option.current_value}); it will not be changed.</div>}
                          {!quickPortable && alignUser}
                        </>;
                        return (
                          <div key={option.key} className={quickPortable ? "portable-quick-field min-w-0" : "grid min-w-0 gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,21rem)] sm:items-center sm:gap-6"}>
                            <div className="min-w-0">
                              <div className={quickPortable ? "flex min-w-0 flex-wrap items-baseline justify-between gap-x-2" : "contents"}>
                                <label htmlFor={id} className="block min-w-0 break-words text-sm font-semibold">{option.display_name || option.key}</label>
                                {quickPortable && alignUser}
                              </div>
                              {tab === 'advanced' && <p className="break-all font-mono text-xs text-slate-500 dark:text-slate-400">{option.key}</p>}
                              {!quickPortable && notes}
                            </div>
                            {binary && shown ? (
                              <div className={quickPortable ? "portable-quick-switch flex items-center gap-2" : "flex items-center gap-2"}>
                                <input id={id} type="checkbox" role="switch" disabled={saving}
                                  className="size-4 accent-brand-600 focus-visible:outline-2 focus-visible:outline-brand-500"
                                  checked={value === binary.on.name}
                                  onChange={event => update(option, event.target.checked ? binary.on.name : binary.off.name)} />
                                <span className="text-sm text-slate-600 dark:text-slate-300">{value === binary.on.name ? binary.on.label : binary.off.label}</span>
                              </div>
                            ) : (
                              <select id={id} className={fieldStyle} value={value} disabled={saving || choices.length === 0}
                                onChange={event => update(option, event.target.value)}>
                                {!shown && <option value={value} disabled>{value ? `Current: ${value}` : 'No current value reported'}</option>}
                                {choices.map(choice => <option key={choice.name} value={choice.name}>{choice.label || choice.name}</option>)}
                              </select>
                            )}
                            {quickPortable && <div className="min-w-0 break-words">{notes}</div>}
                          </div>
                        );
                      })}
                    </div>
                  )}
              </div>
            )}
          </div>
        ))}

        <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900 sm:px-6">
          <p aria-live="polite" className="text-sm text-slate-600 dark:text-slate-300">
            {count > 0 ? `${count} unsaved ${count === 1 ? 'change' : 'changes'}` : portable ? '' : 'No unsaved changes'}
          </p>
          <div className="flex flex-wrap gap-2">
            {portable && <button type="button" onClick={()=>void testPrint()} disabled={saving || loading || !!loadError || !!saveError || !!count}
              className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700"><PrintIcon size={16}/> Test print</button>}
            <button type="button" disabled={saving} onClick={onCancel}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700">Cancel</button>
            <button type="submit" disabled={!count || saving || loading || !!loadError}
              className="inline-flex items-center gap-2 rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
              {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
              {saving ? 'Saving…' : 'Save Defaults'}
            </button>
          </div>
        </footer>
      </form>
    </section>
  );
}
