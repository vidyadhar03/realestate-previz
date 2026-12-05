import { createContext, useContext, useEffect, useState } from 'react';

/**
 * One 9:16 "frame" box shared by every still, video and hotspot layer, so they always scale and
 * crop identically.
 *  - portrait phones: COVER (fills the screen, crops the sides of taller-than-16:9 phones)
 *  - wide screens:   CONTAIN (a centred phone-width column with a blurred backdrop)
 */
export interface FrameFit {
  vw: number;
  vh: number;
  mode: 'cover' | 'contain';
  /** frame box in viewport px */
  left: number;
  top: number;
  width: number;
  height: number;
  /** part of the frame that is visible, normalised 0..1 */
  visible: { x0: number; x1: number; y0: number; y1: number };
  /** visible rectangle in viewport px (where screen UI lives) */
  ui: { left: number; top: number; width: number; height: number };
}

const ASPECT = 9 / 16;

export function computeFit(vw: number, vh: number): FrameFit {
  const mode: FrameFit['mode'] = vw / vh > 0.72 ? 'contain' : 'cover';
  let width: number, height: number;
  if (mode === 'cover') {
    if (vw / vh > ASPECT) {
      width = vw;
      height = vw / ASPECT;
    } else {
      height = vh;
      width = vh * ASPECT;
    }
  } else {
    height = vh;
    width = vh * ASPECT;
  }
  const left = (vw - width) / 2;
  const top = (vh - height) / 2;
  const vx0 = Math.max(0, -left) / width;
  const vy0 = Math.max(0, -top) / height;
  const visible = { x0: vx0, x1: 1 - vx0, y0: vy0, y1: 1 - vy0 };
  const ui = {
    left: Math.max(0, left),
    top: Math.max(0, top),
    width: Math.min(vw, width),
    height: Math.min(vh, height),
  };
  return { vw, vh, mode, left, top, width, height, visible, ui };
}

/** Normalised frame point -> px inside the UI rectangle. */
export function frameToUi(fit: FrameFit, x: number, y: number): [number, number] {
  return [fit.left + x * fit.width - fit.ui.left, fit.top + y * fit.height - fit.ui.top];
}

export const FitContext = createContext<FrameFit>(computeFit(390, 844));
export const useFit = () => useContext(FitContext);

function viewportSize(): [number, number] {
  // innerWidth/innerHeight track the iOS toolbar collapse; visualViewport ignores pinch-zoom here on purpose
  return [window.innerWidth, window.innerHeight];
}

export function useViewportFit(): FrameFit {
  const [fit, setFit] = useState(() => computeFit(...viewportSize()));
  useEffect(() => {
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setFit(computeFit(...viewportSize())));
    };
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, []);
  return fit;
}
