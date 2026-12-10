export default function AccountLifecyclePanel() { return null; }
export const openWebPage = () => {
  window.unexpected.push('external link');
  throw Error('No external links in this fixture');
};
