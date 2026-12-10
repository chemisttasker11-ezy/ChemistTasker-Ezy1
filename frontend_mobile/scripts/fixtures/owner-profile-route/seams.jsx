export * from '../owner-setup-route/seams.jsx';
export { default } from '../owner-setup-route/seams.jsx';
const blocked = async () => { throw Error('Unexpected device, image or website action'); };
export const requestCameraPermissionsAsync = blocked;
export const launchCameraAsync = blocked;
export const openWebPage = blocked;
