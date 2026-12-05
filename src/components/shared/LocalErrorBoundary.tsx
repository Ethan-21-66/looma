'use client';

import { Component, type ReactNode } from 'react';
import { AlertTriangle, FileCode2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface LocalErrorBoundaryProps {
  children: ReactNode;
  rawText?: string;
  label?: string;
}

interface LocalErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  showRawText: boolean;
}

export class LocalErrorBoundary extends Component<
  LocalErrorBoundaryProps,
  LocalErrorBoundaryState
> {
  state: LocalErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    showRawText: false,
  };

  static getDerivedStateFromError(error: Error): Partial<LocalErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected render failure',
    };
  }

  componentDidCatch() {
    // Error UI degrades gracefully inline without tearing down sibling panels
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { rawText, label = 'Unable to render formatted block' } = this.props;

    return (
      <div
        role="alert"
        className="my-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-primary)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
            <span className="font-medium">{label}</span>
            {this.state.errorMessage && (
              <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                ({this.state.errorMessage.slice(0, 96)})
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {typeof rawText === 'string' && rawText.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  this.setState((prev) => ({
                    showRawText: !prev.showRawText,
                  }))
                }
                className="h-6 gap-1 border-[var(--border-hairline)] px-2 text-[11px]"
              >
                <FileCode2 className="size-3" />
                <span>{this.state.showRawText ? 'Hide Raw Text' : 'View Raw Text'}</span>
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() =>
                this.setState({
                  hasError: false,
                  errorMessage: '',
                  showRawText: false,
                })
              }
              className="h-6 gap-1 px-2 text-[11px] text-[var(--text-secondary)]"
            >
              <RotateCcw className="size-3" />
              <span>Retry</span>
            </Button>
          </div>
        </div>
        {this.state.showRawText && typeof rawText === 'string' && (
          <pre className="mt-2.5 max-h-72 overflow-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-[var(--text-secondary)]">
            {rawText}
          </pre>
        )}
      </div>
    );
  }
}
