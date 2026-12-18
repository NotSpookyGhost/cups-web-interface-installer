import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Where the failure happened, as the message names it, such as "the Logs tab". */
  where: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches a crash in part of the page, so one bug shows a message there and
 * leaves the rest of the app working, rather than blanking the whole page.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`Crash in ${this.props.where}:`, error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div
        role="alert"
        className="p-6 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-sm text-red-800 dark:text-red-200"
      >
        <div className="flex items-center gap-2 font-semibold">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          Something went wrong in {this.props.where}.
        </div>
        <p className="mt-1 text-xs text-red-700 dark:text-red-300 font-mono break-words">{error.message}</p>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-lg bg-white dark:bg-slate-800 border border-red-200 dark:border-red-800 hover:bg-red-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-lg bg-white dark:bg-slate-800 border border-red-200 dark:border-red-800 hover:bg-red-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Reload the page
          </button>
        </div>
      </div>
    );
  }
}
