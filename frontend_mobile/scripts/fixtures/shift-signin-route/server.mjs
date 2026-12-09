import { createServer } from '../../../../frontend_web/node_modules/vite/dist/node/index.js';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const mobile=resolve(here,'../../..');
const repo=resolve(mobile,'..');
const platform=resolve(here,'../post-shift-route/platform.jsx');
const route=resolve(here,'navigation.jsx');
const session=resolve(here,'transport.mjs');
const seams=resolve(here,'seams.jsx');
const server=await createServer({
  plugins:[{ name:'native-assets-for-browser', enforce:'pre', transform(code, id) {
    if (!id.startsWith(mobile + '/') || id.includes('/node_modules/') || !code.includes('require(')) return;
    const imports=[];
    const transformed=code.replace(/require\(['"](\.{1,2}\/[^'"]+\.png)['"]\)/g, (_, asset) => {
      const variable='nativeAsset'+imports.length;
      imports.push('import '+variable+' from '+JSON.stringify(asset)+';');
      return variable;
    });
    return imports.join('\n')+'\n'+transformed;
  }}],
  root:here,configFile:false,define:{__DEV__:'true',global:'globalThis','process.env.EXPO_PUBLIC_RECAPTCHA_SITE_KEY':'""'},
  resolve:{extensions:['.web.mjs','.web.js','.mjs','.js','.mts','.ts','.jsx','.tsx','.json'],
    dedupe:['react','react-dom','react-native-web','react-native-paper'],
    alias:[
      {find:/^.*utils\/authSession$/,replacement:session},
      {find:/^.*context\/(?:WorkspaceContext|AdminWorkspaceContext)$/,replacement:session},
      {find:/^.*utils\/(?:biometricAuth|nativeIdentityTransport|ownerSetup)$/,replacement:session},
      {find:'react-native-webview',replacement:seams},
      {find:"@react-native-community/slider",replacement:seams},
      {find:/^expo-(?:status-bar|document-picker|image-picker|clipboard)$/,replacement:seams},
      {find:"react-native-google-places-autocomplete",replacement:seams},
      {find:/^expo-(?:file-system|sharing)$/,replacement:resolve(here,"../pharmacist-invoice-route/unused-native.jsx")},
      {find:/^.*utils\/pushNotifications$/,replacement:resolve(here,"../poster-shift-link-route/seams.jsx")},
      {find:'expo-secure-store',replacement:platform},
      {find:'@react-native-async-storage/async-storage',replacement:platform},
      {find:/^.*context\/AuthContext$/,replacement:session},
      {find:'@/config/api',replacement:session},
      {find:'expo-router/react-navigation',replacement:seams},
      {find:'expo-constants',replacement:seams},
      {find:'expo-web-browser',replacement:seams},
      {find:'expo-router',replacement:route},
      {find:/^.*BrandLoader$/,replacement:platform},
      {find:'expo-haptics',replacement:resolve(here,'../manager-roster-route/haptics.jsx')},
      {find:'expo-image',replacement:platform},
      {find:'expo-linear-gradient',replacement:seams},
      {find:'react-native-safe-area-context',replacement:platform},
      {find:'react-native-reanimated',replacement:resolve(here,'../post-shift-route/animations.jsx')},
      {find:'@expo/vector-icons/MaterialCommunityIcons',replacement:resolve(here,'../post-shift-route/papericons.jsx')},
      {find:/^@expo\/vector-icons$/,replacement:seams},
      {find:/^lucide-react-native$/,replacement:resolve(repo,'frontend_web/node_modules/lucide-react/dist/esm/lucide-react.js')},
      {find:/^react-native$/,replacement:resolve(here,'rn.mjs')},
      {find:/^@chemisttasker\/shared-core$/,replacement:resolve(repo,'shared-core/dist/index.js')},
      {find:'@',replacement:mobile},
    ]},
  optimizeDeps:{noDiscovery:true,include:['react-native-paper','lucide-react-native','color','react','react-dom','react-dom/client','react-native-web','react/jsx-runtime','react/jsx-dev-runtime','merge-options'],exclude:['react-native-svg']},
  esbuild:{jsx:'automatic'},
  cacheDir:resolve(here,'node_modules','.vite-'+(process.env.CT_SHIFT_SIGNIN_PORT??4691)),
  server:{host:'127.0.0.1',port:Number(process.env.CT_SHIFT_SIGNIN_PORT??4691),strictPort:true,hmr:false,
    fs:{allow:[repo,...(process.env.CT_SHIFT_SIGNIN_WORKSPACE?[process.env.CT_SHIFT_SIGNIN_WORKSPACE]:[])]}},
});
await server.listen();
server.printUrls();
