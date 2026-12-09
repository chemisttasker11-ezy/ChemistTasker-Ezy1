import { createServer } from '../../../../frontend_web/node_modules/vite/dist/node/index.js';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const mobile=resolve(here,'../../..');
const repo=resolve(mobile,'..');
const seam=resolve(here,'seams.jsx');
const platform=resolve(here,'../post-shift-route/platform.jsx');
const session=resolve(here,'session.mjs');
const server=await createServer({
  plugins:[{ name:'local-artwork-for-browser', enforce:'pre', transform(code, id) {
    if (!id.startsWith(mobile + '/') || id.includes('/node_modules/') || !code.includes('require(')) return;
    const imports=[];
    const out=code.replace(/require\(['"](\.{1,2}\/[^'"]+\.png|@chemisttasker\/shared-core\/skills_registry\.json)['"]\)/g, (_, asset) => {
      const name='fixtureAsset'+imports.length;
      imports.push('import '+name+' from '+JSON.stringify(asset)+';');
      return asset.endsWith('.png') ? '({uri:'+name+'})' : name;
    });
    return imports.join('\n')+'\n'+out;
  }}],
  root:here,configFile:false,define:{__DEV__:'true',global:'globalThis',
    ...Object.fromEntries(['WEB_URL','API_URL','WEB_PLACES','IOS_PLACES','ANDROID_PLACES','PLACES_KEY','MAPS_API_KEY','ENABLE_NATIVE_MAP_PREVIEW'].map(key=>['process.env.EXPO_PUBLIC_'+key,'""']))},
  resolve:{extensions:['.web.mjs','.web.js','.mjs','.js','.mts','.ts','.jsx','.tsx','.json'],
    dedupe:['react','react-dom','react-native-web','react-native-paper'],
    alias:[
      {find:'@/context/AuthContext',replacement:session},
      {find:'@/components/security/GuardedModal',replacement:resolve(here,'../manager-roster-route/date-seam.jsx')},
      {find:new RegExp("^.*context/AuthContext$"),replacement:session},
      {find:/.*GooglePlacesInput$/,replacement:seam},
      {find:new RegExp('^.*utils/authSession$'),replacement:session},
      {find:'expo-secure-store',replacement:resolve(here,'device.jsx')},
      {find:/.*useUnsavedChangesGuard$/,replacement:seam},
      {find:/^.*BrandLoader$/,replacement:platform},
      {find:/^@expo\/vector-icons$/,replacement:seam},
      {find:'@react-native-async-storage/async-storage',replacement:platform},
      {find:'expo-router',replacement:resolve(here,'navigation.jsx')},
      {find:'@/context/WorkspaceContext',replacement:session},
      {find:'expo-camera',replacement:resolve(here,'device.jsx')},
      {find:'expo-web-browser',replacement:resolve(here,'device.jsx')},
      {find:'react-native-svg',replacement:resolve(here,'../admin-more-route/svg.jsx')},
      {find:/^.*BrandActivityIndicator$/,replacement:resolve(here,'device.jsx')},
      {find:'expo-constants',replacement:resolve(here,'../explorer-basic-info-route/seams.jsx')},
      {find:'expo-haptics',replacement:resolve(here,'../manager-roster-route/haptics.jsx')},
      {find:'expo-image',replacement:platform},
      {find:'expo-linear-gradient',replacement:platform},
      {find:'react-native-safe-area-context',replacement:platform},
      {find:'react-native-reanimated',replacement:resolve(here,'../post-shift-route/animations.jsx')},
      {find:'@expo/vector-icons/MaterialCommunityIcons',replacement:resolve(here,'../post-shift-route/papericons.jsx')},
      {find:/^lucide-react-native$/,replacement:resolve(repo,'frontend_web/node_modules/lucide-react/dist/esm/lucide-react.js')},
      {find:/^react-native$/,replacement:resolve(here,'rn.mjs')},
      {find:'@',replacement:mobile},
    ]},
  optimizeDeps:{noDiscovery:true,include:['react-native-paper','color','react','react-dom','react-dom/client','react-native-web','react/jsx-runtime','react/jsx-dev-runtime','merge-options'],exclude:['react-native-svg']},
  esbuild:{jsx:'automatic'},
  cacheDir:resolve(here,'node_modules','.vite'),
  server:{host:'127.0.0.1',port:Number(process.env.CT_QR_FIXTURE_PORT??4974),strictPort:true,hmr:false,
    fs:{allow:[repo,...(process.env.CT_QR_FIXTURE_WORKSPACE?[process.env.CT_QR_FIXTURE_WORKSPACE]:[])]}},
});
await server.listen();
server.printUrls();
