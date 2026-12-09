export * from '../post-shift-route/rn.mjs';

const expectedDestinations = {
  '/explore/hubs': 'https://chemisttasker.com.au/hubs',
  '/explore/hubs/staff': 'https://chemisttasker.com.au/hubs/staff',
  '/explore/hubs/post/42': 'https://chemisttasker.com.au/hubs/posts/42',
};
const publicBrowserCalls = window.hubBrowserCalls = [];
export const Linking = {
  async openURL(url) {
    publicBrowserCalls.push(url);
    if (expectedDestinations[location.pathname] !== url) {
      throw new Error('Unexpected system browser destination in Hub fixture');
    }
    if (publicBrowserCalls.length === 1) throw new Error('Synthetic system browser unavailable');
  },
};
export async function openBrowserAsync() { throw new Error('Unexpected in-app browser call in Hub fixture'); }
