import { createServer } from '../../../../frontend_web/node_modules/vite/dist/node/index.js';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const mobile=resolve(here,'../../..');
const repo=resolve(mobile,'..');
const platform=resolve(here,'../post-shift-route/platform.jsx');
const route=resolve(here,'../owner-setup-route/navigation.jsx');
const session=resolve(here,'session.mjs');
const seams=resolve(here,'seams.jsx');
const server=await createServer({
  root:here,configFile:false,define:{__DEV__:'true',global:'globalThis','process.env.EXPO_PUBLIC_API_URL':'"https://fixture.invalid/api/v1"'},
  plugins:[{name:'expo-static-asset-urls',enforce:'pre',transform(code,id){
    if(!id.startsWith(mobile+'/')||id.includes('/node_modules/'))return;
    const next=code.replace(/require\((['"])([.][^'"]+\.(?:png|jpe?g|webp))\1\)/g,'new URL($1$2$1, import.meta.url).href');
    if(next!==code)return {code:next,map:null};
  }}],
  resolve:{extensions:['.web.mjs','.web.js','.mjs','.js','.mts','.ts','.jsx','.tsx','.json'],
    dedupe:['react','react-dom','react-native-web','react-native-paper'],
    alias:[
      {find:/^@chemisttasker\/shared-core$/,replacement:resolve(repo,'shared-core/dist/index.js')},
      {find:'@/utils/authSession',replacement:session},
      {find:/^.*context\/AhpraContext$/,replacement:session},
      {find:'@react-native-async-storage/async-storage',replacement:resolve(here,'../owner-setup-route/storage.mjs')},
      {find:/^.*context\/AuthContext$/,replacement:session},
      {find:'@/context/WorkspaceContext',replacement:session},
      {find:'expo-router/react-navigation',replacement:seams},
      {find:'expo-constants',replacement:seams},
      {find:'expo-image-picker',replacement:seams},
      {find:'expo-status-bar',replacement:seams},
      {find:/^.*features\/explore\/webLinks$/,replacement:seams},
      {find:'expo-document-picker',replacement:seams},
      {find:'expo-web-browser',replacement:seams},
      {find:/^.*\/GooglePlacesInput$/,replacement:seams},
      {find:/^.*\/AccountLifecyclePanel$/,replacement:seams},
      {find:/^.*\/assets\/skill-symbols$/,replacement:seams},
      {find:/^.*\/components\/SkillIcon$/,replacement:seams},
      {find:/^.*\/PharmacySoftwareFields$/,replacement:seams},
      {find:/^.*BrandLoader$/,replacement:platform},
      {find:'expo-router',replacement:route},
      {find:'expo-haptics',replacement:resolve(here,'../manager-roster-route/haptics.jsx')},
      {find:'@/components/security/GuardedModal',replacement:resolve(here,'../manager-roster-route/date-seam.jsx')},
      {find:'expo-clipboard',replacement:seams},
      {find:'@/features/parity/ShareQr',replacement:seams},
      {find:'@react-native-community/netinfo',replacement:seams},
      {find:'expo-image',replacement:platform},
      {find:'expo-linear-gradient',replacement:seams},
      {find:'react-native-safe-area-context',replacement:platform},
      {find:'react-native-reanimated',replacement:resolve(here,'../owner-setup-route/animations.jsx')},
      {find:'@expo/vector-icons/MaterialCommunityIcons',replacement:resolve(here,'../post-shift-route/papericons.jsx')},
      {find:/^@expo\/vector-icons$/,replacement:seams},
      {find:/^lucide-react-native$/,replacement:resolve(repo,'frontend_web/node_modules/lucide-react/dist/esm/lucide-react.js')},
      {find:/^react-native$/,replacement:resolve(here,'../owner-setup-route/rn.mjs')},
      {find:'@',replacement:mobile},
    ]},
  optimizeDeps:{noDiscovery:true,include:['react-native-paper','lucide-react-native','color','react','react-dom','react-dom/client','react-native-web','react/jsx-runtime','react/jsx-dev-runtime','merge-options'],exclude:['react-native-svg']},
  esbuild:{jsx:'automatic'},
  cacheDir:resolve(here,'node_modules','.vite-'+(process.env.CT_OWNER_PROFILE_PORT??5698)),
  server:{host:'127.0.0.1',port:Number(process.env.CT_OWNER_PROFILE_PORT??5698),strictPort:true,hmr:false,
    fs:{allow:[repo,...(process.env.CT_OWNER_PROFILE_WORKSPACE?[process.env.CT_OWNER_PROFILE_WORKSPACE]:[])]}},
});
await server.listen();
server.printUrls();
