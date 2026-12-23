import React from 'react';
import { ChevronDown } from 'lucide-react';

type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
  /** Classes for the wrapper, such as a width. */
  wrapperClassName?: string;
  /** Smaller text and height, for dropdowns in forms and lists. */
  compact?: boolean;
};

// Every dropdown in the app is this component, so its look is defined here
// once: a native select, with the browser's arrow replaced by a chevron that
// has room to breathe, so it looks the same in every browser.
const BASE =
  'w-full appearance-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-600 cursor-pointer disabled:opacity-50 disabled:cursor-default';
const SIZES = {
  // Matches the other 36px-tall toolbar controls.
  regular: { select: 'h-9 pl-3 pr-8 text-sm', chevron: 'right-2.5 h-3.5 w-3.5' },
  compact: { select: 'h-8 pl-2.5 pr-7 text-xs', chevron: 'right-2 h-3 w-3' },
};

/** The app's dropdown: use it for every select, so they all look alike. */
export const Select: React.FC<SelectProps> = ({
  wrapperClassName = '',
  className = '',
  compact = false,
  children,
  ...props
}) => {
  const size = SIZES[compact ? 'compact' : 'regular'];
  return (
    <div className={`relative inline-flex ${wrapperClassName}`}>
      <select {...props} className={`${BASE} ${size.select} ${className}`}>
        {children}
      </select>
      <ChevronDown
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 ${size.chevron}`}
        aria-hidden="true"
      />
    </div>
  );
};
