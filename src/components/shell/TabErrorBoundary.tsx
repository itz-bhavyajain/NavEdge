import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface TabErrorBoundaryProps {
  tabName: string;
  children: React.ReactNode;
}

interface TabErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class TabErrorBoundary extends React.Component<
  TabErrorBoundaryProps,
  TabErrorBoundaryState
> {
  constructor(props: TabErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): TabErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Unexpected rendering error.',
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-xl mx-auto my-10 cockpit-card p-6 text-center space-y-4 border-cockpit-coral/60">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-cockpit-coral/15 text-cockpit-coral">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-cockpit-text">
              {this.props.tabName} encountered a recovery error
            </h3>
            <p className="text-xs text-cockpit-muted font-mono">{this.state.errorMessage}</p>
          </div>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cockpit-cyan text-cockpit-bg font-semibold text-xs hover:bg-cyan-400"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reload this tab</span>
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
