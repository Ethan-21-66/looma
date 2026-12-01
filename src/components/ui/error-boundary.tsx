'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './button';

interface LocalErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  description?: string;
}

interface LocalErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

export class LocalErrorBoundary extends Component<
  LocalErrorBoundaryProps,
  LocalErrorBoundaryState
> {
  state: LocalErrorBoundaryState = {
    hasError: false,
    message: null,
  };

  static getDerivedStateFromError(error: Error): LocalErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Panel failed to render safely.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('LocalErrorBoundary caught:', error, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: null });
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
            <span>{this.props.title ?? 'Preview Render Error'}</span>
          </div>
          <p className="text-muted-foreground">
            {this.props.description ??
              this.state.message ??
              'This panel hit a syntax or rendering issue without crashing your workspace.'}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={this.handleReset}
            className="h-7 gap-1.5 text-xs"
          >
            <RotateCcw className="size-3" />
            Retry Panel
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}
