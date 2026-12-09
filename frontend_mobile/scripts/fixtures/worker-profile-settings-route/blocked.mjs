// The fixture checks reads and unsent form entry only. File and verification
// surfaces must never open in its synthetic account scenarios.
const blocked = () => {
  window.unexpected.push('native picker or document verification');
  throw Error('Native document and verification actions are out of scope');
};
export const getDocumentAsync = blocked;
export default blocked;
