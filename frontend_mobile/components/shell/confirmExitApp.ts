import { BackHandler, ToastAndroid } from 'react-native';

const EXIT_WINDOW_MS = 2000;
let lastPress = 0;

/** Back on Home with nothing behind it: the first press only warns, a second within 2 s closes the app. */
export function confirmExitApp(now = Date.now()) {
  if (now - lastPress < EXIT_WINDOW_MS) {
    lastPress = 0;
    BackHandler.exitApp();
    return;
  }
  lastPress = now;
  ToastAndroid.show('Press back again to exit', ToastAndroid.SHORT);
}
