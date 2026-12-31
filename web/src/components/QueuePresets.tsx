import { useEffect, useRef, useState } from 'react';
import { Bookmark, Check, Plus, Trash2, Download, Upload } from 'lucide-react';
import { api, type QueuePreset, type BuiltinPreset } from '../api/client';
import type { Printer, PrinterOption } from '../types/cups';
import { selectableChoice } from '../utils/queueDefaults';

interface Props {
  compact?: boolean;
  printer: Pick<Printer, 'name' | 'info'>;
  options: PrinterOption[];
  draft: Record<string, string>;
  changes: Record<string, string>;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onApplied: (options: PrinterOption[]) => void;
  onUnverified: () => void;
}
const button = 'rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700';
const primary = 'rounded-md bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50';
const safeKey = (key: string) => !/password|passcode|pin|account|username|userid|auth|credential|secureprint|jobname|jobowner|billing/i.test(key.replace(/[ _-]/g, ""));
const compactNotice = (notice: string) => notice.replace('Uses the driver’s 2-sided option. Binding stays unchanged; check the binding edge in the print dialog.', 'Binding unchanged; check edge in print dialog.');
const errorText = (err: unknown) => err instanceof Error ? err.message : 'Unexpected error.';
export function QueuePresets({ compact = false, printer, options, draft, changes, disabled, onBusy, onApplied, onUnverified }: Props) {
  const [data, setData] = useState<{ portable: boolean; presets: QueuePreset[] }>();
  const [builtins, setBuiltins] = useState<BuiltinPreset[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [creating, setCreating] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const [name, setName] = useState('');
  const [keys, setKeys] = useState<string[]>([]);
  const [remove, setRemove] = useState<string | null>(null);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    api.getPresets().then(result => { if (active) setData(result); }).catch(err => {
      if (active) setError(errorText(err));
    });
    api.getBuiltinPresets(printer.name).then(result => {if (active) setBuiltins(result);}).catch(err => {if (active && !data) setError(errorText(err));});
    return () => { active = false; };
  }, [reload, printer.name]);
  const available = options.filter(o => !!o.driver_default && safeKey(o.key) && safeKey(o.display_name) && typeof draft[o.key] === 'string' && selectableChoice(o,draft[o.key]));
  const pending = Object.keys(changes).length > 0;
  const start = () => {
    if (running.current || disabled) return false;
    running.current = true; setBusy(true); onBusy(true); setError(''); setMessage(''); return true;
  };
  const end = () => { running.current = false; setBusy(false); onBusy(false); };
  const save = async () => {
    if (!keys.length || !name.trim() || !start()) return;
    try {
      const captured = Object.fromEntries(available.filter(o => keys.includes(o.key)).map(o => [o.key,draft[o.key]]));
      const result = await api.createPreset(printer.name, { name: name.trim(), options: captured });
      setData(d => d ? { ...d, presets: [...d.presets,result] } : d);
      setCreating(false); setShowSaved(true); setMessage('Preset saved.'); setName('');
    } catch (err) { setError(errorText(err)); } finally { end(); }
  };
  const apply = async (preset: QueuePreset | BuiltinPreset) => {
    if (pending || !start()) return;
    try {
      const result = await api.applyPreset(printer.name,"id" in preset ? preset.id : preset.name, "id" in preset);
      if (result.options.printer_name !== printer.name) throw new Error('The queue changed. Reload its defaults.');
      onApplied(result.options.general);
      setMessage((result.changed ? `Applied ${preset.name}. CUPS confirmed ${result.changed} changed defaults.` : `${preset.name} is already applied.`) + (result.notice ? ` ${compact ? compactNotice(result.notice) : result.notice}` : ""));
    } catch (err) {
      setError(errorText(err));
      // An unsuccessful verification is not an assurance that CUPS made no changes.
      // Keep the result visible; the user can reload the queue to inspect its state.
    } finally { end(); }
  };
  const exportPreset = (preset: QueuePreset) => {
    const blob = new Blob([JSON.stringify({version: 1, presets: [{name: preset.name, options: preset.options}]}, null, 2) + "\n"], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = (preset.name.replace(/[^a-z0-9 _-]/gi, '').trim().slice(0, 70) || 'CUPS-preset') + '.json';
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const importPreset = async (file: File) => {
    if (!start()) return;
    try {
      if (file.size > 1024 * 1024) throw new Error('Preset file is too large.');
      const result = await api.importPreset(JSON.parse(await file.text()));
      setData(d => d ? {...d, presets: [...d.presets, result]} : d);
      setShowSaved(true); setMessage('Preset imported. Printer defaults have not changed.');
    } catch(err) {setError(errorText(err));} finally {end();}
  };
  const deletePreset = async () => {
    if (remove === null || !start()) return;
    try {
      await api.deletePreset(remove);
      setData(d => d ? { ...d, presets: d.presets.filter(p => p.name !== remove) } : d);
      setRemove(null); setMessage('Preset deleted.');
    } catch (err) { setError(errorText(err)); } finally { end(); }
  };
  if (!data && error === "Presets are available in the desktop app.") return null;
  return <div className={`rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800 ${compact ? "portable-presets p-3" : "p-4"}`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 font-semibold"><Bookmark size={17} aria-hidden="true"/> {compact ? "Presets" : "Quick-deploy presets"}</h3>
        {!compact && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{data?.portable ? 'Saved in the folder beside the portable app. Take them with you.' : 'Reusable queue defaults. Apply only to compatible queues.'}</p>}
      </div>
      {data && <div className="flex flex-wrap gap-2"><input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importPreset(f);}}/>
      <button type="button" className={button} disabled={disabled || busy} onClick={()=>fileInput.current?.click()}><Upload size={14} className="mr-1 inline"/> Import preset</button>
      <button type="button" className={button} disabled={disabled || busy || !available.length} onClick={() => {
        setCreating(!creating);setName('');setKeys(available.filter(o => !pending || Object.hasOwn(changes,o.key)).map(o => o.key));setMessage('');setError('');
      }}><Plus size={14} className="mr-1 inline" /> Create preset</button></div>}
    </div>
    {error && <div role="alert" className="mt-3 rounded-md bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">{error} <button type="button" className="underline" disabled={busy || disabled} onClick={() => {setError(''); setReload(v => v+1); onUnverified();}}>Reload</button></div>}
    {message && <p role="status" className="mt-3 flex gap-2 text-sm text-brand-700 dark:text-brand-300"><Check size={16}/>{message}</p>}
    {builtins.length > 0 && <div className="mt-4">
      {!compact && <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Included presets</p>}
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">{builtins.map(p=><li key={p.id} className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 p-3 dark:border-slate-700">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{p.name}</p>
          {(p.unsupported.length > 0 || !compact) && <p className="text-xs text-slate-500">{p.unsupported.length ? 'Unsupported: '+p.unsupported.join(', ') : 'Compatible'}</p>}
          {!compact && !p.unsupported.length && p.notice && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{p.notice}</p>}
        </div>
        <span className={compact && !p.unsupported.length && p.notice ? "portable-preset-info relative inline-flex shrink-0" : "contents"}>
          <button type="button" className={primary} disabled={!!p.unsupported.length || pending || disabled || busy || creating} aria-label={`Apply ${p.name}`} aria-describedby={compact && !p.unsupported.length && p.notice ? `preset-notice-${p.id}` : undefined} onClick={()=>void apply(p)}>{compact ? "Apply" : "Apply preset"}</button>
          {compact && !p.unsupported.length && p.notice && <span id={`preset-notice-${p.id}`} role="tooltip" className="portable-preset-tooltip rounded-md border border-slate-300 bg-white p-2 text-xs text-slate-800 shadow-lg dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">{compactNotice(p.notice)}</span>}
        </span>
      </li>)}</ul>
    </div>}
    {data && <>
      {pending && <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">{compact ? "Save or cancel changes to apply a preset." : "Save or cancel your unsaved queue changes before deploying a preset. You can capture the draft below."}</p>}
      {!compact && !data.presets.length && !creating && <p className="mt-3 text-sm text-slate-500">No saved presets yet.</p>}
      {!compact && data.presets.length > 0 && <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Saved presets</p>}
      {compact && data.presets.length > 0 && <button type="button" aria-expanded={showSaved} aria-controls="portable-saved-presets" className="mt-2 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300" onClick={()=>setShowSaved(v=>!v)}>{showSaved ? "Hide" : "Show"} saved presets ({data.presets.length})</button>}
      <ul id={compact ? "portable-saved-presets" : undefined} hidden={compact && !showSaved} className={compact ? "portable-saved-presets space-y-2" : "mt-3 space-y-2"}>
        {data.presets.map(p => {
          const unsupported = Object.entries(p.options).filter(([key,value]) => !options.some(o => o.key === key && safeKey(o.key) && safeKey(o.display_name) && selectableChoice(o,value)));
          const compatible = unsupported.length === 0;
          return <li key={p.name} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 p-3 dark:border-slate-700">
            <div className="min-w-0 flex-1"><div className="break-words text-sm font-semibold">{p.name}</div><p className="break-words text-xs text-slate-500 dark:text-slate-400">{Object.keys(p.options).length} defaults · {compatible ? 'Compatible' : `Unsupported: ${unsupported.map(([k])=>k).join(', ')}`}</p>
              <details className="mt-1 text-xs text-slate-600 dark:text-slate-300"><summary>View settings</summary><ul className="mt-1 space-y-1">{Object.entries(p.options).map(([k,v])=><li key={k}>{options.find(o=>o.key===k)?.display_name || k}: {options.find(o=>o.key===k)?.choices.find(c=>c.name===v)?.label || v}</li>)}</ul></details>
            </div>
            <button type="button" className={primary} disabled={!compatible || pending || disabled || busy || creating} aria-label={`Apply ${p.name} to ${printer.name}`} onClick={()=>void apply(p)}>{compact ? "Apply" : "Apply preset"}</button>
            <button type="button" className={button} disabled={disabled || busy} aria-label={`Export ${p.name}`} onClick={()=>exportPreset(p)}><Download size={15}/> Export</button>
            <button type="button" className={button} disabled={disabled || busy} aria-label={`Delete ${p.name}`} onClick={()=>setRemove(p.name)}><Trash2 size={15}/></button>
          </li>;
        })}
      </ul>
      {remove !== null && <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border p-3"><p className="flex-1 text-sm">Delete “{remove}”? Printer defaults will not change.</p><button type="button" className={button} disabled={busy} onClick={()=>setRemove(null)}>Cancel</button><button type="button" className={primary} disabled={busy || disabled} onClick={()=>void deletePreset()}>Delete</button></div>}
      {creating && <div className="mt-4 space-y-3 rounded-md border border-slate-200 p-3 dark:border-slate-700">
        <label className="block text-sm font-semibold" htmlFor="preset-name">Preset name</label>
        <input id="preset-name" className="w-full rounded-md border border-slate-300 bg-transparent p-2 text-sm dark:border-slate-600" value={name} maxLength={100} onChange={e=>setName(e.target.value)} placeholder="e.g. Office monochrome duplex" disabled={busy}/>
        <div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-medium">Select defaults to include ({keys.length})</p><div className="flex gap-2"><button type="button" className={button} disabled={busy} onClick={()=>setKeys(available.map(o=>o.key))}>All</button><button type="button" className={button} disabled={busy} onClick={()=>setKeys([])}>None</button></div></div>
        <div className="max-h-56 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-700">
          {available.map(o=><label key={o.key} className="flex items-start gap-2 py-2 text-sm"><input type="checkbox" checked={keys.includes(o.key)} disabled={busy} onChange={e=>setKeys(k=>e.target.checked?[...k,o.key]:k.filter(x=>x!==o.key))}/><span className="min-w-0 break-words">{o.display_name || o.key}: {o.choices.find(c=>c.name===draft[o.key])?.label || draft[o.key]}</span></label>)}
        </div>
        <p className="text-xs text-slate-500">Only selected supported choices are stored. Credentials and hardware accessory settings are excluded.</p>
        <div className="flex justify-end gap-2"><button type="button" className={button} disabled={busy} onClick={()=>setCreating(false)}>Cancel</button><button type="button" className={primary} disabled={busy || disabled || !name.trim() || !keys.length} onClick={()=>void save()}>Save preset</button></div>
      </div>}
    </>}
  </div>;
}
