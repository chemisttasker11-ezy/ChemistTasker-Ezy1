export function useCameraPermissions() {
  return [{ granted:false, canAskAgain:true }, async () => {
    window.deviceCalls.push('request-camera-permission');
    return { granted:false, canAskAgain:true };
  }];
}
export function CameraView() { throw Error('The denied fixture must not open a camera.'); }
export function openBrowserAsync() { throw Error('The browser must not be opened.'); }
export const BrandActivityIndicator = ({accessibilityLabel}) => <div role="status">{accessibilityLabel}</div>;
export function getItemAsync() {window.deviceCalls.push('secure-read');throw Error('No secure store reads in this fixture.');}
export function setItemAsync() {window.deviceCalls.push('secure-write');throw Error('No secure store writes in this fixture.');}
export function deleteItemAsync() {window.deviceCalls.push('secure-delete');throw Error('No secure store deletions in this fixture.');}
