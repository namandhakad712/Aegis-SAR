'use client';

/**
 * Toast notification stack — port of the prototype's showToast container.
 * Screen-reader live region (role=status; failures announce assertively),
 * timers cleaned up on unmount.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

export type ToastTone = 'cyan' | 'emerald' | 'amber' | 'rose';

export interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}

const TONE_STYLES: Record<ToastTone, string> = {
  cyan: 'border-cyan-500/40 bg-slate-900/95 text-cyan-100',
  emerald: 'border-emerald-500/40 bg-slate-900/95 text-emerald-100',
  amber: 'border-amber-500/40 bg-slate-900/95 text-amber-100',
  rose: 'border-rose-500/50 bg-slate-900/95 text-rose-100',
};

let toastSeq = 0;

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timersRef = useRef<number[]>([]);

  const showToast = useCallback((message: string, tone: ToastTone = 'cyan') => {
    const id = ++toastSeq;
    setToasts((t) => [...t.slice(-3), { id, message, tone }]);
    const timer = window.setTimeout(() => {
      setToasts((t) => t.filter((x) => x.id !== id));
    }, 3800);
    timersRef.current.push(timer);
  }, []);

  // Clear pending timers on unmount (no setState-after-unmount warnings).
  useEffect(
    () => () => {
      for (const t of timersRef.current) window.clearTimeout(t);
    },
    []
  );

  return { toasts, showToast };
}

export function ToastStack({ toasts }: { toasts: Toast[] }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none max-w-sm w-full px-4 sm:px-0 ${
        toasts.length === 0 ? 'hidden' : ''
      }`}
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === 'rose' ? 'alert' : undefined}
          className={`px-4 py-2.5 rounded-xl border shadow-2xl backdrop-blur-md text-xs font-mono ${TONE_STYLES[t.tone]}`}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}

/** Clipboard helper with a legacy-execCommand fallback (non-secure origins). */
export async function copyTextSafe(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export function downloadFile(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}
