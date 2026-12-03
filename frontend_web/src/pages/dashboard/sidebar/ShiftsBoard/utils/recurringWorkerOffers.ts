import { showPublishedShiftRates, type Shift, type ShiftOffer } from '@chemisttasker/shared-core';

type TemplateSlot = NonNullable<ShiftOffer['slotDetail']> & { rosterPeriod?: number | null };
type WireOffer = ShiftOffer & {
  offeredSlotDate?: string | null;
  offeredStartTime?: string | null;
  offeredEndTime?: string | null;
  offeredRate?: string | number | null;
  slotDetail?: TemplateSlot | null;
};
export type WorkerOfferOccurrence = {
  offerId: number; shiftId: number; slotId: number; date: string; startTime: string; endTime: string; visibleRate: string | null;
};
export type DatedWorkerOffer = { offer: ShiftOffer; shift: Shift; occurrence: WorkerOfferOccurrence | null };
const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?$/;
const isPending = (offer: ShiftOffer) => String(offer.status ?? '').toUpperCase() === 'PENDING';

function visibleOfferRate(offer: WireOffer, shift: Shift): string | null {
  if (!showPublishedShiftRates(shift)) return null;
  const rate = offer.offeredRate;
  if (typeof rate !== 'string' && typeof rate !== 'number') return null;
  const text = String(rate);
  if (!/^[0-9]{1,8}(?:[.][0-9]{1,2})?$/.test(text) || Number(text) <= 0) return null;
  return Number(text).toFixed(2);
}

export function exactWorkerOfferOccurrence(input: ShiftOffer): WorkerOfferOccurrence | null {
  const offer: WireOffer = input;
  const { id: offerId, shift: shiftId, slot: slotId, offeredSlotDate: date,
    offeredStartTime: startTime, offeredEndTime: endTime } = offer;
  if (!isPending(offer) || !isId(offerId) || !isId(shiftId) || !isId(slotId) || offer.shiftDetail?.id !== shiftId ||
      typeof date !== 'string' || !dateOnly.test(date) || typeof startTime !== 'string' || !clock.test(startTime) ||
      typeof endTime !== 'string' || !clock.test(endTime)) return null;
  const utc = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(utc.valueOf()) || utc.toISOString().slice(0, 10) !== date) return null;
  return { offerId, shiftId, slotId, date, startTime, endTime, visibleRate: visibleOfferRate(offer, offer.shiftDetail) };
}

export function isSameWorkerOfferOccurrence(expected: WorkerOfferOccurrence, offer: ShiftOffer): boolean {
  const current = exactWorkerOfferOccurrence(offer);
  return Boolean(current && current.offerId === expected.offerId && current.shiftId === expected.shiftId &&
    current.slotId === expected.slotId && current.date === expected.date &&
    current.startTime === expected.startTime && current.endTime === expected.endTime &&
    current.visibleRate === expected.visibleRate);
}

export function splitWorkerPendingOffers(offersByShift: ReadonlyMap<number, readonly ShiftOffer[]>) {
  const dated: DatedWorkerOffer[] = [];
  const legacy = new Map<number, ShiftOffer[]>();
  for (const [shiftId, offers] of offersByShift) {
    const pending = offers.filter(isPending);
    const bySlot = new Map<number, Set<number>>();
    for (const offer of pending) {
      if (!isId(offer.slot)) continue;
      const ids = bySlot.get(offer.slot) ?? new Set<number>();
      ids.add(offer.id);
      bySlot.set(offer.slot, ids);
    }
    const normal: ShiftOffer[] = [];
    for (const raw of pending) {
      const offer: WireOffer = raw;
      const shift = offer.shiftDetail;
      const base: TemplateSlot | undefined = offer.slotDetail ?? shift?.slots?.find(slot => slot.id === offer.slot);
      const changedDate = typeof offer.offeredSlotDate === 'string' && offer.offeredSlotDate !== base?.date;
      const changedClock = Boolean(
        (typeof offer.offeredStartTime === 'string' && typeof base?.startTime === 'string' &&
          offer.offeredStartTime.slice(0, 5) !== base.startTime.slice(0, 5)) ||
        (typeof offer.offeredEndTime === 'string' && typeof base?.endTime === 'string' &&
          offer.offeredEndTime.slice(0, 5) !== base.endTime.slice(0, 5))
      );
      // Whole and roster offers still use their distinct flows. Grouping two
      // ordinary pending dates by template ID would choose the wrong offer.
      if (shift && !shift.singleUserOnly && isId(offer.slot) && !base?.rosterPeriod &&
          (base?.isRecurring || changedDate || changedClock || (bySlot.get(offer.slot)?.size ?? 0) > 1)) {
        dated.push({ offer, shift, occurrence: exactWorkerOfferOccurrence(offer) });
      } else {
        normal.push(offer);
      }
    }
    if (normal.length) legacy.set(shiftId, normal);
  }
  return { dated, legacy };
}

export function formatWorkerOfferOccurrence(row: WorkerOfferOccurrence) {
  const date = new Intl.DateTimeFormat('en-AU', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${row.date}T00:00:00Z`));
  const start = row.startTime.slice(0, 5);
  const end = row.endTime.slice(0, 5);
  return `${date}, ${start} to ${end}${end < start ? ' (ends next day)' : ''}`;
}
