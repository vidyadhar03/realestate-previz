import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { engine } from './engine';
import { useFit } from './frameFit';
import css from './stage.module.css';

/** The 9:16 media frame: two still layers, two video buffers, a dip layer and the hotspot overlay. */
export function MediaStage({ children }: { children?: ReactNode }) {
  const fit = useFit();
  const s0 = useRef<HTMLImageElement>(null);
  const s1 = useRef<HTMLImageElement>(null);
  const v0 = useRef<HTMLVideoElement>(null);
  const v1 = useRef<HTMLVideoElement>(null);
  const dip = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    engine.attach({ stills: [s0.current!, s1.current!], videos: [v0.current!, v1.current!], dip: dip.current! });
  }, []);

  const video = (ref: React.RefObject<HTMLVideoElement | null>, label: string) => (
    <video
      ref={ref}
      className={`${css.layer} ${css.video}`}
      muted
      playsInline
      preload="auto"
      disablePictureInPicture
      disableRemotePlayback
      controls={false}
      aria-hidden="true"
      data-buffer={label}
    />
  );

  return (
    <div
      className={css.stage}
      style={{ left: fit.left, top: fit.top, width: fit.width, height: fit.height }}
      data-testid="stage"
    >
      <img ref={s0} className={css.layer} alt="" draggable={false} />
      <img ref={s1} className={css.layer} alt="" draggable={false} />
      {video(v0, 'A')}
      {video(v1, 'B')}
      <div ref={dip} className={css.dip} />
      <div className={css.overlay}>{children}</div>
    </div>
  );
}

export function Backdrop({ src }: { src?: string }) {
  return <div className={css.backdrop} style={{ backgroundImage: src ? `url("${src}")` : undefined }} aria-hidden="true" />;
}
