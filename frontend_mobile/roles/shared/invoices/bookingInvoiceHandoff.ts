export type LinkedBooking = { shiftId: number; pharmacyId: number };
type BookingLink = { kind: 'manual' } | { kind: 'invalid' } | ({ kind: 'linked' } & LinkedBooking);

function readId(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

export function bookingInvoiceLink(shiftId: unknown, pharmacyId: unknown): BookingLink {
  if (shiftId === undefined && pharmacyId === undefined) return { kind: 'manual' };
  const shift = readId(shiftId);
  const pharmacy = readId(pharmacyId);
  return shift !== null && pharmacy !== null
    ? { kind: 'linked', shiftId: shift, pharmacyId: pharmacy } : { kind: 'invalid' };
}

type BookingRow = { id: number; pharmacy_detail?: { id: number } | null };

export async function findLinkedInvoiceBooking<T extends BookingRow>(
  linked: LinkedBooking,
  readPage: (page: number) => Promise<readonly T[] | { results?: readonly T[]; next?: string | null }>,
  isCurrent: () => boolean,
): Promise<T | null> {
  const seenNext = new Set<string>();
  for (let page = 1; page <= 100 && isCurrent(); page += 1) {
    const result = await readPage(page);
    if (!isCurrent()) return null;
    const paged = Array.isArray(result) ? null : result as { results?: readonly T[]; next?: string | null };
    const rows = paged ? paged.results : result;
    if (!Array.isArray(rows)) throw new Error('Unexpected completed-shift response.');
    const matched = rows.find(row => row?.id === linked.shiftId) as T | undefined;
    if (matched) return matched.pharmacy_detail?.id === linked.pharmacyId ? matched : null;
    if (!paged || paged.next === null) return null;
    if (typeof paged.next !== 'string' || !paged.next || seenNext.has(paged.next)) {
      throw new Error('Unexpected completed-shift pagination.');
    }
    // Only increment a numeric page on the existing owned endpoint; never follow
    // a URL from the response. Stop as soon as the exact historical booking is found.
    seenNext.add(paged.next);
  }
  if (!isCurrent()) return null;
  throw new Error('The linked completed shift could not be checked.');
}

export function bookingLinkUnavailable(error: unknown) {
  const value = error as { status?: number; response?: { status?: number } } | null;
  const status = value?.response?.status ?? value?.status;
  return status === 401 || status === 403 || status === 404;
}
