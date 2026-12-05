import { useCallback, useMemo, useRef, useState } from 'react';
import { useBooking } from '../booking/bookingStore';
import { availableSlots, floors, fromPrice, money } from '../booking/pricing';
import { frameToUi, useFit } from '../media/frameFit';
import type { FloorHotspots } from '../media/types';
import { goBack, perform } from '../nav/controller';
import { useNav } from '../nav/navStore';
import { floorAt, floorBounds, pathD } from '../util/geom';
import { IconArrow, IconBack, IconDown, IconUp } from './icons';
import css from './floors.module.css';
import sc from './screens.module.css';
import ui from './ui.module.css';

const FW = 1080;
const FH = 1920;
const ALL = floors();
const pad2 = (n: number) => String(n).padStart(2, '0');

function useFloorHotspots(): FloorHotspots | null {
  const manifest = useNav((s) => s.manifest);
  const node = useNav((s) => s.node);
  const hs = manifest?.nodes[node]?.hotspots;
  return hs && hs.kind === 'floors' ? hs : null;
}

function buzz() {
  if ('vibrate' in navigator) navigator.vibrate?.(4);
}

/** In-frame layer: touch/drag along the tower, champagne outline that follows the architecture. */
export function FloorOverlay() {
  const hs = useFloorHotspots();
  const floor = useBooking((s) => s.floor);
  const setFloor = useBooking((s) => s.setFloor);
  const [dragging, setDragging] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const items = hs?.items ?? [];
  const b = useMemo(() => floorBounds(items), [items]);
  const paths = useMemo(() => new Map(items.map((it) => [it.floor, pathD(it.polygon, FW, FH)])), [items]);

  const select = useCallback(
    (f: number | null) => {
      if (f != null && f !== useBooking.getState().floor) {
        setFloor(f);
        buzz();
      }
    },
    [setFloor],
  );

  const pick = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return floorAt(items, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const cur = floor ?? 0;
    let next: number | null = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = Math.min(ALL[ALL.length - 1], cur + 1 || 1);
    if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = Math.max(ALL[0], (cur || 2) - 1);
    if (e.key === 'Home') next = ALL[0];
    if (e.key === 'End') next = ALL[ALL.length - 1];
    if (e.key === 'Enter' && floor) perform('confirmFloor');
    if (next != null) {
      e.preventDefault();
      select(next);
    }
  };

  if (!hs) return null;
  const sel = floor != null ? paths.get(floor) : null;

  return (
    <svg ref={svg} className={css.svg} viewBox={`0 0 ${FW} ${FH}`} preserveAspectRatio="none">
      <defs>
        {hs.matte && (
          <mask id="floorMatte" maskUnits="userSpaceOnUse" x="0" y="0" width={FW} height={FH}>
            <image href={hs.matte} x="0" y="0" width={FW} height={FH} preserveAspectRatio="none" />
          </mask>
        )}
        <linearGradient id="floorFill" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#F5EFE3" stopOpacity="0.16" />
          <stop offset="0.5" stopColor="#E3C587" stopOpacity="0.34" />
          <stop offset="1" stopColor="#F5EFE3" stopOpacity="0.16" />
        </linearGradient>
      </defs>
      <g mask={hs.matte ? 'url(#floorMatte)' : undefined}>
        <g className={css.ghosts} data-on={dragging}>
          {items.map((it) => (
            <path key={it.floor} d={paths.get(it.floor)} vectorEffect="non-scaling-stroke" />
          ))}
        </g>
        {sel && (
          <path
            className={css.dim}
            d={items.filter((it) => it.floor !== floor).map((it) => paths.get(it.floor)).join('')}
          />
        )}
        {sel && (
          <g key={floor} className={css.selected}>
            <path d={sel} className={css.fill} />
            <path d={sel} className={css.stroke} vectorEffect="non-scaling-stroke" />
          </g>
        )}
      </g>
      <rect
        className={css.hit}
        x={b.x0 * FW}
        y={b.y0 * FH}
        width={(b.x1 - b.x0) * FW}
        height={(b.y1 - b.y0) * FH}
        role="slider"
        tabIndex={0}
        aria-label="Floor"
        aria-valuemin={ALL[0]}
        aria-valuemax={ALL[ALL.length - 1]}
        aria-valuenow={floor ?? undefined}
        aria-valuetext={floor ? `Floor ${floor}` : 'No floor selected'}
        data-testid="floor-hit"
        onKeyDown={onKey}
        onPointerDown={(e) => {
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          setDragging(true);
          select(pick(e));
        }}
        onPointerMove={(e) => dragging && select(pick(e))}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onLostPointerCapture={() => setDragging(false)}
      />
    </svg>
  );
}

/** Screen-space UI: header, leader line + floor label beside the tower, info card and CTA. */
export function FloorSelectUI() {
  const fit = useFit();
  const hs = useFloorHotspots();
  const floor = useBooking((s) => s.floor);
  const setFloor = useBooking((s) => s.setFloor);
  const item = hs?.items.find((i) => i.floor === floor) ?? null;

  // Callout: dot on the floor's outer edge -> short diagonal -> underline beneath the label.
  let leader: null | { side: 'right' | 'left'; dot: [number, number]; elbow: [number, number]; end: number; y: number } = null;
  if (item) {
    const rise = 14;
    const rightDot = frameToUi(fit, item.anchorRight[0] - 0.012, item.centroid[1]);
    const leftDot = frameToUi(fit, item.anchorLeft[0] + 0.012, item.centroid[1]);
    const roomRight = fit.ui.width - rightDot[0];
    const roomLeft = leftDot[0];
    if (roomRight >= 56 || roomRight >= roomLeft) {
      leader = { side: 'right', dot: rightDot, elbow: [rightDot[0] + rise, rightDot[1] - rise], end: fit.ui.width - 10, y: rightDot[1] };
    } else {
      leader = { side: 'left', dot: leftDot, elbow: [leftDot[0] - rise, leftDot[1] - rise], end: 10, y: leftDot[1] };
    }
  }

  const avail = floor ? availableSlots(floor).length : 0;
  const price = floor ? fromPrice(floor) : null;
  const step = (d: number) => {
    const next = floor == null ? (d > 0 ? ALL[0] : ALL[ALL.length - 1]) : Math.min(ALL[ALL.length - 1], Math.max(ALL[0], floor + d));
    setFloor(next);
    buzz();
  };

  return (
    <>
      <header className={sc.top}>
        <div className={sc.bar}>
          <button className={ui.iconBtn} onClick={goBack} aria-label="Back to the hotel">
            <IconBack />
          </button>
          <div className={sc.barTitle}>
            <div className={ui.eyebrow}>The Grand Hotel</div>
            <h1>Choose your floor</h1>
          </div>
          <div className={sc.barSpacer} />
        </div>
      </header>

      {leader && (
        <div className={css.leader} aria-hidden="true">
          <svg className={css.leaderLine} width={fit.ui.width} height={fit.ui.height}>
            <polyline
              points={`${leader.dot[0]},${leader.dot[1]} ${leader.elbow[0]},${leader.elbow[1]} ${leader.end},${leader.elbow[1]}`}
            />
            <circle cx={leader.dot[0]} cy={leader.dot[1]} r="3" />
          </svg>
          <div
            className={css.leaderLabel}
            data-side={leader.side}
            style={
              leader.side === 'right'
                ? { right: fit.ui.width - leader.end, top: leader.elbow[1] }
                : { left: leader.end, top: leader.elbow[1] }
            }
          >
            <span className={css.leaderEyebrow}>Floor</span>
            <span className={css.leaderNum} key={floor}>
              {pad2(floor!)}
            </span>
          </div>
        </div>
      )}

      {!floor && (
        <div className={css.hint} aria-hidden="true">
          <span className={css.hintLine} />
          Touch or drag along the tower
        </div>
      )}

      <footer className={sc.bottom}>
        <div className={`${ui.panel} ${css.card}`} data-hit>
          <div className={css.cardRow}>
            <div className={css.cardInfo} aria-live="polite">
              {floor ? (
                <>
                  <div className={css.cardTitle}>Floor {floor}</div>
                  <div className={css.cardMeta}>
                    {avail} of 4 suites available
                    {price != null && (
                      <>
                        <span className={css.dotSep}>·</span>from {money(price)}
                      </>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className={css.cardTitle}>Fourteen floors</div>
                  <div className={css.cardMeta}>Each with four suites facing the marina</div>
                </>
              )}
            </div>
            <div className={css.updown}>
              <button className={ui.stepBtn} onClick={() => step(1)} disabled={floor === ALL[ALL.length - 1]} aria-label="Higher floor">
                <IconUp />
              </button>
              <button className={ui.stepBtn} onClick={() => step(-1)} disabled={floor === ALL[0]} aria-label="Lower floor">
                <IconDown />
              </button>
            </div>
          </div>
          <button
            className={`${ui.btn} ${ui.primary} ${ui.block}`}
            disabled={!floor}
            onClick={() => perform('confirmFloor')}
            data-testid="confirm-floor"
          >
            {floor ? `Explore floor ${floor}` : 'Select a floor'}
            <IconArrow className={ui.arrow} />
          </button>
        </div>
      </footer>
    </>
  );
}
