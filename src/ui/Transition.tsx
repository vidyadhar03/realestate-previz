import { useEffect, useRef, useState } from 'react';
import { useBooking, derive } from '../booking/bookingStore';
import { engine, type MediaStatus } from '../media/engine';
import { skipTransition } from '../nav/controller';
import { useNav } from '../nav/navStore';
import { fillTemplate } from '../nav/routes';
import css from './transition.module.css';

/** Chrome shown only while a transition plays: captions, a quiet Skip, and a loading hairline. */
export function TransitionUI() {
  const status = useNav((s) => s.status);
  const edgeId = useNav((s) => s.activeEdge);
  const manifest = useNav((s) => s.manifest);
  const [media, setMedia] = useState<MediaStatus | null>(null);
  const [skipVisible, setSkipVisible] = useState(false);
  const [caption, setCaption] = useState(false);
  const raf = useRef(0);

  useEffect(() => engine.subscribe(setMedia), []);

  const edge = edgeId && manifest ? manifest.edges[edgeId] : null;
  const video = edge?.kind === 'video' ? edge : null;

  useEffect(() => {
    setSkipVisible(false);
    if (!video?.skippable) return;
    const t = setTimeout(() => setSkipVisible(true), 1500);
    return () => clearTimeout(t);
  }, [video]);

  useEffect(() => {
    setCaption(false);
    const cap = video?.caption;
    if (!cap) return;
    const tick = () => {
      const t = engine.activeTime();
      setCaption(t >= cap.fromS && t <= cap.toS);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [video]);

  const b = useBooking();
  const d = derive(b);
  const vars = { floor: b.floor, room: d.roomNumber, category: d.categoryName };
  const active = status === 'transitioning';

  return (
    <>
      <div className={css.loading} data-on={!!media?.loading} aria-hidden="true">
        <span style={{ transform: `scaleX(${Math.max(0.04, media?.progress ?? 0)})` }} />
      </div>
      {active && video?.caption && (
        <div className={css.caption} data-on={caption} aria-live="polite">
          {video.caption.sub && <div className={css.capSub}>{fillTemplate(video.caption.sub, vars)}</div>}
          <div className={css.capText}>{fillTemplate(video.caption.text, vars)}</div>
        </div>
      )}
      {active && video?.skippable && media?.playing && (
        <button className={css.skip} data-on={skipVisible} onClick={skipTransition} aria-label="Skip transition">
          Skip
        </button>
      )}
    </>
  );
}
