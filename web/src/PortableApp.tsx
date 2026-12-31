import { useEffect, useRef, useState } from 'react';
import { Printer as PrintIcon, RefreshCw, Search, ChevronRight, Loader2 } from 'lucide-react';
import { api } from './api/client';
import type { Printer } from './types/cups';
import { QueueDefaultsPage } from './components/QueueDefaultsPage';

type Queue = Pick<Printer, 'name' | 'info' | 'state'>;
const shown = (p: Queue) => p.info?.trim() || p.name;
const button = 'inline-flex items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700';
export default function PortableApp() {
  const [queues,setQueues] = useState<Queue[]>([]);
  const [loading,setLoading] = useState(true);
  const [selected,setSelected] = useState<Queue | null>(null);
  const [search,setSearch] = useState('');
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [printing,setPrinting] = useState<string | null>(null);
  const active = useRef(false);
  const request = useRef(0);
  const refresh = async () => {
    const seq = ++request.current;
    setLoading(true);setError('');
    try {
      const result = await api.getPortablePrinters();
      if (seq!==request.current) return;
      setQueues(result.sort((a,b)=>shown(a).localeCompare(shown(b)) || a.name.localeCompare(b.name)));
    } catch(err) {if(seq===request.current){setQueues([]);setError(err instanceof Error ? err.message : 'Could not load printers.');}}
    finally {if(seq===request.current)setLoading(false);}
  };
  useEffect(()=>{void refresh();return()=>{request.current++;};},[]);
  useEffect(()=>{
    const media=window.matchMedia('(prefers-color-scheme: dark)');
    const update=()=>document.documentElement.classList.toggle('dark',media.matches);
    update();media.addEventListener('change',update);
    return()=>media.removeEventListener('change',update);
  },[]);
  const test = async (q:Queue) => {
    if(active.current || loading)return;
    active.current=true;setPrinting(q.name);setNotice('');setError('');
    try {
      const result=await api.printTestPage(q.name);
      setNotice(`Test page submitted to ${shown(q)} (CUPS job ${result.job_id}).`);
    } catch(err){setError(err instanceof Error ? err.message : 'Could not submit test page.');}
    finally{active.current=false;setPrinting(null);}
  };
  return <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
    <header className="border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-600 text-white"><PrintIcon size={18}/></span>
        <h1 className="text-base font-semibold tracking-tight">CUPS Web UI <span className="text-brand-700 dark:text-brand-400">Portable</span></h1>
      </div>
    </header>
    <main className="mx-auto max-w-5xl p-3 sm:px-4">
      {selected ? <QueueDefaultsPage key={selected.name} printer={selected} portable
        onCancel={()=>{setSelected(null);setNotice('');void refresh();}} onSaved={()=>{}} /> :
        <section aria-label="Local print queues" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><h2 className="text-lg font-semibold tracking-tight">Select a printer</h2></div>
            <button type="button" className={button} disabled={loading || printing!==null} onClick={()=>void refresh()}><RefreshCw size={16}/> Refresh</button>
          </div>
          <label className="relative block max-w-md">
            <span className="sr-only">Search printers</span><Search size={16} className="absolute left-3 top-3 text-slate-500"/>
            <input type="search" placeholder="Search printers" value={search} onChange={e=>setSearch(e.target.value)} className="w-full rounded-md border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm dark:border-slate-600 dark:bg-slate-900"/>
          </label>
          {notice && <p role="status" className="rounded-md bg-brand-50 p-3 text-sm text-brand-800 dark:bg-brand-950 dark:text-brand-300">{notice}</p>}
          {error && <p role="alert" className="rounded-md bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</p>}
          {loading ? <div role="status" className="flex gap-2 text-sm"><Loader2 size={16} className="animate-spin"/> Reading local printers…</div> :
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 bg-white dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-900">
            {queues.filter(q=>(shown(q)+' '+q.name).toLowerCase().includes(search.toLowerCase().trim())).map(q=><li key={q.name} className="flex items-stretch gap-1">
              <button type="button" aria-label={`Default options for ${shown(q)}`} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left hover:bg-brand-50 focus-visible:-outline-offset-2 disabled:opacity-50 dark:hover:bg-slate-800" disabled={printing!==null} onClick={()=>{setSelected(q);setNotice('');setError('');}}>
                <PrintIcon size={20} className="shrink-0 text-slate-500" aria-hidden="true"/>
                <span className="min-w-0 flex-1"><span className="block break-words font-semibold">{shown(q)}</span>{shown(q)!==q.name && <span className="block break-all text-xs text-slate-500">{q.name}</span>}</span>
                <span className="hidden text-sm font-semibold text-brand-700 sm:inline dark:text-brand-300">Default options</span><ChevronRight size={16} className="shrink-0 text-brand-700 dark:text-brand-300" aria-hidden="true"/>
              </button>
              <div className="flex items-center pr-3"><button type="button" aria-label={`Test print for ${shown(q)}`} className={button} disabled={printing!==null} onClick={()=>void test(q)}>{printing===q.name?<Loader2 size={15} className="animate-spin"/>:<PrintIcon size={15}/>} Test print</button></div>
            </li>)}
            {(!queues.length || !queues.some(q=>(shown(q)+' '+q.name).toLowerCase().includes(search.toLowerCase().trim()))) && <li className="p-6 text-sm text-slate-600 dark:text-slate-300">{queues.length?'No printers match your search.':'No local print queues found.'}</li>}
          </ul>}
        </section>}
    </main>
  </div>;
}
