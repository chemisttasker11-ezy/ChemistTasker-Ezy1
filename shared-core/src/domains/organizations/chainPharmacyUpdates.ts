import { ApiError } from '../../transport/errors';

const OWNER_CHAIN_LIMIT = 'A pharmacy can belong to only one active owner chain. Remove its existing chain link before adding it here.';

/** Only the known D17 field error may select this public message. */
export function chainPharmacyUpdateMessage(error: unknown): string | undefined {
  if (!(error instanceof ApiError) || error.status !== 400 || !error.payload || typeof error.payload !== 'object') {
    return undefined;
  }
  const field = (error.payload as { pharmacy_ids?: unknown }).pharmacy_ids;
  if (field === OWNER_CHAIN_LIMIT || (Array.isArray(field) && field.length === 1 && field[0] === OWNER_CHAIN_LIMIT)) {
    return 'This pharmacy already belongs to another owner chain. Remove it from that chain before adding it here.';
  }
  return undefined;
}

/** Wait for every write already started so refresh cannot race a late success. */
export async function settleChainPharmacyBatch(operations: Promise<unknown>[]): Promise<void> {
  const failed = (await Promise.allSettled(operations)).find(result => result.status === 'rejected');
  if (failed?.status === 'rejected') throw failed.reason;
}
