export * from '../post-shift-route/rn.mjs';
export const BackHandler = {
  addEventListener: () => ({ remove() {} }),
  exitApp: () => { throw Error('Unexpected exit'); },
};
