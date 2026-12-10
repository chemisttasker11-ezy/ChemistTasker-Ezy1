import {useWindowDimensions as webDimensions} from 'react-native-web';
export * from '../post-shift-route/rn.mjs';
const fontScale=Number(new URLSearchParams(location.search).get('scale')??1);
export function useWindowDimensions(){return {...webDimensions(),fontScale};}
