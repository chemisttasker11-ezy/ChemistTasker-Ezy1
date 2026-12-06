/** POST failures other than a definite input rejection need a fresh assignment review. */
export function rosterCoverRequiresFreshReview(error: unknown): boolean {
  const failure = error as {
    status?: unknown;
    message?: unknown;
    payload?: { error?: unknown };
    response?: { status?: unknown; data?: { error?: unknown } };
  } | null;
  const status = failure?.status ?? failure?.response?.status;
  // The cover API currently uses 400 for both input errors and a changed
  // assignment. Its refresh instruction distinguishes the latter.
  const stale = [failure?.payload?.error, failure?.response?.data?.error, failure?.message].some(
    message => typeof message === 'string' && /\brefresh before opening cover\b/i.test(message),
  );
  return (status !== 400 && status !== 422) || stale;
}
