// Use the real local cancellation UI and session fence in strict VM component tests.
function cancellationReviewDependencies(load, modules, getSessionGeneration = () => 1) {
  const React = modules.react;
  const hooks = { ...React, useLayoutEffect: React.useLayoutEffect ?? React.useEffect };
  const scope = load('roles/shared/shifts/useOfferReviewScope.ts', {
    react: hooks, '@/utils/authSession': { getSessionGeneration },
  });
  const policy = load('roles/shared/shifts/cancellation-policy-review.tsx', modules);
  return { scope, policy };
}
module.exports = { cancellationReviewDependencies };
