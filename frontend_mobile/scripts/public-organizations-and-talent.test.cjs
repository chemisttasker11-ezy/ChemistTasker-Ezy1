const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const read = path => readFileSync(resolve(__dirname, '..', path), 'utf8');
test('public organization reads the established source without exposing account-only fields', () => {
  const src = read('app/explore/organization/[slug].tsx');
  assert.match(src, /getPublicOrganization\(slug\)/);
  assert.match(src, /safePublicUrl\(organization\?\.cover_image_url/);
  assert.match(src, /params: \{ organization: String\(organization\.id\) \}/);
  assert.doesNotMatch(src, /email|bank_details|phone_number/);
});
test('public organization 404 shows the message without a useless Retry', () => {
  const src = read('app/explore/organization/[slug].tsx');
  assert.match(src, /setNotFound\(failure\?\.status === 404\)/);
  assert.match(src, /\{notFound \? null : <Button onPress=\{\(\) => void load\(\)\}>Retry<\/Button>\}/);
});
const {talentHarness,datum,collect} = require('./m4-discovery-behaviour.cjs');

test('native public talent sends QR scope to server and reads only the requested page',async()=>{
  const app=talentHarness('REF-22');
  app.queue.push({count:1,next:null,results:[datum(22,{role_title:'Pharmacist',phone_number:'Personal phone 0412345678',date_of_birth:'Private date of birth 1990-01-01'})]});
  const tree=await app.render();
  assert.deepEqual(app.calls.map(x=>x.page),[1]);
  assert.equal(app.calls[0].page_size,10);
  assert.equal(app.calls[0].reference_code,'REF-22');
  assert.deepEqual(collect(tree,'Card').map(x=>x.key??'Card').length,1);
  const titles=collect(tree,'Text').map(x=>String(x.children)).join(' ');
  assert.match(titles,/Pharmacist/);
  assert.doesNotMatch(titles,/Personal phone|Private date of birth/);
  const signIn=collect(tree,'Button').find(x=>x.children==='Sign in to contact talent');
  assert.ok(signIn,'anonymous users are offered only a login handoff');
  signIn.onPress();
  assert.equal(app.routes.length,1);
  assert.equal(app.routes[0].pathname,'/login');
  assert.equal(app.routes[0].params.returnTo,'/explore/talent-board?reference_code=REF-22');
  assert.equal(app.calls.some(call=>call.method && call.method!=='GET'),false);
  app.ui.unmount();
});
