import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Slot } from '../media/types';
import { category, defaultStay, isAvailable, maxGuests, pricing, quote, roomNumber, slotInfo, type Quote } from './pricing';

/** Booking state is independent of media navigation: going back never clears it. */
export interface BookingState {
  floor: number | null;
  roomSlot: Slot | null;
  checkIn: string;
  checkOut: string;
  guests: number;
  status: 'draft' | 'submitting' | 'confirmed';
  confirmationRef: string | null;
  setFloor: (f: number) => void;
  setRoom: (s: Slot | null) => void;
  setDates: (checkIn: string, checkOut: string) => void;
  setGuests: (n: number) => void;
  submit: () => Promise<void>;
  reset: () => void;
}

const initial = () => ({
  floor: null as number | null,
  roomSlot: null as Slot | null,
  ...defaultStay(new Date()),
  guests: pricing.defaultGuests,
  status: 'draft' as const,
  confirmationRef: null as string | null,
});

function makeRef(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return 'TGH-' + Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export const useBooking = create<BookingState>()(
  persist(
    (set, get) => ({
      ...initial(),
      setFloor: (floor) =>
        set((s) => ({
          floor,
          // keep the chosen slot if it is still available on the new floor
          roomSlot: s.roomSlot && isAvailable(floor, s.roomSlot) ? s.roomSlot : null,
          status: s.status === 'confirmed' ? 'draft' : s.status,
        })),
      setRoom: (roomSlot) =>
        set((s) => ({ roomSlot, guests: roomSlot ? Math.min(s.guests, maxGuests(roomSlot)) : s.guests })),
      setDates: (checkIn, checkOut) => set({ checkIn, checkOut }),
      setGuests: (guests) => set({ guests }),
      submit: async () => {
        if (get().status !== 'draft') return;
        set({ status: 'submitting' });
        await new Promise((r) => setTimeout(r, 1300)); // simulated reservation call
        set({ status: 'confirmed', confirmationRef: makeRef() });
      },
      reset: () => set(initial()),
    }),
    {
      name: 'grand-hotel-booking',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({ floor: s.floor, roomSlot: s.roomSlot, checkIn: s.checkIn, checkOut: s.checkOut, guests: s.guests }),
    },
  ),
);

/** Derived values are computed, never stored, so they can never go stale. */
export interface Derived {
  roomNumber: string | null;
  categoryName: string | null;
  view: string | null;
  quote: Quote | null;
}

export function derive(s: Pick<BookingState, 'floor' | 'roomSlot' | 'checkIn' | 'checkOut' | 'guests'>): Derived {
  if (s.floor == null || !s.roomSlot) return { roomNumber: null, categoryName: null, view: null, quote: null };
  const cat = category(s.roomSlot);
  return {
    roomNumber: roomNumber(s.floor, s.roomSlot),
    categoryName: cat.name,
    view: slotInfo(s.roomSlot).view,
    quote: quote(s.floor, s.roomSlot, s.checkIn, s.checkOut, s.guests),
  };
}

export function useDerived(): Derived {
  const floor = useBooking((s) => s.floor);
  const roomSlot = useBooking((s) => s.roomSlot);
  const checkIn = useBooking((s) => s.checkIn);
  const checkOut = useBooking((s) => s.checkOut);
  const guests = useBooking((s) => s.guests);
  return derive({ floor, roomSlot, checkIn, checkOut, guests });
}
