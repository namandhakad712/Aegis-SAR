'use client';

/**
 * Global error boundary — last resort when the root layout itself faults.
 * Owns its own <html>/<body> per Next.js requirements.
 */

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body style={{ background: '#020617', color: '#f1f5f9', fontFamily: 'ui-monospace, monospace' }}>
        <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <div style={{ maxWidth: 420, textAlign: 'center', border: '1px solid rgba(244,63,94,0.4)', borderRadius: 16, padding: 32, background: '#0f172a' }}>
            <div style={{ fontFamily: 'inherit', fontSize: 13, letterSpacing: '0.08em', color: '#fda4af', fontWeight: 700 }}>
              AEGIS-SAR // SYSTEM FAULT
            </div>
            <p style={{ marginTop: 12, fontSize: 12, color: '#94a3b8', lineHeight: 1.6 }}>
              {error.message || 'The platform shell failed to mount.'}
            </p>
            <button
              type="button"
              onClick={reset}
              style={{ marginTop: 20, padding: '10px 18px', borderRadius: 12, border: 'none', background: '#22d3ee', color: '#020617', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
            >
              RETRY
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
