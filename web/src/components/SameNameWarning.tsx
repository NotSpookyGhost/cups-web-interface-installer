import React from 'react';
import { AlertTriangle } from 'lucide-react';

/**
 * Says that other queues already show the name being typed, so print dialogs
 * would list them alike. It only informs: CUPS allows shared names, and some
 * sites use them on purpose.
 */
export const SameNameWarning: React.FC<{ id?: string; matches: { name: string }[] }> = ({ id, matches }) => {
  if (matches.length === 0) return null;
  const names = matches.map((m) => m.name);
  const listed = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
  return (
    <p id={id} className="mt-1 flex items-start gap-1.5 text-[13px] leading-snug text-amber-800 dark:text-amber-300">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
      <span>
        {matches.length === 1 ? 'Queue ' : `${matches.length} queues already use this name: `}
        <span className="font-mono text-xs">{listed}</span>
        {matches.length === 1 ? ' already uses this name, so the two' : ', so they'} will look the same in the print dialog.
      </span>
    </p>
  );
};
