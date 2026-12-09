import { createServer } from '../../../../frontend_web/node_modules/vite/dist/node/index.js';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const mobile=resolve(here,'../../..');
const repo=resolve(mobile,'..');
const platform=resolve(here,'../post-shift-route/platform.jsx');
const route=resolve(here,'../manager-roster-route/navigation.jsx');
const session=resolve(here,'session.mjs');
const server=await createServer({
  root:here,configFile:false,define:{__DEV__:'true',global:'globalThis'},
  resolve:{extensions:['.web.mjs','.web.js','.mjs','.js','.mts','.ts','.jsx','.tsx','.json'],
    dedupe:['react','react-dom','react-native-web','react-native-paper'],
    alias:[
      {find:'@/components/RootPageHeader',replacement:session},
      {find:'@/context/AuthContext',replacement:session},
      {find:'@/utils/authSession',replacement:session},
      {find:'@/context/AdminWorkspaceContext',replacement:session},
      {find:'@/utils/apiClient',replacement:session},
      {find:'@/roles/shared/forms/UnsavedChangesRegistryProvider',replacement:session},
      {find:/^.*BrandLoader$/,replacement:platform},
      {find:'expo-router',replacement:route},
      {find:'expo-haptics',replacement:resolve(here,'../manager-roster-route/haptics.jsx')},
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
  cacheDir:resolve(here,'node_modules','.vite'),
  server:{host:'127.0.0.1',port:Number(process.env.CT_NOTIFICATION_RECEIPT_PORT??4612),strictPort:true,hmr:false,
    fs:{allow:[repo,...(process.env.CT_NOTIFICATION_RECEIPT_WORKSPACE?[process.env.CT_NOTIFICATION_RECEIPT_WORKSPACE]:[])]}},
});
await server.listen();
server.printUrls();
