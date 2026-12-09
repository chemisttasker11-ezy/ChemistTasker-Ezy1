import { configureApi } from '@chemisttasker/shared-core';

const scenario = new URLSearchParams(location.search).get('case');
const alias = location.pathname.split('/')[1];
const profiles = {
  pharmacist: [107, 'PHARMACIST'],
  explorer: [109, 'EXPLORER'],
  admin: [111, 'PHARMACIST'],
  organization: [113, 'ORG_ADMIN'],
  otherstaff: [115, 'OTHER_STAFF'],
  owner: [117, 'OWNER'],
  shared: [119, 'OTHER_STAFF'],
};
if (!Object.hasOwn(profiles, alias)) throw new Error('Unknown synthetic inbox profile');
const [id, role] = profiles[alias];
const user = { id, role };
const accessToken = 'synthetic-inbox-' + id;
export const useAuth = () => ({ user, access: accessToken, isLoading: false });
export const getSessionGeneration = () => 1;
const origin = 'https://fixture.invalid';
const requests = window.inboxReads = [];
const unexpected = window.inboxUnexpected = [];
window.roomForbidden = [];
const roomReads = new Map();
const json = (code,value) => new Response(JSON.stringify(value), { status:code,headers:{'Content-Type':'application/json'} });
const transport = (input, options = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const method = options.method ?? 'GET';
  const auth = new Headers(options.headers).get('Authorization') === 'Bearer ' + accessToken;
  const key = url.pathname;
  const detail = ['/api/v1/rooms/71/','/api/v1/rooms/71/messages/'].includes(key);
  const inbox = ['/api/v1/rooms/','/api/v1/rooms/shift-contacts/','/api/v1/my-memberships/'].includes(key);
  if (url.origin !== origin || !auth || method !== 'GET' || !(detail || inbox) || (detail && scenario !== 'retry')) {
    unexpected.push([method,key]); return Promise.resolve(json(500,{}));
  }
  requests.push([method,key,id,url.search]);
  if (detail) {
    const reads=1+(roomReads.get(key)??0);
    roomReads.set(key,reads);
    if (reads===1) return Promise.resolve(json(503,{detail:'Synthetic private room detail'}));
    return Promise.resolve(json(alias==='shared'?404:403,{detail:'Synthetic private room detail'}));
  }
  if (key !== '/api/v1/rooms/') return Promise.resolve(json(200,{results:[],next:null}));
  const results = role === 'EXPLORER' ? [] : [{id:id+100,type:'GROUP',title:'Synthetic team '+alias,is_pinned:false,unread_count:0}];
  return Promise.resolve(json(200,{results,next:null}));
};
configureApi({baseURL:origin+'/api/v1',fetchImpl:transport,getToken:async () => accessToken,getSessionGeneration});
