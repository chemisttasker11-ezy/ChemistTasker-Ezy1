const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const read = p => readFileSync(resolve(__dirname, '..', p), 'utf8');
test('marketplace browser routes native category and mode filters to the approved catalogue API', () => {
 const src=read('features/parity/marketplace.tsx');
 assert.match(src,/api\.listListings\(browseQuery\(\{search:query,category:categoryFilter,mode:modeFilter\}\)\)/);
 const filter=read('app/marketplace/filters.tsx');
 assert.match(filter,/router\.replace\(\{\s*pathname: '\/marketplace',\s*params: browseQuery\(\{ search: query, category, mode \}\)/);
 assert.match(filter,/listCategories\(\)/);
 assert.match(filter,/categorySlug\(row\)/);
 assert.doesNotMatch(filter,/listListings\(/);
 assert.match(src,/categorySlug\(category\)/);
 assert.match(src,/request===requestRef\.current/);
 assert.match(src,/listingCount/);
});
test('mobile ordinary-goods enquiry requires meaningful message, identity access and authorized buying context', () => {
 const src=read('features/parity/marketplace.tsx');
 assert.match(src,/api\.getAccess\(\)/);
 assert.match(src,/options\.can_trade_personally\|\|options\.can_trade_for_pharmacy/);
 assert.match(src,/MarketplaceAccessResolution access=\{options\}/);
 assert.match(src,/api\.getEligibility\(listing\.id/);
 assert.match(src,/enquiryValidation\(message\)/);
 assert.match(src,/!access\?\.can_trade_personally/);
 assert.match(src,/eligible_pharmacies/);
 assert.doesNotMatch(src,/terms:\{intent:'ENQUIRY'\}/);
 assert.match(src,/client_request_id:requestIdRef\.current/);
 assert.doesNotMatch(src,/Interested via ChemistTasker mobile Marketplace/);
});
test('every role can review real OS notification settings rather than a cosmetic toggle', () => {
 const preferences=read('app/app-preferences.tsx');
 assert.match(preferences,/Notifications\.getPermissionsAsync\(\)/);
 assert.match(preferences,/Linking\.openSettings\(\)/);
 assert.match(preferences,/router\.push\('\/notifications'/);
 for(const role of ['pharmacist','otherstaff','explorer','owner','organization']){
   const src=read(`roles/${role}/profile.tsx`);
   assert.match(src,/\/app-preferences/);
 }
 for(const role of ['owner','organization']){
   assert.doesNotMatch(read(`roles/${role}/profile.tsx`),/notificationsEnabled|setNotificationsEnabled/);
 }
});

test('marketplace account switch invalidates in-flight eligibility, enquiry and terms refresh',()=>{
 const src=read('features/parity/marketplace.tsx');
 assert.match(src,/const request=requestRef\.current;\s*submittingRef\.current=true/);
 assert.match(src,/if\(request!==requestRef\.current\)return;\s*if\(!eligibility\.can_enquire\)/);
 assert.match(src,/await api\.createEnquiry[\s\S]*?if\(request!==requestRef\.current\)return;\s*setSubmitted\(true\)/);
 assert.match(src,/const refreshed=await api\.getAccess\(\);if\(request===requestRef\.current\)setAccess\(refreshed\)/);
 assert.match(src,/if\(request===requestRef\.current\)\{submittingRef\.current=false;setBusy\(false\);\}/);
});

test('catalogue load-more honors backend pagination and abandons stale filter results',()=>{
 const src=read('features/parity/marketplace.tsx');
 assert.match(src,/api\.listListings\(\{\.\.\.browseQuery\(\{search:query,category:categoryFilter,mode:modeFilter\}\),page:pageNumber\}\)/);
 assert.match(src,/moreRequest!==moreRequestRef\.current/);
 assert.match(src,/parentRequest!==requestRef\.current/);
 assert.match(src,/appendBrowsePage\(existing,rows\)/);
 assert.match(src,/nextBrowsePage\(page,pageNumber\)/);
 assert.match(src,/Load more listings/);
 assert.match(src,/More listings unavailable/);
});


test('private seller and enquiry screens remount when authenticated account or session changes',()=>{
 const src=read('features/parity/marketplace.tsx');
 assert.match(src,/MarketplaceParityScreen\(\{screen\}/);
 assert.match(src,/MarketplaceParityContent key=\{\`\$\{user\?\.id\?\?'signed-out'\}:\$\{getSessionGeneration\(\)\}:\$\{screen\}\`\}/);
 assert.match(src,/const draftScope=String\(user\?\.id/);
});

test('seller listing submit and audience mutations are synchronous single-flight and recover in place',()=>{
 const src=read('features/parity/marketplace.tsx');
 assert.match(src,/function MyListingDetail\(/);
 assert.match(src,/const actionBusyRef=useRef\(false\)/);
 assert.match(src,/if\(!row\|\|actionBusyRef\.current\|\|!stillCurrent\(\)\|\|!row\.allowed_actions\?\.includes\(action\)\)return/);
 assert.match(src,/if\(!row\|\|!next\|\|actionBusyRef\.current\)return/);
 assert.match(src,/finally\{actionBusyRef\.current=false;setBusy\(false\);\}/);
 assert.match(src,/title="Listing action could not be completed"/);
 assert.match(src,/onRetry=\{onReload\}/);
});
