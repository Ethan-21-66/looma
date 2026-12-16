'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, ChevronDown, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';

interface LocalErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  description?: string;
}

interface LocalErrorBoundaryState {
  hasError: boolean;
  technicalDetails: string | null;
  showDetails: boolean;
}

export class LocalErrorBoundary extends Component<
  LocalErrorBoundaryProps,
  LocalErrorBoundaryState
> {
  state: LocalErrorBoundaryState = {
    hasError: false,
    technicalDetails: null,
    showDetails: false,
  };

  static getDerivedStateFromError(error: Error): LocalErrorBoundaryState {
    return {
      hasError: true,
      technicalDetails: error?.message || null,
      showDetails: false,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('LocalErrorBoundary caught:', error, info.componentStack);
  }

  handleReset = () => {
    this.setState({
      hasError: false,
      technicalDetails: null,
      showDetails: false,
    });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs"
        >
          <div className="flex items-center gap-2 font-semibold text-amber-600 dark:text-amber-300">
            <AlertTriangle className="size-4 shrink-0" />
            <span>{this.props.title ?? 'Something went wrong'}</span>
          </div>
          <p className="text-muted-foreground">
            {this.props.description ??
              'This section ran into a snag — click Reload to try again.'}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={this.handleReset}
              className="h-7 gap-1.5 text-xs"
            >
              <RotateCcw className="size-3" />
              Reload
            </Button>
            {this.state.technicalDetails && (
              <button
                type="button"
                aria-expanded={this.state.showDetails}
                onClick={() =>
                  this.setState((prev) => ({ showDetails: !prev.showDetails }))
                }
                className="inline-flex h-7 items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 font-mono text-[10px] font-medium text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
              >
                <span>Details</span>
                <ChevronDown
                  className={cn(
                    'size-3 transition-transform',
                    !this.state.showDetails && '-rotate-90'
                  )}
                />
              </button>
            )}
          </div>
          {this.state.showDetails && this.state.technicalDetails && (
            <pre className="w-full max-h-28 overflow-auto rounded-lg border border-amber-500/25 bg-[var(--bg-canvas)]/90 p-2 font-mono text-[10px] whitespace-pre-wrap break-all text-[var(--text-secondary)]">
              {this.state.technicalDetails}
            </pre>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}
