import React from 'react';
import { ChevronDown } from 'lucide-react';

type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
  /** Classes for the wrapper, such as a width. */
  wrapperClassName?: string;
};

/**
 * A native select with the browser's arrow replaced by a chevron that has room
 * to breathe, so it looks the same in every browser and matches the other
 * 36px-tall controls.
 */
export const Select: React.FC<SelectProps> = ({ wrapperClassName = '', className = '', children, ...props }) => (
  <div className={`relative inline-flex ${wrapperClassName}`}>
    <select
      {...props}
      className={`h-9 w-full appearance-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-3 pr-8 text-sm font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer disabled:opacity-50 disabled:cursor-default ${className}`}
    >
      {children}
    </select>
    <ChevronDown
      className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500 dark:text-slate-400"
      aria-hidden="true"
    />
  </div>
);
