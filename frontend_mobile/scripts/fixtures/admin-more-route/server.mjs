import { createServer } from '../../../../frontend_web/node_modules/vite/dist/node/index.js';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const mobile=resolve(here,'../../..');
const repo=resolve(mobile,'..');
const native=resolve(here,'unused-native.jsx');
const platform=resolve(here,'../post-shift-route/platform.jsx');
const route=resolve(here,'./root-navigation.jsx');
const session=resolve(here,'session.mjs');
const server=await createServer({
  root:here,configFile:false,define:{__DEV__:'true',global:'globalThis'},
  resolve:{extensions:['.web.mjs','.web.js','.mjs','.js','.mts','.ts','.jsx','.tsx','.json'],
    dedupe:['react','react-dom','react-native-web','react-native-paper'],
    alias:[
      {find:/^expo$/,replacement:native},
      {find:'@chemisttasker/shared-core',replacement:resolve(repo,'shared-core')},
      {find:/^.*context\/AuthContext$/,replacement:session},
      {find:/^.*context\/AdminWorkspaceContext$/,replacement:session},
      {find:/^.*context\/WorkspaceContext$/,replacement:session},
      {find:'@/config/api',replacement:session},
      {find:'@/components/shell',replacement:resolve(here,'shell.jsx')},
      {find:'expo-notifications',replacement:native},
      {find:'@/utils/pushNotifications',replacement:native},
      {find:'@react-native-community/netinfo',replacement:resolve(here,'network.mjs')},
      {find:'@react-native-async-storage/async-storage',replacement:platform},
      {find:/.*useUnsavedChangesGuard$/,replacement:platform},
      {find:/.*UnsavedChangesRegistryProvider$/,replacement:resolve(here,'guard.mjs')},
      {find:/.*expo-linking$/,replacement:native},
      {find:/.*expo-web-browser$/,replacement:native},
      {find:'@/utils/authSession',replacement:session},
      {find:'@/components/security/GuardedModal',replacement:resolve(here,'../manager-roster-route/date-seam.jsx')},
      {find:'expo-file-system',replacement:native},
      {find:'expo-sharing',replacement:native},
      {find:/.*FinanceInvoiceEditor$/,replacement:native},
      {find:/.*InvoiceReminderDialog$/,replacement:native},
      {find:/^.*BrandLoader$/,replacement:platform},
      {find:'expo-router',replacement:route},
      {find:'expo-haptics',replacement:resolve(here,'../manager-roster-route/haptics.jsx')},
      {find:'expo-image',replacement:platform},
      {find:'expo-image-picker',replacement:native},
      {find:'expo-linear-gradient',replacement:resolve(mobile,'node_modules/expo-linear-gradient/build/LinearGradient.js')},
      {find:'react-native-safe-area-context',replacement:platform},
      {find:'react-native-svg',replacement:resolve(here,'svg.jsx')},
      {find:'react-native-reanimated',replacement:resolve(here,'../post-shift-route/animations.jsx')},
      {find:'@expo/vector-icons/MaterialCommunityIcons',replacement:resolve(here,'../post-shift-route/papericons.jsx')},
      {find:/^lucide-react-native$/,replacement:resolve(repo,'frontend_web/node_modules/lucide-react/dist/esm/lucide-react.js')},
      {find:/^react-native$/,replacement:resolve(here,'rn.mjs')},
      {find:'@',replacement:mobile},
    ]},
  optimizeDeps:{noDiscovery:true,include:['react-native-paper','color','react','react-dom','react-dom/client','react-native-web','react/jsx-runtime','react/jsx-dev-runtime','merge-options'],exclude:['react-native-svg']},
  esbuild:{jsx:'automatic'},
  cacheDir:resolve(here,'node_modules','.vite'),
  server:{host:'127.0.0.1',port:Number(process.env.CT_ADMIN_MORE_PORT??4598),strictPort:true,hmr:false,
    fs:{allow:[repo,...(process.env.CT_ADMIN_MORE_WORKSPACE?[process.env.CT_ADMIN_MORE_WORKSPACE]:[])]}},
});
await server.listen();
server.printUrls();
