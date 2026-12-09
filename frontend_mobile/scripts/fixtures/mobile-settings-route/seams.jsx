export default function LegalAgreementsPanel() { return null; }
export const APP_LOCK_CHANGED='fixture-app-lock';
export const validDelay=()=>true;
export const getAppLockPreference=async()=>({enabled:false,delaySeconds:60});
export const getInstalledAppVersion=()=> '0.0.1-fixture';
export const getBiometricAvailability=async()=>({label:'device authentication',available:false});
export const getSavedBiometricUser=async()=>null;
export const getPermissionsAsync=async()=>({status:'denied'});
export const Camera={getCameraPermissionsAsync:async()=>({status:'denied'})};
function unexpected() { window.unexpected.push('settings/OS action'); throw new Error('Do not perform this action in the fixture'); }
export const authenticateWithDeviceLock=unexpected, disableBiometricLogin=unexpected, enableBiometricLogin=unexpected;
export const setAppLockPreference=unexpected, requestPermissionsAsync=unexpected, fetchMobileAppConfig=unexpected, decideAppUpdate=unexpected;

function forbiddenCalendar(){ window.unexpected.push('calendar/OS or storage invocation'); throw new Error('No native calendar runtime in this fixture'); }
export const nativeCalendar=new Proxy({}, {get:()=>forbiddenCalendar});
export const calendarEngine=forbiddenCalendar, readCalendarState=forbiddenCalendar;
