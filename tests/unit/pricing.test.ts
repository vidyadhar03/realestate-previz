import { describe, expect, it } from 'vitest';
import {
  availableSlots,
  baseNightly,
  defaultStay,
  fromPrice,
  isAvailable,
  quote,
  roomNumber,
  validateStay,
} from '../../src/booking/pricing';

describe('room numbers', () => {
  it('derive from floor and slot, never from media', () => {
    expect(roomNumber(5, 'B')).toBe('502');
    expect(roomNumber(9, 'A')).toBe('901');
    expect(roomNumber(14, 'D')).toBe('1404');
  });
});

describe('pricing', () => {
  it("matches the client brief: Deluxe Suite 502, 12–15 Jan, 3 nights = $960", () => {
    const q = quote(5, 'B', '2027-01-12', '2027-01-15', 2)!;
    expect(q.nights).toBe(3);
    expect(q.nightly).toBe(320);
    expect(q.total).toBe(960);
    expect(q.variable).toBe(false);
  });
  it('applies the floor premium (2% per floor from floor 5)', () => {
    expect(baseNightly(1, 'B')).toBe(294);
    expect(baseNightly(9, 'B')).toBe(346);
    expect(baseNightly(14, 'B')).toBe(378);
    expect(baseNightly(5, 'A')).toBe(360);
  });
  it('prices Friday and Saturday nights at +15%', () => {
    const q = quote(5, 'B', '2027-01-15', '2027-01-18', 2)!; // Fri, Sat, Sun nights
    expect(q.rates.map((r) => r.rate)).toEqual([368, 368, 320]);
    expect(q.total).toBe(1056);
    expect(q.variable).toBe(true);
    expect(q.nightly).toBe(352);
  });
  it('adds $40 per night for a third guest', () => {
    expect(quote(5, 'B', '2027-01-12', '2027-01-15', 3)!.total).toBe(960 + 120);
  });
  it('handles month and year boundaries', () => {
    const q = quote(5, 'B', '2027-12-30', '2028-01-02', 2)!; // Thu, Fri, Sat
    expect(q.nights).toBe(3);
    expect(q.rates.map((r) => r.date)).toEqual(['2027-12-30', '2027-12-31', '2028-01-01']);
    expect(q.total).toBe(320 + 368 + 368);
  });
  it('rejects empty and over-long stays', () => {
    expect(quote(5, 'B', '2027-01-12', '2027-01-12', 2)).toBeNull();
    expect(quote(5, 'B', '2027-01-01', '2027-03-01', 2)).toBeNull();
  });
});

describe('inventory', () => {
  it('marks configured suites as unavailable and keeps the toured slot B open', () => {
    expect(isAvailable(9, 'C')).toBe(false);
    for (let f = 1; f <= 14; f++) expect(isAvailable(f, 'B')).toBe(true);
    expect(availableSlots(5)).toEqual(['A', 'B', 'C', 'D']);
  });
  it('"from" price is the cheapest available suite', () => {
    expect(fromPrice(5)).toBe(320);
  });
});

describe('stay validation and defaults', () => {
  const today = new Date(2026, 11, 5);
  it('uses the configured default stay while it is in the future', () => {
    expect(defaultStay(today)).toEqual({ checkIn: '2027-01-12', checkOut: '2027-01-15' });
  });
  it('falls back to next week once the configured stay has passed', () => {
    const later = new Date(2027, 5, 1);
    const s = defaultStay(later);
    expect(s.checkIn > '2027-06-01').toBe(true);
  });
  it('validates ranges', () => {
    expect(validateStay('2027-01-12', '2027-01-15', today)).toBeNull();
    expect(validateStay('2026-12-01', '2026-12-03', today)).toMatch(/past/);
    expect(validateStay('2027-01-12', '2027-01-12', today)).toMatch(/one night/);
    expect(validateStay('2027-01-01', '2027-02-15', today)).toMatch(/30 nights/);
  });
});
