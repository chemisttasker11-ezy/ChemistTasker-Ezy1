import { createServer } from '../../../../frontend_web/node_modules/vite/dist/node/index.js';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const mobile=resolve(here,'../../..');
const repo=resolve(mobile,'..');
const fixture=(path)=>resolve(here,path);
const seams=fixture('seams.jsx');
const server=await createServer({
  root:here,configFile:false,define:{__DEV__:'false',global:'globalThis',
    'process.env.EXPO_PUBLIC_RECAPTCHA_SITE_KEY':process.env.CT_AUTH_ENTRY_ROLE_FIXTURE ? JSON.stringify('unused-fixture-site-key') : 'undefined'},
  plugins:[{name:'expo-static-asset-urls',enforce:'pre',transform(code,id){
    if(!id.startsWith(mobile+'/')||id.includes('/node_modules/'))return;
    const next=code.replace(/require\((['"])([.][^'"]+\.(?:png|jpe?g|webp))\1\)/g,'new URL($1$2$1, import.meta.url).href');
    if(next!==code)return {code:next,map:null};
  }}],
  resolve:{extensions:['.web.mjs','.web.js','.mjs','.js','.mts','.ts','.jsx','.tsx','.json'],
    dedupe:['react','react-dom','react-native-web'],
    alias:[
      {find:/^(?:\.\.\/|@\/)context\/AuthContext$/,replacement:seams},
      {find:/^(?:\.\.\/|@\/)utils\/(?:authSession|ownerSetup|mobilePersona|biometricAuth|nativeIdentityTransport)$/,replacement:seams},
      {find:'@/features/explore/webLinks',replacement:seams},
      {find:'@/components/security/GuardedModal',replacement:seams},
      {find:'@fixture-public-legal',replacement:resolve(repo,'shared-core/src/domains/auth/legal.ts')},
      {find:'@fixture-newcomer',replacement:resolve(repo,'shared-core/src/domains/onboarding/newcomer.ts')},
      {find:'@chemisttasker/shared-core',replacement:seams},
      {find:'expo-status-bar',replacement:seams},
      {find:'expo-image',replacement:fixture('../post-shift-route/platform.jsx')},
      {find:'expo-linear-gradient',replacement:resolve(mobile,'node_modules/expo-linear-gradient/build/LinearGradient.js')},
      {find:'react-native-webview',replacement:seams},
      {find:'expo-router',replacement:fixture('navigation.jsx')},
      {find:'expo-haptics',replacement:fixture('../manager-roster-route/haptics.jsx')},
      {find:'react-native-safe-area-context',replacement:fixture('../post-shift-route/platform.jsx')},
      {find:'react-native-reanimated',replacement:fixture('animations.jsx')},
      {find:/^lucide-react-native$/,replacement:resolve(repo,'frontend_web/node_modules/lucide-react/dist/esm/lucide-react.js')},
      {find:/^react-native$/,replacement:fixture('../post-shift-route/rn.mjs')},
      {find:'@',replacement:mobile},
    ]},
  optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react-native-web','react/jsx-runtime','react/jsx-dev-runtime']},
  esbuild:{jsx:'automatic'},cacheDir:fixture('node_modules/.vite'),
  server:{host:'127.0.0.1',port:Number(process.env.CT_PASSWORD_ENTRY_PORT??47845),strictPort:true,hmr:false,
    fs:{allow:[repo,...(process.env.CT_AUTH_RECOVERY_WORKSPACE?[process.env.CT_AUTH_RECOVERY_WORKSPACE]:[])]}},
});
await server.listen();
server.printUrls();
