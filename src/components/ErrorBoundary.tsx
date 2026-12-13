import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  details: string | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', details: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = 'Something went wrong while loading your workspace.';
    let details: string | null = error?.message || null;

    if (error?.message) {
      try {
        const parsed = JSON.parse(error.message);
        if (parsed && typeof parsed === 'object' && 'operationType' in parsed) {
          const rawErr = String(parsed.error || '');
          if (rawErr.toLowerCase().includes('permission')) {
            message = 'Database access was denied by security rules. Please sign in again.';
          } else {
            message = `Could not complete database ${parsed.operationType} operation.`;
          }
          details = rawErr;
        }
      } catch {
        message = error.message;
        details = null;
      }
    }

    return { hasError: true, message, details };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Vigilytics ErrorBoundary caught:', error, info.componentStack);
  }

  handleReload = (): void => {
    this.setState({ hasError: false, message: '', details: null });
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh w-screen bg-[#09090b] text-zinc-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-[#111113] border border-zinc-800 p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-zinc-300 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <h1 className="text-base font-semibold text-white">Application Error</h1>
              <p className="text-sm text-zinc-400 leading-relaxed">{this.state.message}</p>
              {this.state.details && (
                <p className="text-xs font-mono text-zinc-500 break-words pt-1">
                  {this.state.details}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={this.handleReload}
            className="w-full py-2.5 rounded-xl bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Reload Vigilytics</span>
          </button>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
