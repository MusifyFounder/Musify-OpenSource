import React, { Component } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught error:', error, errorInfo);
    this.setState({ errorInfo });
    if (this.props.onError) {
      this.props.onError(error, errorInfo);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return typeof this.props.fallback === 'function'
          ? this.props.fallback(this.state.error, this.handleReset)
          : this.props.fallback;
      }

      return (
        <div className="rounded-xl p-6 bg-neutral-900 border border-rose-900/60 text-center space-y-4 my-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-rose-950/60 border border-rose-800/60 text-rose-400 mx-auto">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-white">
              {this.props.title || 'Component Error Notice'}
            </h3>
            <p className="text-xs text-rose-300 max-w-md mx-auto tabular-nums">
              {this.state.error?.message || 'A rendering or state exception was safely intercepted.'}
            </p>
          </div>
          <button
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold bg-neutral-800 hover:bg-neutral-700 text-white border border-neutral-700 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Component
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
