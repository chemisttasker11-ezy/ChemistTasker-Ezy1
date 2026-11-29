import type { Shift, ShiftBookingOption } from '../../types';

export function postedBookingSelection(shift: Shift, offerIds: number[]) {
    const options = (shift.paymentOptions ?? []).filter((option) => offerIds.includes(option.offerId));
    const methods = new Set(options.map((option) => option.confirmationMethod ?? null));
    const confirmationMethod = methods.size === 1 ? options[0]?.confirmationMethod ?? undefined : undefined;
    const occurrenceIds = offerIds.length && options.length === offerIds.length
        && options.every((option) => Array.isArray(option.occurrences))
        ? Object.fromEntries(options.map((option) => [
            option.offerId, option.occurrences.map((occurrence) => occurrence.occurrenceId),
        ]))
        : undefined;
    return { occurrenceIds, confirmationMethod, mixed: methods.size > 1 };
}

export function bookingOptionsOverlap(first: ShiftBookingOption, second: ShiftBookingOption) {
    if (!first.occurrences?.length || !second.occurrences?.length) {
        return first.slotId === second.slotId;
    }
    const firstDates = new Set(first.occurrences.map((row) => row.occurrenceId));
    return second.occurrences.some((row) => firstDates.has(row.occurrenceId));
}


export function talentShiftOfferChoices(shifts: Shift[], role: string | undefined, dates: string[]) {
    const dateLabel = (date: string) => new Intl.DateTimeFormat('en-AU', {
        weekday: 'short', day: 'numeric', month: 'short',
    }).format(new Date(`${date}T00:00:00`));
    const choices: Array<{ shiftId: number; slotId?: number; date?: string; label: string }> = [];
    for (const shift of shifts) {
        if (shift.visibility !== 'PLATFORM' || shift.dedicatedUser || (role && shift.roleNeeded !== role)) continue;
        const slots = shift.slots ?? [];
        const name = shift.pharmacyDetail?.name ?? 'Pharmacy';
        if (shift.singleUserOnly || !slots.length) {
            if (dates.length && !slots.every((slot) => Boolean(slot.date && dates.includes(slot.date)))) continue;
            const days = slots.map((slot) => slot.date && dateLabel(slot.date)).filter(Boolean).join(', ');
            choices.push({ shiftId: shift.id, label: [name, days || shift.roleLabel || shift.roleNeeded].join(' · ') });
        } else {
            for (const slot of slots) {
                if (!slot.id || !slot.date || (dates.length && !dates.includes(slot.date))) continue;
                choices.push({
                    shiftId: shift.id, slotId: slot.id, date: slot.date,
                    label: `${name} · ${dateLabel(slot.date)} · ${slot.startTime?.slice(0, 5)}–${slot.endTime?.slice(0, 5)}`,
                });
            }
        }
    }
    return choices;
}
