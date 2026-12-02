import type { Shift } from '@chemisttasker/shared-core';

export const PUBLIC_APPLICATION_ROLE_REASON = "You can view this shift, but your account isn't eligible for this role.";
export const PUBLIC_COUNTER_OFFER_ROLE_REASON = "You can review the offer, but your account can't send a new counter offer for this role.";

export const publicApplicationRoleReason = (shift: Pick<Shift, 'canApply'>) =>
    shift.canApply === false ? PUBLIC_APPLICATION_ROLE_REASON : undefined;
