export default function BootSplash({ done }: { done: boolean }) {
  return (
    <div className={`splash${done ? ' is-done' : ''}`} role="status" aria-label="Initializing tactical globe">
      <div className="splash-mark">AEGIS-SAR</div>
      <div className="splash-sub">INITIALIZING TACTICAL GLOBE</div>
      <div className="splash-bar">
        <i />
      </div>
    </div>
  );
}
