'use client';

/**
 * Viewport-scoped error boundary. A crash inside the canvas renderer or the
 * client kernel degrades only the map column — header, alert queue, and
 * physics inspector stay operational.
 */

import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string | null;
}

export class ViewportErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: null };

  static getDerivedStateFromError(err: unknown): State {
    return {
      hasError: true,
      message: err instanceof Error ? err.message : 'Unknown renderer fault.',
    };
  }

  componentDidCatch(err: unknown) {
    console.error('[viewport boundary]', err);
  }

  private reset = () => this.setState({ hasError: false, message: null });

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex-1 min-h-[340px] flex flex-col items-center justify-center gap-3 bg-slate-950 text-center p-6">
          <div className="px-3 py-1 rounded-lg border border-rose-500/40 bg-rose-500/10 text-[10px] font-mono font-bold uppercase tracking-wider text-rose-300">
            Viewport kernel fault — side panels unaffected
          </div>
          <p className="text-[11px] font-mono text-slate-400 max-w-xs break-words">{this.state.message}</p>
          <button
            type="button"
            onClick={this.reset}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 text-cyan-300 border border-cyan-500/40 font-mono transition-colors"
          >
            RE-ARM VIEWPORT
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
