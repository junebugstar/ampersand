import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ampersand recovered from render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="flex min-h-screen items-center justify-center p-6"
          style={{ backgroundColor: 'var(--background)', color: 'var(--foreground)' }}
        >
          <div
            className="w-full max-w-md rounded-lg border p-6 shadow-xl"
            style={{ backgroundColor: 'var(--sidebar)', borderColor: 'var(--border)' }}
          >
            <h1 className="font-serif-display text-xl font-semibold">
              Something interrupted the editor
            </h1>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--muted-foreground)' }}>
              Your recent document is safely saved locally in this browser/app. Click below to
              return to the workspace.
            </p>
            {this.state.message && (
              <p
                className="mt-3 rounded border px-3 py-2 font-mono-tabular text-xs break-words"
                style={{ borderColor: 'var(--border)', color: 'var(--muted-foreground)' }}
              >
                {this.state.message}
              </p>
            )}
            <div className="mt-5 flex items-center gap-3">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="inline-flex h-9 items-center rounded-md px-4 text-sm font-medium cursor-pointer bg-[#77817F] text-[#000000] hover:bg-[#5E6467] hover:text-[#F4F6F4]"
              >
                Recover view
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium cursor-pointer hover:bg-[#393F3F]"
                style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
              >
                Reload app
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
