import { createServer } from '../../../../frontend_web/node_modules/vite/dist/node/index.js';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const mobile=resolve(here,'../../..');
const repo=resolve(mobile,'..');
const stub=(name)=>resolve(here,name+'.jsx');
const platform=resolve(here,'../post-shift-route/platform.jsx');
const session=stub('session');
const seams=resolve(here,'../explorer-basic-info-route/seams.jsx');
const server=await createServer({
  root:here,configFile:false,define:{__DEV__:'true',global:'globalThis'},
  resolve:{extensions:['.web.mjs','.web.js','.mjs','.js','.mts','.ts','.jsx','.tsx','.json'],
    dedupe:['react','react-dom','react-native-web','react-native-paper'],
    alias:[
      {find:/^.*context\/AuthContext$/,replacement:session},
      {find:'@/utils/authSession',replacement:session},
      {find:/.*useUnsavedChangesGuard$/,replacement:platform},
      {find:/^.*BrandLoader$/,replacement:platform},
      {find:'@react-native-async-storage/async-storage',replacement:platform},
      {find:'@/roles/shared/forms/UnsavedChangesRegistryProvider',replacement:stub('guard')},
      {find:'expo-router',replacement:stub('navigation')},
      {find:'expo-constants',replacement:seams},
      {find:'react-native-svg',replacement:resolve(here,'../admin-more-route/svg.jsx')},
      {find:'expo-haptics',replacement:platform},
      {find:'expo-image',replacement:platform},
      {find:'expo-linear-gradient',replacement:platform},
      {find:'react-native-safe-area-context',replacement:platform},
      {find:'react-native-reanimated',replacement:resolve(here,'../post-shift-route/animations.jsx')},
      {find:'@expo/vector-icons/MaterialCommunityIcons',replacement:resolve(here,'../post-shift-route/papericons.jsx')},
      {find:/^lucide-react-native$/,replacement:resolve(repo,'frontend_web/node_modules/lucide-react/dist/esm/lucide-react.js')},
      {find:/^react-native$/,replacement:resolve(here,'../post-shift-route/rn.mjs')},
      {find:'@',replacement:mobile},
    ]},
  optimizeDeps:{noDiscovery:true,include:['react-native-paper','color','react','react-dom','react-dom/client','react-native-web','react/jsx-runtime','react/jsx-dev-runtime','merge-options'],exclude:['react-native-svg']},
  esbuild:{jsx:'automatic'},
  cacheDir:process.env.CT_CONTACT_CACHE ?? resolve(here,'node_modules','.vite'),
  server:{host:'127.0.0.1',port:Number(process.env.CT_CONTACT_FIXTURE_PORT??4688),strictPort:true,hmr:false,
    fs:{allow:[repo,...(process.env.CT_CONTACT_FIXTURE_WORKSPACE?[process.env.CT_CONTACT_FIXTURE_WORKSPACE]:[])]}},
});
await server.listen();
server.printUrls();
