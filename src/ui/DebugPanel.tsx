import { useEffect, useState } from 'react';
import { engine } from '../media/engine';
import { useFit } from '../media/frameFit';
import { useNav } from '../nav/navStore';
import { useBooking } from '../booking/bookingStore';

/** ?debug=1 — live state, frame fit and the media log (edge, result, duration). */
export function DebugPanel() {
  const nav = useNav();
  const fit = useFit();
  const b = useBooking();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, []);
  return (
    <pre
      style={{
        position: 'absolute', left: 4, top: 4, zIndex: 99, margin: 0, padding: 6, maxWidth: 260,
        font: '9px/1.35 ui-monospace, monospace', color: '#cfe', background: 'rgba(0,0,0,.66)', pointerEvents: 'none',
        whiteSpace: 'pre-wrap',
      }}
      data-testid="debug"
    >
      {`set ${nav.manifest?.assetSet.id}  node ${nav.node}
status ${nav.status}  edge ${nav.activeEdge ?? '-'}  overlay ${nav.overlay ?? '-'}
fit ${fit.mode} ${fit.vw}x${fit.vh} frame ${Math.round(fit.width)}x${Math.round(fit.height)} vis x ${fit.visible.x0.toFixed(3)}..${fit.visible.x1.toFixed(3)}
booking F${b.floor ?? '-'} ${b.roomSlot ?? '-'} ${b.checkIn}..${b.checkOut} g${b.guests} ${b.status}
`}
      {engine.log.slice(0, 8).map((l) => `${l.edge} ${l.kind} ${l.result} ${l.ms}ms${l.detail ? ' ' + l.detail : ''}`).join('\n')}
    </pre>
  );
}
