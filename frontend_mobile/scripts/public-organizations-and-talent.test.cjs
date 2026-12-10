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
test('public organization preserves its Explore exit on definitive unavailable results', () => {
  const src = read('app/explore/organization/[slug].tsx');
  assert.match(src, /status === 404 \|\| status === 410 \? 'unavailable' : 'temporary'/);
  assert.match(src, /router\.replace\('\/explore'/);
  assert.match(src, /temporary \? <Button [^\n]*>Try again<\/Button>/);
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
  const signIn=collect(tree,'Button').find(x=>x.children==='Sign in to continue.');
  assert.ok(signIn,'anonymous users are offered only a login handoff');
  signIn.onPress();
  assert.equal(app.routes.length,1);
  assert.equal(app.routes[0].pathname,'/login');
  assert.equal(app.routes[0].params.returnTo,'/explore/talent-board?reference_code=REF-22');
  assert.equal(app.calls.some(call=>call.method && call.method!=='GET'),false);
  app.ui.unmount();
});

test('public talent page-two outage keeps the current query and QR scope for an explicit retry', async () => {
  const app=talentHarness('REF-22');
  app.queue.push({count:22, results:[datum(1)]});
  let tree=await app.render();
  const search=collect(tree,'TextInput').find(x=>x.accessibilityLabel==='Search talent');
  app.queue.push({count:22, results:[datum(1)]});
  search.onChangeText(' weekend ');
  tree=await app.render();
  app.queue.push(Error('Upstream fixture diagnostic'));
  app.press(tree,'Next results');
  tree=await app.render();
  assert.deepEqual(app.calls.map(x=>x.page),[1,1,2]);
  assert.equal(collect(tree,'Text').some(x=>String(x.children).includes('Upstream fixture')),false);
  assert.equal(collect(tree,'Text').some(x=>String(x.children).includes('No candidates match')),false);
  assert.ok(collect(tree,'Text').some(x=>String(x.children).includes('Your filters are unchanged')));
  app.queue.push({count:22,results:[datum(22,{role_title:'Pharmacist'})]});
  app.press(tree,'Try again');
  tree=await app.render();
  assert.deepEqual(app.calls.slice(1).map(x=>[x.page,x.search,x.reference_code]), [
    [1,'weekend','REF-22'],[2,'weekend','REF-22'],[2,'weekend','REF-22'],
  ]);
  assert.ok(collect(tree,'Text').some(x=>x.children==='Pharmacist'));
  assert.ok(collect(tree,'Button').some(x=>x.children==='Previous results'));
  assert.equal(collect(tree,'Button').some(x=>x.children==='Try again'),false);
  app.ui.unmount();
});

test('verified zero filtered public talent results clear filters without dropping the QR scope', async () => {
  const app=talentHarness('REF-22');
  app.queue.push({count:1, results:[datum(22)]});
  let tree=await app.render();
  app.queue.push({count:0, results:[]});
  collect(tree,'TextInput').find(x=>x.accessibilityLabel==='Search talent').onChangeText('no match');
  tree=await app.render();
  assert.ok(collect(tree,'Text').some(x=>x.children==='No candidates match these filters'));
  app.queue.push({count:0, results:[]});
  app.press(tree,'Clear search filters');
  tree=await app.render();
  assert.equal(app.calls.at(-1).reference_code,'REF-22');
  assert.equal(app.calls.at(-1).search,undefined);
  assert.equal(app.calls.at(-1).page,1);
  assert.ok(collect(tree,'Text').some(x=>x.children==='No public candidates to show'));
  assert.deepEqual(app.routes,[]);
});
