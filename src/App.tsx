import { lazy, Suspense, useEffect, useState } from 'react';
import { useBooking } from './booking/bookingStore';
import { engine } from './media/engine';
import { FitContext, useViewportFit } from './media/frameFit';
import { Backdrop, MediaStage } from './media/MediaStage';
import { boot } from './nav/controller';
import { useNav } from './nav/navStore';
import css from './app.module.css';
import { CorridorOverlay, CorridorUI } from './ui/Corridor';
import { DebugPanel } from './ui/DebugPanel';
import { ExteriorUI } from './ui/Exterior';
import { FloorOverlay, FloorSelectUI } from './ui/FloorSelect';
import { Sheets } from './ui/Sheets';
import { SuiteUI } from './ui/Suite';
import { TransitionUI } from './ui/Transition';

const params = new URLSearchParams(location.search);
export const DEBUG = params.has('debug');
// dev-only hotspot calibration tool; tree-shaken out of production builds
const Calibrate = import.meta.env.DEV && params.has('calibrate') ? lazy(() => import('./ui/Calibrate')) : null;
if (DEBUG || params.has('test')) {
  // test/diagnostic hook (read-only use in Playwright)
  (window as unknown as Record<string, unknown>).__tgh = { engine };
}

export default function App() {
  const fit = useViewportFit();
  const manifest = useNav((s) => s.manifest);
  const node = useNav((s) => s.node);
  const status = useNav((s) => s.status);
  const error = useNav((s) => s.error);
  const overlay = useNav((s) => s.overlay);
  const [splash, setSplash] = useState(true);

  useEffect(() => {
    if (params.has('demo')) useBooking.getState().reset();
    void boot(params.get('set'));
  }, []);
  useEffect(() => {
    if (status === 'idle' && splash) {
      const t = setTimeout(() => setSplash(false), 500);
      return () => clearTimeout(t);
    }
  }, [status, splash]);

  const def = manifest?.nodes[node];
  const screen = def?.screen;
  const idle = status === 'idle';

  return (
    <FitContext.Provider value={fit}>
      <div className={css.app} data-mode={fit.mode} data-node={node} data-status={status} data-overlay={overlay ?? ''} data-testid="app">
        {fit.mode === 'contain' && <Backdrop src={def?.still.src} />}
        <MediaStage>
          <div className={css.overlayWrap} data-active={idle} key={node}>
            {screen === 'floorSelect' && <FloorOverlay />}
            {screen === 'corridor' && <CorridorOverlay />}
          </div>
        </MediaStage>

        <div className={css.ui} style={fit.ui} data-screen={screen} data-idle={idle}>
          <div className={css.shadeTop} data-strong={screen === 'suite' || screen === 'corridor'} />
          <div className={css.shadeBottom} data-strong={screen !== 'exterior'} />
          {manifest && (
            <div className={css.screen} data-active={idle} data-overlay={overlay ?? ''} key={node}>
              {screen === 'exterior' && <ExteriorUI />}
              {screen === 'floorSelect' && <FloorSelectUI />}
              {screen === 'corridor' && <CorridorUI />}
              {screen === 'suite' && <SuiteUI />}
            </div>
          )}
          <TransitionUI />
          <Sheets />
        </div>

        <div className={css.splash} data-hidden={!splash || !!error}>
          <div className={css.splashMark}>
            <span>THE GRAND</span>
            <small>HOTEL</small>
          </div>
        </div>
        {error && (
          <div className={css.error} role="alert">
            <h2>The experience could not be loaded</h2>
            <pre>{error}</pre>
            <button onClick={() => location.reload()}>Try again</button>
          </div>
        )}
        {DEBUG && <DebugPanel />}
        {Calibrate && manifest && (
          <Suspense fallback={null}>
            <Calibrate />
          </Suspense>
        )}
      </div>
    </FitContext.Provider>
  );
}
