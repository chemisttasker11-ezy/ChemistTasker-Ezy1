export * from '../explorer-basic-info-route/seams.jsx';
export { default } from '../explorer-basic-info-route/seams.jsx';
export const useNetInfo = () => ({ isConnected: true, isInternetReachable: true });
export const setStringAsync = async () => { throw new Error('Clipboard not authorised in this fixture'); };

export const ShareQr = () => null;
