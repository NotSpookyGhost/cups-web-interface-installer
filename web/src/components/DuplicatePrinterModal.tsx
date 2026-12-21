import React, { useState, useId, useRef } from 'react';
import { Copy, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { Printer } from '../types/cups';
import { api } from '../api/client';
import { DialogShell } from './DialogShell';
import { queueNameBytes, queueNameProblem, sanitizeQueueName, truncateQueueName } from '../utils/queueName';

interface DuplicatePrinterModalProps {
  /** Shown while true; stays mounted while it animates closed. */
  isOpen: boolean;
  /** The queue to copy. */
  printer: Printer;
  /** Names of all current queues, to catch a clash before asking the server. */
  existingNames: string[];
  onClose: () => void;
  /** Called once the copy exists, so the list can refresh. */
  onDuplicated: (newName: string) => void;
  /** Opens the details editor on the copy. */
  onEditCopy: (copy: Printer) => void;
}

/** Longest description (printer-info) CUPS stores, in bytes of UTF-8. */
const MAX_DESCRIPTION_BYTES = 127;

/** Suggests "<name>_copy", then "<name>_copy2"… until the name is free. */
function suggestName(source: string, existing: string[]): string {
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  // Leave room for a number, and count bytes: CUPS limits the name in UTF-8.
  const base = `${truncateQueueName(source, 119)}_copy`;
  let candidate = base;
  for (let i = 2; taken.has(candidate.toLowerCase()) && i < 1000; i++) {
    candidate = `${base}${i}`;
  }
  return candidate;
}

/**
 * Asks for a name (and optionally a different address) and creates a copy of
 * a queue. Give it a new `key` each time it opens, so each use starts from
 * the source queue's values, and keep it mounted while it closes so it can
 * animate out.
 */
export const DuplicatePrinterModal: React.FC<DuplicatePrinterModalProps> = ({
  isOpen,
  printer,
  existingNames,
  onClose,
  onDuplicated,
  onEditCopy,
}) => {
  const [name, setName] = useState(() => suggestName(printer.name, existingNames));
  const [description, setDescription] = useState(printer.info);
  const [uri, setUri] = useState(printer.uri);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    name: string;
    uri: string;
    description: string;
    sameDescription: boolean;
    warnings: string[];
  } | null>(null);
  const titleId = useId();
  const nameId = useId();
  const nameHintId = useId();
  const descriptionId = useId();
  const descriptionHintId = useId();
  const uriId = useId();
  const uriHintId = useId();
  // Escape, the backdrop and Cancel must not dismiss the dialog while the
  // copy is being made: the result, an error or the warnings would never be shown.
  const closeUnlessBusy = () => {
    if (!loading) onClose();
  };
  const composingRef = useRef(false);

  const trimmedName = sanitizeQueueName(name.trim());
  const nameBytes = queueNameBytes(trimmedName);
  const trimmedUri = uri.trim();
  const clash = existingNames.find((n) => n.toLowerCase() === trimmedName.toLowerCase());
  const addressChanged = trimmedUri !== printer.uri.trim();
  const trimmedDescription = description.trim();
  const descriptionChanged = trimmedDescription !== printer.info.trim();
  const descriptionBytes = queueNameBytes(trimmedDescription);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nameProblem = trimmedName ? queueNameProblem(trimmedName) : 'Enter a name for the copy.';
    if (nameProblem) {
      setError(nameProblem);
      return;
    }
    if (clash) {
      setError(`A queue named "${clash}" already exists. CUPS ignores upper and lower case in queue names.`);
      return;
    }
    if (descriptionBytes > MAX_DESCRIPTION_BYTES) {
      setError(
        `The description is ${descriptionBytes} bytes long; CUPS allows ${MAX_DESCRIPTION_BYTES}. Letters outside the basic Latin alphabet take 2 to 4 bytes each.`,
      );
      return;
    }
    if (!trimmedUri) {
      setError('Enter the printer address, or restore the original one.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.duplicatePrinter(printer.name, trimmedName, {
        ...(addressChanged ? { uri: trimmedUri } : {}),
        ...(descriptionChanged ? { description: trimmedDescription } : {}),
      });
      setResult({
        name: res.name,
        uri: trimmedUri,
        description: trimmedDescription || res.name,
        sameDescription: !descriptionChanged,
        warnings: res.warnings ?? [],
      });
      onDuplicated(res.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to duplicate the printer queue');
    } finally {
      setLoading(false);
    }
  };

  const handleEditCopy = () => {
    if (!result) return;
    onClose();
    onEditCopy({
      ...printer,
      name: result.name,
      uri: result.uri,
      info: result.description,
      is_default: false,
      queued_jobs_count: 0,
      alerts: undefined,
      diagnostic: undefined,
    });
  };

  const inputClass =
    'w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white placeholder-slate-500 dark:placeholder-slate-400 font-mono focus:outline-none focus:ring-2 focus:ring-brand-600';

  return (
    <DialogShell
      open={isOpen}
      onClose={closeUnlessBusy}
      variant="modal"
      labelledBy={titleId}
      layerClassName="flex items-center justify-center p-4"
      backdropClassName="bg-slate-950/50 backdrop-blur-xs"
      panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-5"
    >
        <div className="flex items-start space-x-4">
          <div className="w-11 h-11 rounded-2xl bg-brand-50 dark:bg-brand-950/60 border border-brand-200 dark:border-brand-900/60 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0">
            {result ? (
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Copy className="w-5 h-5" aria-hidden="true" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h3 id={titleId} className="text-base font-bold text-slate-900 dark:text-white">
              {result ? 'Queue Duplicated' : 'Duplicate Printer Queue'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed break-words">
              {result ? (
                <>
                  <span className="font-semibold text-slate-900 dark:text-slate-200">"{result.name}"</span> was
                  created as a copy of "{printer.name}". The original was not changed.
                </>
              ) : (
                <>
                  Creates a new queue with the same driver, options and settings as{' '}
                  <span className="font-semibold text-slate-900 dark:text-slate-200">"{printer.name}"</span>. The
                  original is not changed.
                </>
              )}
            </p>
          </div>
        </div>

        {result ? (
          <>
            {result.warnings.length > 0 && (
              <div
                role="status"
                className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200 text-xs flex items-start space-x-2.5"
              >
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-semibold">Some settings could not be copied exactly. Check them on the copy:</p>
                  <ul className="list-disc pl-4 mt-1 space-y-0.5 break-words">
                    {result.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            {result.sameDescription && (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                The copy has the same description as the original, so the two look alike in print dialogs until you
                change one.
              </p>
            )}
            <div className="flex items-center justify-end space-x-3 pt-2">
              <button
                type="button"
                onClick={handleEditCopy}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Edit Details...
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-brand-600 hover:bg-brand-700 transition shadow-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor={nameId} className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Queue Name of the Copy <span className="text-rose-500">*</span>
              </label>
              <input
                id={nameId}
                aria-describedby={nameHintId}
                type="text"
                value={name}
                onChange={(e) => {
                  // While an input method is composing (Japanese, Chinese,
                  // Korean...), leave the text alone: changing it would break
                  // the composition. It is cleaned up when composing ends.
                  setName(composingRef.current ? e.target.value : sanitizeQueueName(e.target.value));
                  setError(null);
                }}
                onCompositionStart={() => {
                  composingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  composingRef.current = false;
                  setName(sanitizeQueueName(e.currentTarget.value));
                }}
                className={inputClass}
                autoComplete="off"
                spellCheck={false}
                required
              />
              <p id={nameHintId} className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                The queue's ID in CUPS. Spaces and / \ ' " ? # become _. Max 127 bytes
                {nameBytes > 100 ? ` (${nameBytes} used)` : ''}.
              </p>
            </div>

            <div>
              <label
                htmlFor={descriptionId}
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Description
              </label>
              <input
                id={descriptionId}
                aria-describedby={descriptionHintId}
                type="text"
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  setError(null);
                }}
                className={inputClass.replace(' font-mono', '')}
                autoComplete="off"
              />
              <p id={descriptionHintId} className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                The name people see when they print. Spaces and any language are fine.{' '}
                {descriptionChanged
                  ? ''
                  : 'It is the same as the original for now; change it so the two can be told apart.'}
              </p>
            </div>

            <div>
              <label htmlFor={uriId} className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Printer Address
              </label>
              <input
                id={uriId}
                aria-describedby={uriHintId}
                type="text"
                value={uri}
                onChange={(e) => {
                  setUri(e.target.value);
                  setError(null);
                }}
                className={inputClass}
                autoComplete="off"
                spellCheck={false}
              />
              <p id={uriHintId} className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {addressChanged ? (
                  <>
                    The copy will use this address. The driver and options still come from "{printer.name}", so the
                    other printer should be the same model.{' '}
                    <button
                      type="button"
                      onClick={() => setUri(printer.uri)}
                      className="font-semibold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
                    >
                      Use the original address
                    </button>
                  </>
                ) : (
                  <>
                    Same address as the original. Change it to point the copy at a different printer of the same
                    model.
                  </>
                )}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs">
              <p className="font-semibold">Not copied:</p>
              <ul className="list-disc pl-4 mt-1 space-y-0.5 leading-relaxed">
                <li>Print jobs and job history.</li>
                <li>Default-printer status and class membership.</li>
                <li>
                  A username or password saved in the address. CUPS does not reveal it, so
                  {addressChanged ? ' include it in the address above if the printer needs one.' : ' type the full address above if the original has one.'}
                </li>
              </ul>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs break-words"
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-end space-x-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-brand-600 hover:bg-brand-700 disabled:opacity-50 transition shadow-xs cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Duplicating...</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Duplicate</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
    </DialogShell>
  );
};
