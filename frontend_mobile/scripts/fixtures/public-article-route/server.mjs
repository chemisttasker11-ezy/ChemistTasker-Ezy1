import { createServer } from '../../../../frontend_web/node_modules/vite/dist/node/index.js';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const mobile=resolve(here,'../../..');
const repo=resolve(mobile,'..');
const platform=resolve(here,'../post-shift-route/platform.jsx');
const route=resolve(here,'navigation.jsx');
const session=resolve(here,'transport.mjs');
const seams=resolve(here,'../explorer-basic-info-route/seams.jsx');
const server=await createServer({
  root:here,configFile:false,define:{__DEV__:'true',global:'globalThis'},
  resolve:{extensions:['.web.mjs','.web.js','.mjs','.js','.mts','.ts','.jsx','.tsx','.json'],
    dedupe:['react','react-dom','react-native-web','react-native-paper'],
    alias:[
      ...(process.argv.includes('--fixture-original') ? ['ArticleFeed', 'ArticleDetail'].map(name => ({
        find: '@/features/explore/' + name, replacement: resolve(mobile,'features/explore/' + name + '.fixture-baseline.tsx'),
      })) : []),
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
      {find:/^react-native$/,replacement:resolve(here,'../post-shift-route/rn.mjs')},
      {find:'@',replacement:mobile},
    ]},
  optimizeDeps:{noDiscovery:true,include:['react-native-paper','lucide-react-native','color','react','react-dom','react-dom/client','react-native-web','react/jsx-runtime','react/jsx-dev-runtime','merge-options'],exclude:['react-native-svg']},
  esbuild:{jsx:'automatic'},
  cacheDir:resolve(here,'node_modules','.vite-'+(process.env.CT_PUBLIC_ARTICLE_PORT??4669)),
  server:{host:'127.0.0.1',port:Number(process.env.CT_PUBLIC_ARTICLE_PORT??4669),strictPort:true,hmr:false,
    fs:{allow:[repo,...(process.env.CT_PUBLIC_ARTICLE_WORKSPACE?[process.env.CT_PUBLIC_ARTICLE_WORKSPACE]:[])]}},
});
await server.listen();
server.printUrls();
