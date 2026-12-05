import { useState } from 'react';
import { useBooking, useDerived } from '../booking/bookingStore';
import { category, maxGuests, money, pricing } from '../booking/pricing';
import { goBack, openOverlay, perform } from '../nav/controller';
import { fmtDay, plural } from '../util/format';
import { IconBack, IconReplay } from './icons';
import sc from './screens.module.css';
import css from './suite.module.css';
import ui from './ui.module.css';

export function GuestStepper() {
  const guests = useBooking((s) => s.guests);
  const setGuests = useBooking((s) => s.setGuests);
  const slot = useBooking((s) => s.roomSlot) ?? 'B';
  const max = maxGuests(slot);
  return (
    <div className={ui.stepper} role="group" aria-label="Guests">
      <button className={ui.stepBtn} onClick={() => setGuests(Math.max(1, guests - 1))} disabled={guests <= 1} aria-label="Fewer guests">
        −
      </button>
      <span className={ui.stepVal} aria-live="polite" data-testid="guests">
        {guests}
      </span>
      <button className={ui.stepBtn} onClick={() => setGuests(Math.min(max, guests + 1))} disabled={guests >= max} aria-label="More guests">
        +
      </button>
    </div>
  );
}

/** Screen 4: the held waterfront still with the suite, its rate and the stay builder. */
export function SuiteUI() {
  const floor = useBooking((s) => s.floor) ?? 5;
  const slot = useBooking((s) => s.roomSlot) ?? 'B';
  const checkIn = useBooking((s) => s.checkIn);
  const checkOut = useBooking((s) => s.checkOut);
  const guests = useBooking((s) => s.guests);
  const d = useDerived();
  const cat = category(slot);
  const q = d.quote;
  const [collapsed, setCollapsed] = useState(false);

  return (
    <>
      <header className={sc.top}>
        <div className={sc.bar}>
          <button className={ui.iconBtn} onClick={goBack} aria-label="Back to the corridor">
            <IconBack />
          </button>
          <div className={ui.eyebrow}>
            Floor {floor} · Suite {d.roomNumber}
          </div>
          <button className={ui.iconBtn} onClick={() => perform('replay')} aria-label="Replay the suite tour">
            <IconReplay />
          </button>
        </div>
        <div className={css.title}>
          <h1 className={ui.serifTitle}>{cat.name}</h1>
          <div className={css.meta}>
            {d.view} · {cat.bed} bed · {cat.sizeM2} m²
          </div>
          <div className={css.rate} data-testid="nightly">
            <span className={css.rateNum}>{q ? money(q.nightly) : '—'}</span>
            <span className={css.rateUnit}>{q?.variable ? 'avg. per night' : 'per night'}</span>
          </div>
        </div>
      </header>

      <footer className={sc.bottom}>
        <div className={`${ui.panel} ${css.panel}`} data-collapsed={collapsed} data-hit>
          <button
            className={css.handle}
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Show booking details' : 'Hide booking details'}
            aria-expanded={!collapsed}
          >
            <span />
          </button>
          {!collapsed && (
            <>
              <button className={css.dates} onClick={() => openOverlay('dates')} data-testid="open-dates">
                <div>
                  <div className={ui.eyebrow}>Check-in</div>
                  <div className={css.dateVal}>{fmtDay(checkIn)}</div>
                </div>
                <span className={css.dateArrow} />
                <div>
                  <div className={ui.eyebrow}>Check-out</div>
                  <div className={css.dateVal}>{fmtDay(checkOut)}</div>
                </div>
              </button>
              <hr className={ui.hair} />
              <div className={css.row}>
                <div>
                  <div className={ui.eyebrow}>Guests</div>
                  <div className={css.small}>Up to {maxGuests(slot)} · {money(pricing.extraGuestPerNight)} per extra guest</div>
                </div>
                <GuestStepper />
              </div>
              <hr className={ui.hair} />
            </>
          )}
          <div className={css.totalRow}>
            <div>
              <div className={ui.eyebrow}>{q ? plural(q.nights, 'night') : 'Your stay'}{collapsed ? ` · ${plural(guests, 'guest')}` : ''}</div>
              <div className={css.total} data-testid="total">
                {q ? money(q.total) : '—'}
              </div>
            </div>
            <button
              className={`${ui.btn} ${ui.primary}`}
              disabled={!q}
              onClick={() => openOverlay('summary')}
              data-testid="reserve"
            >
              Reserve
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}
