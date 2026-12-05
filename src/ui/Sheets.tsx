import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  format,
  getDay,
  isSameMonth,
  parseISO,
  startOfMonth,
} from 'date-fns';
import { useEffect, useMemo, useState } from 'react';
import { useBooking, useDerived } from '../booking/bookingStore';
import { category, money, pricing, validateStay } from '../booking/pricing';
import { closeOverlay, goBack, perform, startOver, swapOverlay } from '../nav/controller';
import { useNav } from '../nav/navStore';
import { fmtDay, fmtLong, fmtRange, plural } from '../util/format';
import { IconBack, IconClose } from './icons';
import { GuestStepper } from './Suite';
import css from './sheets.module.css';
import ui from './ui.module.css';

const iso = (d: Date) => format(d, 'yyyy-MM-dd');

export function Sheets() {
  const overlay = useNav((s) => s.overlay);
  return (
    <>
      <div className={css.veil} data-on={!!overlay} data-kind={overlay ?? ''} onClick={() => overlay !== 'confirmation' && closeOverlay()} data-hit={overlay ? '' : undefined} />
      {overlay === 'dates' && <DateSheet />}
      {overlay === 'summary' && <SummarySheet />}
      {overlay === 'confirmation' && <Confirmation />}
    </>
  );
}

function Sheet({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <section className={css.sheet} role="dialog" aria-modal="true" aria-label={title} data-hit>
      <div className={css.sheetHead}>
        <h2>{title}</h2>
        <button className={ui.iconBtn} onClick={onClose} aria-label="Close">
          <IconClose />
        </button>
      </div>
      {children}
    </section>
  );
}

// ------------------------------------------------------------------ dates

function DateSheet() {
  const checkIn = useBooking((s) => s.checkIn);
  const checkOut = useBooking((s) => s.checkOut);
  const setDates = useBooking((s) => s.setDates);
  const today = useMemo(() => new Date(), []);
  const [start, setStart] = useState<string | null>(checkIn);
  const [end, setEnd] = useState<string | null>(checkOut);
  const [month, setMonth] = useState(() => startOfMonth(parseISO(checkIn)));
  const minMonth = startOfMonth(today);
  const maxDay = addDays(today, pricing.bookingWindowDays);
  const maxMonth = startOfMonth(maxDay);

  const weeks = useMemo(() => {
    const first = startOfMonth(month);
    const lead = (getDay(first) + 6) % 7; // Monday-first grid
    const days: (Date | null)[] = Array(lead).fill(null);
    for (let d = first; d <= endOfMonth(month); d = addDays(d, 1)) days.push(d);
    while (days.length % 7) days.push(null);
    return days;
  }, [month]);

  const pick = (d: Date) => {
    const s = iso(d);
    if (!start || end || s <= start) {
      setStart(s);
      setEnd(null);
    } else {
      setEnd(s);
    }
  };

  const disabled = (d: Date) => {
    if (differenceInCalendarDays(d, today) < 0 || d > maxDay) return true;
    if (start && !end) {
      const n = differenceInCalendarDays(d, parseISO(start));
      if (n > pricing.maxNights) return true;
    }
    return false;
  };

  const err = start && end ? validateStay(start, end, today) : null;
  const nights = start && end ? differenceInCalendarDays(parseISO(end), parseISO(start)) : 0;

  return (
    <Sheet title="Your dates" onClose={closeOverlay}>
      <div className={css.monthBar}>
        <button className={css.monthBtn} onClick={() => setMonth(addMonths(month, -1))} disabled={month <= minMonth} aria-label="Previous month">
          ‹
        </button>
        <div className={css.monthName} aria-live="polite">
          {format(month, 'MMMM yyyy')}
        </div>
        <button className={css.monthBtn} onClick={() => setMonth(addMonths(month, 1))} disabled={month >= maxMonth} aria-label="Next month">
          ›
        </button>
      </div>
      <div className={css.grid} role="grid" aria-label={format(month, 'MMMM yyyy')}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w, i) => (
          <div key={i} className={css.wd}>
            {w}
          </div>
        ))}
        {weeks.map((d, i) => {
          if (!d || !isSameMonth(d, month)) return <div key={i} />;
          const s = iso(d);
          const isStart = s === start;
          const isEnd = s === end;
          const inRange = !!(start && end && s > start && s < end);
          return (
            <button
              key={i}
              className={css.day}
              data-start={isStart}
              data-end={isEnd}
              data-solo={isStart && !end}
              data-range={inRange}
              data-today={differenceInCalendarDays(d, today) === 0}
              disabled={disabled(d)}
              onClick={() => pick(d)}
              aria-pressed={isStart || isEnd}
              aria-label={format(d, 'EEEE d MMMM yyyy')}
              data-testid={`day-${s}`}
            >
              {format(d, 'd')}
            </button>
          );
        })}
      </div>
      <div className={css.dateFoot}>
        <div className={css.rangeText}>
          {start && end ? (
            <>
              {fmtDay(start)} → {fmtDay(end)} <span>· {plural(nights, 'night')}</span>
            </>
          ) : start ? (
            <>Check-in {fmtDay(start)} · choose check-out</>
          ) : (
            <>Choose check-in</>
          )}
          {err && <div className={css.err}>{err}</div>}
        </div>
        <button
          className={`${ui.btn} ${ui.primary}`}
          disabled={!start || !end || !!err}
          onClick={() => {
            setDates(start!, end!);
            closeOverlay();
          }}
          data-testid="apply-dates"
        >
          Apply
        </button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ summary

function SummarySheet() {
  const b = useBooking();
  const d = useDerived();
  const q = d.quote;
  const cat = b.roomSlot ? category(b.roomSlot) : null;
  const submitting = b.status === 'submitting';

  useEffect(() => {
    if (b.status === 'confirmed') swapOverlay('confirmation');
  }, [b.status]);

  if (!q || b.floor == null || !b.roomSlot) return null;
  const change = (what: 'floor' | 'room' | 'dates') => {
    if (what === 'dates') return swapOverlay('dates');
    swapOverlay(null);
    if (what === 'floor') perform('editFloor');
    else goBack();
  };

  return (
    <Sheet title="Your stay" onClose={closeOverlay}>
      <dl className={css.rows}>
        <Row label="Floor" value={`Floor ${b.floor}`} onChange={submitting ? undefined : () => change('floor')} />
        <Row label="Suite" value={`${d.roomNumber} · ${cat!.name}`} sub={`${d.view} · ${cat!.bed} bed`} onChange={submitting ? undefined : () => change('room')} />
        <Row label="Check-in" value={fmtLong(b.checkIn)} onChange={submitting ? undefined : () => change('dates')} />
        <Row label="Check-out" value={fmtLong(b.checkOut)} />
        <Row label="Nights" value={String(q.nights)} />
        <div className={css.row}>
          <dt>Guests</dt>
          <dd>
            <GuestStepper />
          </dd>
        </div>
        <Row
          label={q.variable ? 'Nightly rate (avg.)' : 'Nightly rate'}
          value={money(q.nightly)}
          sub={q.variable ? q.rates.map((r) => `${format(parseISO(r.date), 'EEE d')} ${money(r.rate)}`).join(' · ') : undefined}
        />
      </dl>
      <div className={css.totalBar}>
        <div>
          <div className={ui.eyebrow}>Total{pricing.taxesIncluded ? ' · incl. taxes' : ''}</div>
          <div className={css.totalNum} data-testid="summary-total">
            {money(q.total)}
          </div>
        </div>
        <button
          className={`${ui.btn} ${ui.primary} ${css.book}`}
          onClick={() => void b.submit()}
          disabled={submitting}
          aria-busy={submitting}
          data-testid="book"
        >
          {submitting ? <span className={css.spinner} aria-label="Reserving" /> : 'Book'}
        </button>
      </div>
    </Sheet>
  );
}

function Row({ label, value, sub, onChange }: { label: string; value: string; sub?: string; onChange?: () => void }) {
  return (
    <div className={css.row}>
      <dt>{label}</dt>
      <dd>
        <span>{value}</span>
        {sub && <small>{sub}</small>}
      </dd>
      {onChange && (
        <button className={css.change} onClick={onChange}>
          Change
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ confirmation

function Confirmation() {
  const b = useBooking();
  const d = useDerived();
  const q = d.quote;
  return (
    <section className={css.confirm} role="dialog" aria-modal="true" aria-label="Booking confirmed" data-hit>
      <svg className={css.check} viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="30" />
        <path d="M20 33.5l8 8 16-17" />
      </svg>
      <div className={ui.eyebrow}>Reservation {b.confirmationRef}</div>
      <h2 className={css.confirmTitle}>Your suite is reserved</h2>
      <p className={css.confirmLine}>
        Suite {d.roomNumber} · Floor {b.floor}
        <br />
        {d.categoryName}, {d.view}
      </p>
      <p className={css.confirmLine}>
        {fmtRange(b.checkIn, b.checkOut)}
        <br />
        {q && plural(q.nights, 'night')} · {plural(b.guests, 'guest')}
      </p>
      {q && <div className={css.confirmTotal}>{money(q.total)}</div>}
      <p className={css.note}>Demonstration booking — no payment has been taken.</p>
      <button className={`${ui.btn} ${ui.outline}`} onClick={startOver} data-testid="start-over">
        <IconBack /> Return to the hotel
      </button>
    </section>
  );
}

