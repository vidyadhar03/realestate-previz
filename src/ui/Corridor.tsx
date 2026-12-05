import { useEffect, useRef } from 'react';
import { useBooking } from '../booking/bookingStore';
import { baseNightly, category, isAvailable, money, roomNumber, SLOTS } from '../booking/pricing';
import { frameToUi, useFit } from '../media/frameFit';
import type { DoorHotspot, DoorHotspots, Slot } from '../media/types';
import { goBack, perform } from '../nav/controller';
import { useNav } from '../nav/navStore';
import { pathD } from '../util/geom';
import css from './corridor.module.css';
import { IconArrow, IconBack, IconTurn } from './icons';
import sc from './screens.module.css';
import ui from './ui.module.css';

const FW = 1080;
const FH = 1920;

function useDoors(): DoorHotspots | null {
  const manifest = useNav((s) => s.manifest);
  const node = useNav((s) => s.node);
  const hs = manifest?.nodes[node]?.hotspots;
  return hs && hs.kind === 'doors' ? hs : null;
}

/** In-frame layer: outlines of the doors that are visible in the corridor still. */
export function CorridorOverlay() {
  const hs = useDoors();
  const slot = useBooking((s) => s.roomSlot);
  if (!hs) return null;
  const visible = hs.items.filter((d) => d.visible && d.polygon);
  return (
    <svg className={css.svg} viewBox={`0 0 ${FW} ${FH}`} preserveAspectRatio="none" aria-hidden="true">
      {visible.map((d) => (
        <path
          key={d.slot}
          d={pathD(d.polygon!, FW, FH)}
          className={css.door}
          data-selected={d.slot === slot}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

/** Label anchor for a visible door: above its portal for near doors, at the plaque for far ones. */
function doorLabelPoint(d: DoorHotspot): [number, number] {
  const [x0, y0, x1] = d.bbox!;
  if (x1 - x0 > 0.06) return [(x0 + x1) / 2, y0 - 0.012];
  return [d.centroid![0], y0 - 0.006];
}

export function CorridorUI() {
  const fit = useFit();
  const hs = useDoors();
  const floor = useBooking((s) => s.floor) ?? 5;
  const slot = useBooking((s) => s.roomSlot);
  const setRoom = useBooking((s) => s.setRoom);
  const rail = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<Slot, HTMLButtonElement>());

  const choose = (s: Slot, scroll = true) => {
    if (!isAvailable(floor, s)) return;
    setRoom(s);
    if (scroll) cards.current.get(s)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };

  // keep the selected card in view when arriving
  useEffect(() => {
    if (slot) cards.current.get(slot)?.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const doors = hs?.items ?? [];
  const visibleDoors = doors.filter((d) => d.visible && d.bbox);
  const num = slot ? roomNumber(floor, slot) : null;

  return (
    <>
      <header className={sc.top}>
        <div className={sc.bar}>
          <button className={ui.iconBtn} onClick={goBack} aria-label="Back to floor selection">
            <IconBack />
          </button>
          <div className={sc.barTitle}>
            <div className={ui.eyebrow}>Floor {floor}</div>
            <h1>Choose your suite</h1>
          </div>
          <div className={sc.barSpacer} />
        </div>
      </header>

      {visibleDoors.map((d) => {
        const [x, y] = frameToUi(fit, ...doorLabelPoint(d));
        const [cx, cy] = frameToUi(fit, d.centroid![0], d.centroid![1]);
        const [bx0, by0] = frameToUi(fit, d.bbox![0], d.bbox![1]);
        const [bx1, by1] = frameToUi(fit, d.bbox![2], d.bbox![3]);
        const avail = isAvailable(floor, d.slot);
        const selected = d.slot === slot;
        // hit area: the door itself, never smaller than 56 x 56 px
        const w = Math.max(56, bx1 - bx0);
        const h = Math.max(56, by1 - by0);
        return (
          <div key={d.slot}>
            <button
              className={css.doorHit}
              style={{ left: cx - w / 2, top: Math.min(cy - h / 2, by0), width: w, height: h }}
              onClick={() => choose(d.slot)}
              disabled={!avail}
              aria-label={`Suite ${roomNumber(floor, d.slot)}${avail ? '' : ', fully booked'}`}
              data-testid={`door-${d.slot}`}
            />
            <button
              className={css.doorTag}
              style={{ left: x, top: y }}
              data-selected={selected}
              data-unavailable={!avail}
              onClick={() => choose(d.slot)}
              disabled={!avail}
              tabIndex={-1}
              aria-hidden="true"
            >
              <span className={css.tagNum}>{roomNumber(floor, d.slot)}</span>
            </button>
          </div>
        );
      })}

      <footer className={`${sc.bottom} ${css.footer}`}>
        <div className={css.rail} ref={rail} role="listbox" aria-label="Suites on this floor" data-hit>
          {SLOTS.map((s) => {
            const avail = isAvailable(floor, s.slot);
            const cat = category(s.slot);
            const door = doors.find((d) => d.slot === s.slot);
            const selected = s.slot === slot;
            return (
              <button
                key={s.slot}
                ref={(el) => {
                  if (el) cards.current.set(s.slot, el);
                }}
                className={css.card}
                role="option"
                aria-selected={selected}
                data-selected={selected}
                data-unavailable={!avail}
                disabled={!avail}
                onClick={() => choose(s.slot)}
                data-testid={`suite-card-${s.slot}`}
              >
                <div className={css.cardTop}>
                  <span className={ui.eyebrow}>Suite</span>
                  {door?.visible ? (
                    <span className={css.where}>In view</span>
                  ) : (
                    <span className={css.where}>
                      <IconTurn /> {s.wing} wing · behind you
                    </span>
                  )}
                </div>
                <div className={css.cardNum}>{roomNumber(floor, s.slot)}</div>
                <div className={css.cardCat}>{cat.name}</div>
                <div className={css.cardMeta}>
                  {s.view} · {cat.sizeM2} m²
                </div>
                <div className={css.cardPrice}>{avail ? <>from {money(baseNightly(floor, s.slot))} / night</> : 'Fully booked'}</div>
              </button>
            );
          })}
        </div>
        <div className={css.cta}>
          <button
            className={`${ui.btn} ${ui.primary} ${ui.block}`}
            disabled={!slot || !isAvailable(floor, slot)}
            onClick={() => perform('tourSuite')}
            data-testid="tour-suite"
          >
            {num ? `Tour suite ${num}` : 'Select a suite'}
            <IconArrow className={ui.arrow} />
          </button>
        </div>
      </footer>
    </>
  );
}
