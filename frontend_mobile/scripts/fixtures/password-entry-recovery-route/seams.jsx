import { useSyncExternalStore } from 'react';
import { getLegalDocuments as requestPublicLegal } from '@fixture-public-legal';
export { versionsFromLegalDocuments, legalDocumentPath } from '@fixture-public-legal';
export { NEWCOMER_TYPES, NEWCOMER_MINIMUM_AGE, ageFromBirthDate } from '@fixture-newcomer';
window.fixtureForbidden=[];
window.fixtureLegalReads=[];
const blocked=()=>{window.fixtureForbidden.push('identity-write-or-external-action');throw new Error('Credential and transport work is outside this fixture');};
const scenario=new URLSearchParams(location.search).get('scenario');
const mobileFixture=location.pathname==='/mobile-verify';
const role=scenario==='mobile-otherstaff'?'OTHER_STAFF':'PHARMACIST';
const fixtureUser={id:77,role,first_name:'First Fixture',last_name:'Private Fixture',username:'fixture-one',
  mobile_number:scenario==='mobile-request-held'||scenario==='mobile-resend-held'?'0410000000':''};
let generation=1;
let auth={user:mobileFixture?fixtureUser:null,isLoading:false,expiredSession:null,register:blocked,
  loginWithCredentials:blocked,completeTwoFactor:blocked,loginWithStoredSession:blocked,logout:blocked,
  verifyOTP:blocked,resendOTP:blocked,markMobileVerified:blocked,markMobileCheckSkipped:blocked};
const listeners=new Set();
function subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)}
export const useAuth=()=>useSyncExternalStore(subscribe,()=>auth);
window.switchFixtureAccount=()=>{
  generation++;
  const user={id:88,role,first_name:'Second Fixture',last_name:'Current Fixture',username:'fixture-two',mobile_number:''};
  auth={...auth,user};
  listeners.forEach(notify=>notify());
};
window.fixtureMobileAttempts=[];
function identityStub(kind,payload){
  const permitted=kind==='request' ? ['mobile-request-held','mobile-resend-held'].includes(scenario) : scenario==='mobile-resend-held';
  if(!permitted || auth.user?.id!==77) return blocked();
  window.fixtureMobileAttempts.push({kind,userId:auth.user.id,payload});
  if(kind==='request' && scenario==='mobile-resend-held')return Promise.resolve({});
  return new Promise(resolve=>{window.releaseFixtureMobile=()=>resolve({});});
}
export const mobileRequestOtp=payload=>identityStub('request',payload);
export const mobileResendOtp=payload=>identityStub('resend',payload);
export const mobileVerifyOtp=blocked;
export const skipMobileOverseas=blocked;
export { canSkipOverseasMobileCheck } from '@fixture-newcomer';
export const getRegistrationCorrection=()=>null;
export const clearRegistrationCorrection=blocked;
export const passwordReset=blocked;
export const passwordResetConfirm=blocked;
export const rememberRegistrationCorrection=blocked;
export const SESSION_ENDED_MESSAGE='Your session ended.';
export const getSessionGeneration=()=>generation;
export const getExpiredPostingDestination=blocked;
export const nativeIdentityTransport=new Proxy({}, {get:()=>blocked});
export const resolveInitialWorkspace=blocked;
export const getOwnerSetupStatus=blocked;
export const openWebPage=blocked;
export const authenticateWithBiometrics=blocked;
export const disableBiometricLogin=blocked;
export const enableBiometricLogin=blocked;
export const getBiometricAvailability=async()=>({available:false,label:'biometrics'});
export const getSavedBiometricUser=async()=>null;
export const StatusBar=()=>null;
export const WebView=()=>null;
export const GuardedModal=()=>null;

export const GuardedDatePickerModal=()=>null;
export function getLegalDocuments() {
  return requestPublicLegal({baseUrl:'https://fixture.invalid/api/v1',fetchImpl:async (input,init={})=>{
    const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
    const method=init.method??'GET';
    const auth=new Headers(init.headers).has('Authorization');
    if(url.href!=='https://fixture.invalid/api/v1/users/legal/documents/'||method!=='GET'||auth)return blocked();
    window.fixtureLegalReads.push({path:url.pathname,method,auth});
    if(scenario==='welcome-retry'&&window.fixtureLegalReads.length===1)
      return new Response('{}',{status:503,headers:{'content-type':'application/json'}});
    const document={title:'Synthetic legal document',effective_date:'2026-12-01',sections:[]};
    return new Response(JSON.stringify(Object.fromEntries(
      ['terms-of-service','privacy-policy'].map(key=>[key,{current:'fixture-only',versions:{'fixture-only':document}}]))),
      {status:200,headers:{'content-type':'application/json'}});
  }});
}
