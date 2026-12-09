import { createServer } from '../../../../frontend_web/node_modules/vite/dist/node/index.js';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const mobile=resolve(here,'../../..');
const repo=resolve(mobile,'..');
const platform=resolve(here,'../post-shift-route/platform.jsx');
const route=resolve(here,'../manager-roster-route/navigation.jsx');
const session=resolve(here,'session.mjs');
const seams=resolve(here,'seams.jsx');
const server=await createServer({
  root:here,configFile:false,define:{__DEV__:'true',global:'globalThis'},
  plugins:[{name:'forbid-native-personal-calendar',enforce:'pre',resolveId(id,importer){
    if(importer?.split('?')[0].endsWith('/features/personalCalendar/PersonalCalendarScreen.tsx')
        && ['./device','./runtime','./storage'].includes(id)) return seams;
  }}],
  resolve:{extensions:['.web.mjs','.web.js','.mjs','.js','.mts','.ts','.jsx','.tsx','.json'],
    dedupe:['react','react-dom','react-native-web','react-native-paper'],
    alias:[
      {find:'@/context/AuthContext',replacement:session},
      {find:'@/utils/authSession',replacement:session},
      {find:'@/components/LegalAgreementsPanel',replacement:seams},
      {find:/.*\/GuardedModal$/,replacement:platform},
      {find:/^.*BrandLoader$/,replacement:platform},
      {find:'@/utils/appLock',replacement:seams},
      {find:'@/utils/appUpdates',replacement:seams},
      {find:'@/utils/biometricAuth',replacement:seams},
      {find:'expo-notifications',replacement:seams},
      {find:'expo-camera',replacement:seams},
      {find:'expo-router',replacement:route},
      {find:'expo-haptics',replacement:platform},
      {find:'expo-image',replacement:platform},
      {find:'expo-linear-gradient',replacement:platform},
      {find:'@react-native-async-storage/async-storage',replacement:platform},
      {find:'@/roles/shared/forms/UnsavedChangesRegistryProvider',replacement:resolve(here,'../feedback-route/guard.jsx')},
      {find:/^@chemisttasker\/shared-core$/,replacement:resolve(repo,'shared-core/dist/index.js')},
      {find:'react-native-safe-area-context',replacement:platform},
      {find:'react-native-reanimated',replacement:resolve(here,'../post-shift-route/animations.jsx')},
      {find:'@expo/vector-icons/MaterialCommunityIcons',replacement:resolve(here,'../post-shift-route/papericons.jsx')},
      {find:/^lucide-react-native$/,replacement:resolve(repo,'frontend_web/node_modules/lucide-react/dist/esm/lucide-react.js')},
      {find:/^react-native$/,replacement:resolve(here,'../post-shift-route/rn.mjs')},
      {find:'@',replacement:mobile},
    ]},
  optimizeDeps:{noDiscovery:true,include:['react-native-paper','lucide-react-native','color','react','react-dom','react-dom/client','react-native-web','react/jsx-runtime','react/jsx-dev-runtime','merge-options'],exclude:['react-native-svg']},
  esbuild:{jsx:'automatic'},
  cacheDir:resolve(here,'node_modules','.vite-'+(process.env.CT_MOBILE_SETTINGS_PORT??4963)),
  server:{host:'127.0.0.1',port:Number(process.env.CT_MOBILE_SETTINGS_PORT??4963),strictPort:true,hmr:false,
    fs:{allow:[repo,...(process.env.CT_MOBILE_SETTINGS_WORKSPACE?[process.env.CT_MOBILE_SETTINGS_WORKSPACE]:[])]}},
});
await server.listen();
server.printUrls();
