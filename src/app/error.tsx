'use client';

/**
 * Route-level error boundary — keeps a kernel/scene fault from blanking the
 * whole workstation. Tactical copy, one action: re-attempt the render.
 */

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-rose-500/40 bg-slate-900/90 shadow-2xl p-6 text-center">
        <div className="mx-auto w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center mb-3">
          <svg className="w-5 h-5 text-rose-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <h1 className="font-mono text-sm font-bold uppercase tracking-wider text-rose-300">
          Signal lost — kernel fault
        </h1>
        <p className="mt-2 text-xs font-mono text-slate-400 leading-relaxed break-words">
          {error.message || 'An unexpected evaluation error occurred.'}
          {error.digest ? ` (digest ${error.digest})` : ''}
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-5 px-4 py-2 rounded-xl text-xs font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono transition-colors"
        >
          RETRY EVALUATION
        </button>
      </div>
    </div>
  );
}
