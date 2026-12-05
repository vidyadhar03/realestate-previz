const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export const IconBack = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path {...P} d="M14.5 5.5 8 12l6.5 6.5" /></svg>
);
export const IconClose = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path {...P} d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg>
);
export const IconReplay = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path {...P} d="M5.5 12a6.5 6.5 0 1 0 2-4.7" />
    <path {...P} d="M5 4.8v3.4h3.4" />
  </svg>
);
export const IconArrow = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className}><path {...P} d="M4 12h15M13.5 6.5 19 12l-5.5 5.5" /></svg>
);
export const IconUp = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path {...P} d="M6.5 14.5 12 9l5.5 5.5" /></svg>
);
export const IconDown = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path {...P} d="M6.5 9.5 12 15l5.5-5.5" /></svg>
);
export const IconTurn = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path {...P} d="M16 7.5a6 6 0 1 0 1.8 5.5" /><path {...P} d="M16.5 3.8 16 7.5l-3.7-.4" /></svg>
);
