export * from '../explorer-basic-info-route/seams.jsx';
export { default } from '../explorer-basic-info-route/seams.jsx';
export const getDocumentAsync = async () => {
  window.fixturePicks++;
  if (window.fixturePicksHeld) await window.fixturePickerGate;
  return { canceled: false, assets: [{ name: 'unsaved-fixture.pdf', uri: 'file:///fixture-only.pdf', mimeType: 'application/pdf', size: 0 }] };
};
