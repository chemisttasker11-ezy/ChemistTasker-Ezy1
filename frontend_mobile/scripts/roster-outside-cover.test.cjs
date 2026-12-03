const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, requireMock = () => { throw new Error('Unexpected import'); }) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../features/parity', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: requireMock });
  return exports;
}
const model = load('rosterOutsideCoverCommand.ts');
const review = {
  assignment_id: 3, shift_id: 4, slot_id: 5, worker_id: 6, worker_name: 'Worker',
  role: 'PHARMACIST', kind: 'INTERNAL_ROSTER', can_request_cover: true, needs_unpublish: false,
  start_at: '2030-01-01T09:00:00+10:00', end_at: '2030-01-01T17:00:00+10:00', timezone: 'Australia/Brisbane',
  cover_audiences: ['FULL_PART_TIME', 'LOCUM_CASUAL', 'REGION', 'PLATFORM'], cover_regions: ['north'],
};
const result = { id: 1, assignment_id: 3, shift_id: 4, slot_id: 5, audience: 'PLATFORM', status: 'OPEN', requires_republish: true };
const plain = obj => JSON.parse(JSON.stringify(obj));
test('exact reviewed identity and timestamps are sent without a new shift', () => {
  assert.deepEqual(plain(model.buildOutsideCoverCommand(review, 2, 'PLATFORM', '70.00', '')), {
    assignment_id: 3, expected_start_at: review.start_at, expected_end_at: review.end_at,
    expected_worker_id: 6, expected_pharmacy_id: 2, expected_role: 'PHARMACIST', visibility: 'PLATFORM', fixed_rate: '70.00',
  });
});
test('internal audience, booked work, published, filled and existing outside cover are refused', () => {
  for (const change of [{kind:'BOOKING'}, {needs_unpublish:true}, {can_request_cover:false},
    {cover_vacancy:{status:'FILLED',audience:'FULL_PART_TIME'}}, {cover_vacancy:{status:'OPEN',audience:'PLATFORM'}}]) {
    assert.throws(() => model.buildOutsideCoverCommand({...review, ...change}, 2, 'PLATFORM', '70', ''));
  }
  assert.throws(() => model.buildOutsideCoverCommand(review, 2, 'FULL_PART_TIME', '70', ''));
  assert.throws(() => model.buildOutsideCoverCommand(review, 2, 'OWNER_CHAIN', '70', ''));
});
test('region must be in the server review; no region is sent for other audiences', () => {
  assert.throws(() => model.buildOutsideCoverCommand(review, 2, 'REGION', '70', 'foreign'));
  assert.equal(model.buildOutsideCoverCommand(review, 2, 'REGION', '70', 'north').escalation_region, 'north');
  assert.equal(model.buildOutsideCoverCommand(review, 2, 'PLATFORM', '70', 'north').escalation_region, undefined);
  assert.equal(model.outsideCoverOptions({...review, cover_regions: []}).some(x => x.value === 'REGION'), false);
});
test('finite positive pharmacist rate and exact assignment are required; other roles omit rate', () => {
  for (const rate of ['', '0', '-1', 'NaN', 'Infinity', '1e5', '70.001']) assert.throws(() => model.buildOutsideCoverCommand(review, 2, 'PLATFORM', rate, ''));
  assert.throws(() => model.buildOutsideCoverCommand({...review, worker_id:0}, 2, 'PLATFORM', '70', ''));
  assert.throws(() => model.buildOutsideCoverCommand({...review, start_at:'invalid'}, 2, 'PLATFORM', '70', ''));
  assert.equal(model.buildOutsideCoverCommand({...review, role:'ASSISTANT'}, 2, 'PLATFORM', '', '').fixed_rate, undefined);
});
test('only matching durable open vacancy is acknowledged', () => {
  const command = model.buildOutsideCoverCommand(review, 2, 'PLATFORM', '70', '');
  assert.equal(model.verifyOutsideCoverResult(result, review, command), result);
  for (const change of [{assignment_id:10}, {shift_id:10}, {slot_id:10}, {audience:'ORG_CHAIN'}, {status:'FILLED'}])
    assert.throws(() => model.verifyOutsideCoverResult({...result,...change}, review, command));
});

function harness() {
  let index = 0, cleanup, mounted = false, generation = 1, origin = 'https://one.invalid', prepared = 0, calls = [], releaseCount = 0;
  const values = [];
  let resolve, reject;
  const mock = {
    useState(initial) { const i = index++; if (!(i in values)) values[i] = initial; return [values[i], v => { values[i] = v; }]; },
    useRef(initial) { const i = index++; return values[i] ||= {current:initial}; },
    useLayoutEffect(fn) { if (!mounted) { mounted = true; cleanup = fn(); } },
  };
  const { RosterOutsideCover } = load('RosterOutsideCover.tsx', id => {
    if (id === 'react') return mock;
    if (id === 'react/jsx-runtime') return { jsx:(type,props)=>({type,props}), jsxs:(type,props)=>({type,props}), Fragment:'Fragment' };
    if (id === 'react-native') return { View:'View' };
    if (id === 'react-native-paper') return { Button:'Button', Text:'Text' };
    if (id === './ParityUI') return { ActionButtons:'ActionButtons', ChoiceChips:'ChoiceChips', Field:'Field', InfoNote:'InfoNote' };
    if (id === './utils') return {errorMessage:e=>e.message};
    if (id === './rosterOutsideCoverCommand') return model;
    if (id === '@chemisttasker/shared-core') return {
      getApiConfig:()=>({baseURL:origin,getSessionGeneration:()=>generation}),
      rosterV2:{openCover: command => { calls.push(plain(command)); return new Promise((a,b)=>{resolve=a;reject=b;}); }},
    };
    throw new Error('Unexpected import '+id);
  });
  function nodes(n,type) { if (!n || typeof n !== 'object') return []; if (Array.isArray(n)) return n.flatMap(x=>nodes(x,type)); return [...(n.type===type?[n.props]:[]),...nodes(n.props?.children,type)]; }
  const props = {review,pharmacyId:2,disabled:false,acquire:()=>()=>{releaseCount++;},onCancel(){},async onPrepared(){prepared++;}};
  const render = () => { index=0;return RosterOutsideCover(props); };
  const select = () => {nodes(render(),'ChoiceChips')[0].onChange('PLATFORM');nodes(render(),'Field')[0].onChangeText('70');};
  const button = () => nodes(render(),'Button').find(x=>x.children==='Prepare outside cover');
  return {render,nodes,select,button,calls,get prepared(){return prepared;},get releaseCount(){return releaseCount;},
    succeed:()=>resolve(result),fail:()=>reject(new Error('Offline')),switchSession:()=>generation++,switchOrigin:()=>{origin='https://two.invalid';},unmount:()=>cleanup()};
}
const settle = () => new Promise(setImmediate);
test('production form rejects duplicate taps, preserves failed input, retries and acknowledges success', async () => {
  const h=harness();h.select();const b=h.button();assert.equal(b.disabled,false);
  b.onPress();b.onPress();assert.equal(h.calls.length,1);h.fail();await settle();
  assert.equal(h.nodes(h.render(),'Field')[0].value,'70');assert.equal(h.prepared,0);
  assert.equal(h.nodes(h.render(),'Text').some(x=>x.children==='Offline'),true);
  h.button().onPress();h.succeed();await settle();assert.equal(h.prepared,1);assert.equal(h.calls.length,2);
});
test('old session, origin and unmounted form cannot acknowledge a delayed result', async () => {
  for(const change of ['switchSession','switchOrigin','unmount']){
    const h=harness();h.select();const b=h.button();b.onPress();h[change]();h.succeed();await settle();
    assert.equal(h.prepared,0);b.onPress();assert.equal(h.calls.length,1);
  }
});
