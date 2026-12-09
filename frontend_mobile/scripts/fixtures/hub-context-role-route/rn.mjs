export * from '../post-shift-route/rn.mjs';

const publicBrowserCalls = window.hubBrowserCalls = [];
export const Linking = {
  async openURL(url) {
    publicBrowserCalls.push(url);
    if (location.pathname !== '/explore/hubs' || url !== 'https://chemisttasker.com.au/hubs') {
      throw new Error('Unexpected system browser destination in Hub fixture');
    }
    if (publicBrowserCalls.length === 1) throw new Error('Synthetic system browser unavailable');
  },
};
export async function openBrowserAsync() { throw new Error('Unexpected in-app browser call in Hub fixture'); }
