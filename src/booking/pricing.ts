/**
 * Mock inventory + pricing. Pure functions over JSON config (src/data/*.json), unit-tested.
 * Dates are calendar dates ("yyyy-MM-dd"), never times, so there are no timezone surprises.
 */
import { addDays, differenceInCalendarDays, format, getDay, isValid, parseISO } from 'date-fns';
import inventoryJson from '../data/inventory.json';
import pricingJson from '../data/pricing.json';
import type { Slot } from '../media/types';

export type Inventory = typeof inventoryJson;
export type Pricing = typeof pricingJson;
export type CategoryId = keyof Inventory['categories'];

export const inventory: Inventory = inventoryJson;
export const pricing: Pricing = pricingJson;

export interface SlotInfo {
  slot: Slot;
  index: number;
  category: CategoryId;
  view: string;
  wing: string;
}

export const SLOTS = inventory.slots as SlotInfo[];

export const floors = (inv: Inventory = inventory) =>
  Array.from({ length: inv.floors.max - inv.floors.min + 1 }, (_, i) => inv.floors.min + i);

export function slotInfo(slot: Slot, inv: Inventory = inventory): SlotInfo {
  const s = (inv.slots as SlotInfo[]).find((x) => x.slot === slot);
  if (!s) throw new Error(`unknown slot ${slot}`);
  return s;
}

export function category(slot: Slot, inv: Inventory = inventory) {
  const s = slotInfo(slot, inv);
  return { id: s.category, ...inv.categories[s.category] };
}

/** Room numbers are generated, never baked: floor 9 + slot B -> "902". */
export function roomNumber(floor: number, slot: Slot, inv: Inventory = inventory): string {
  const idx = slotInfo(slot, inv).index;
  return inv.roomNumber.replace('{floor}', String(floor)).replace('{index:02}', String(idx).padStart(2, '0'));
}

export function isAvailable(floor: number, slot: Slot, inv: Inventory = inventory): boolean {
  return !inv.unavailable.some((u) => u.floor === floor && u.slot === slot);
}

export function availableSlots(floor: number, inv: Inventory = inventory): Slot[] {
  return (inv.slots as SlotInfo[]).map((s) => s.slot).filter((s) => isAvailable(floor, s, inv));
}

const round = (n: number) => Math.round(n);

/** Weekday rate for 2 guests: category base × floor premium. */
export function baseNightly(floor: number, slot: Slot, p: Pricing = pricing, inv: Inventory = inventory): number {
  const cat = slotInfo(slot, inv).category;
  const base = p.baseRates[cat as keyof Pricing['baseRates']];
  return round(base * (1 + p.floorPremiumPerFloor * (floor - p.referenceFloor)));
}

export function fromPrice(floor: number, p: Pricing = pricing, inv: Inventory = inventory): number | null {
  const prices = availableSlots(floor, inv).map((s) => baseNightly(floor, s, p, inv));
  return prices.length ? Math.min(...prices) : null;
}

export interface NightRate {
  date: string;
  rate: number;
  weekend: boolean;
}

export interface Quote {
  nights: number;
  rates: NightRate[];
  nightly: number; // average per night (whole dollars)
  variable: boolean; // true when nightly rates differ
  total: number;
  currency: string;
}

export function quote(
  floor: number,
  slot: Slot,
  checkIn: string,
  checkOut: string,
  guests: number,
  p: Pricing = pricing,
  inv: Inventory = inventory,
): Quote | null {
  const a = parseISO(checkIn);
  const b = parseISO(checkOut);
  if (!isValid(a) || !isValid(b)) return null;
  const nights = differenceInCalendarDays(b, a);
  if (nights < p.minNights || nights > p.maxNights) return null;
  const base = baseNightly(floor, slot, p, inv);
  const extra = Math.max(0, guests - p.includedGuests) * p.extraGuestPerNight;
  const rates: NightRate[] = [];
  for (let i = 0; i < nights; i++) {
    const d = addDays(a, i);
    const weekend = p.weekendNights.includes(getDay(d));
    rates.push({ date: format(d, 'yyyy-MM-dd'), rate: round(base * (weekend ? p.weekendMultiplier : 1)) + extra, weekend });
  }
  const total = rates.reduce((s, r) => s + r.rate, 0);
  return {
    nights,
    rates,
    nightly: round(total / nights),
    variable: rates.some((r) => r.rate !== rates[0].rate),
    total,
    currency: p.currency,
  };
}

export function maxGuests(slot: Slot, inv: Inventory = inventory): number {
  return category(slot, inv).maxGuests;
}

/** Default stay: configured dates if still in the future, otherwise 3 weekday nights starting next Tuesday. */
export function defaultStay(today: Date, p: Pricing = pricing): { checkIn: string; checkOut: string } {
  const cfg = parseISO(p.defaultStay.checkIn);
  if (isValid(cfg) && differenceInCalendarDays(cfg, today) >= 1) return { ...p.defaultStay };
  let d = addDays(today, 7);
  while (getDay(d) !== 2) d = addDays(d, 1);
  return { checkIn: format(d, 'yyyy-MM-dd'), checkOut: format(addDays(d, 3), 'yyyy-MM-dd') };
}

/** Validates a date range against the booking rules. Returns an error message or null. */
export function validateStay(checkIn: string, checkOut: string, today: Date, p: Pricing = pricing): string | null {
  const a = parseISO(checkIn);
  const b = parseISO(checkOut);
  if (!isValid(a) || !isValid(b)) return 'Choose your dates';
  if (differenceInCalendarDays(a, today) < 0) return 'Check-in cannot be in the past';
  if (differenceInCalendarDays(a, today) > p.bookingWindowDays) return 'Dates are beyond the booking window';
  const n = differenceInCalendarDays(b, a);
  if (n < p.minNights) return 'Stay at least one night';
  if (n > p.maxNights) return `Stays are limited to ${p.maxNights} nights`;
  return null;
}

export function money(n: number, p: Pricing = pricing): string {
  return new Intl.NumberFormat(p.locale, { style: 'currency', currency: p.currency, maximumFractionDigits: 0 }).format(n);
}
