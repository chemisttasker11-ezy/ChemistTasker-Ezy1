export * from '../post-shift-route/rn.mjs';
export const Linking={openURL:async()=>{window.deviceCalls.push('open-url');throw Error('No OS open allowed in fixture.');}};
export const Share={share:async()=>{window.deviceCalls.push('share');throw Error('No OS share allowed in fixture.');}};
