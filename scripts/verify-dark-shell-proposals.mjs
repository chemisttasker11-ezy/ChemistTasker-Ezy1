// This verifies a bounded proposal, not approval or replacement of any golden.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';

const [outputArg, candidateRootArg, beforeSource, afterSource] = process.argv.slice(2);
if (!outputArg || !candidateRootArg || ![beforeSource, afterSource].every(x => /^[a-f0-9]{40}$/.test(x || ''))) throw new Error('Expected output, dependency root and both immutable sources.');
const output = path.resolve(outputArg), candidateRoot = path.resolve(candidateRootArg);
const require = createRequire(path.join(candidateRoot, 'frontend_web/e2e/package.json'));
const { PNG } = require('pngjs');
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const views = ['invoices', 'invoice-review', 'pharmacy-overview', 'pharmacy-settings', 'chat', 'shift-filters'];
const names = [390,1440].flatMap(width => ['light','dark'].flatMap(mode => views.map(name => `${name}-${mode}-${width}.png`))).sort();
const inputs = {};
function successfulReport(file, expected) {
  const report = read(file);
  assert.equal(report.stats.expected, expected); assert.equal(report.stats.unexpected, 0);
  assert.equal(report.stats.skipped, 0); assert.equal(report.stats.flaky, 0); assert.equal(report.errors?.length || 0, 0);
  const tests = [];
  const visit = suite => { for (const spec of suite.specs || []) tests.push(...spec.tests); for (const child of suite.suites || []) visit(child); };
  for (const suite of report.suites || []) visit(suite);
  assert.equal(tests.length, expected);
  for (const test of tests) { assert.equal(test.results.length, 1); assert.equal(test.results[0].status, 'passed'); assert.equal(test.results[0].retry, 0); }
  return { expected, skipped:0, unexpected:0, flaky:0, attempts_per_case:1, report_sha256:digest(readFileSync(file)) };
}
for (const [phase, source] of [['before',beforeSource],['after',afterSource]]) {
  const directory = path.join(output, phase), identity = read(path.join(directory, 'source.json'));
  assert.equal(identity.source, source);
  assert.deepEqual(readdirSync(directory).filter(x => x.endsWith('.png')).sort(), names);
  inputs[phase] = { ...identity, execution: successfulReport(path.join(directory, 'playwright.json'), 24) };
}
const regression = successfulReport(path.join(output, 'contrast-regression.json'), 2);
const rgba = value => { const channels = value.match(/[\d.]+/g)?.map(Number); assert.ok(channels?.length >= 3); return [...channels.slice(0,3), channels[3] ?? 1]; };
const luminance = rgb => rgb.slice(0,3).map(c => { const v=c/255; return v<=.04045 ? v/12.92 : ((v+.055)/1.055)**2.4; }).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
const contrast = (a,b) => (Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
const minimum = (foreground,background) => { const [r,g,b,a]=rgba(background); return Math.min(...[0,255].map(v=>contrast(rgba(foreground),[r,g,b].map(c=>c*a+v*(1-a))))); };
const comparisons = [];
for (const name of names) {
  const beforeBytes = readFileSync(path.join(output,'before',name)), afterBytes = readFileSync(path.join(output,'after',name));
  const before = PNG.sync.read(beforeBytes), after = PNG.sync.read(afterBytes);
  const bm=read(path.join(output,'before',name+'.json')), am=read(path.join(output,'after',name+'.json'));
  assert.equal(bm.source,beforeSource); assert.equal(am.source,afterSource);
  assert.equal(bm.png_sha256,digest(beforeBytes)); assert.equal(am.png_sha256,digest(afterBytes));
  assert.equal(bm.mode,am.mode); assert.equal(bm.width,am.width); assert.equal(bm.state.theme,bm.mode); assert.equal(am.state.theme,am.mode);
  assert.equal(before.width,bm.width); assert.equal(after.width,bm.width); assert.equal(before.height,960); assert.equal(after.height,960);
  for (const key of ['header','titleBlock','logo','logoLink']) assert.deepEqual(am.state[key].box,bm.state[key].box,`${name}: ${key} geometry changed`);
  const corrected = bm.mode==='dark' && bm.width===1440, regions = [];
  if (corrected) {
    for (const key of ['titleBlock','logoLink']) { const r=bm.state[key].box; regions.push([Math.floor(r.x),Math.floor(r.y),Math.ceil(r.right),Math.ceil(r.bottom)]); }
    assert.ok(regions[0][0]>=276 && regions[0][2]-regions[0][0]<=400 && regions[0][1]>=0 && regions[0][3]<=90);
    assert.ok(regions[1][0]>=0 && regions[1][2]<=276 && regions[1][2]-regions[1][0]===124 && regions[1][1]>=0 && regions[1][3]<=90);
    assert.equal(am.state.titles.length,2);
    for (const title of am.state.titles) assert.ok(minimum(title.color,am.state.header.background)>=4.5,`${name}: insufficient title contrast`);
    const backing=rgba(am.state.logoLink.background); assert.equal(backing[3],1); assert.ok(luminance(backing)>=.9);
  }
  let changed=0,outside=0;
  for (let y=0;y<before.height;y++) for(let x=0;x<before.width;x++) {
    const i=(y*before.width+x)*4;
    if ([0,1,2,3].some(c=>before.data[i+c]!==after.data[i+c])) {
      changed++; if (!regions.some(([l,t,r,b])=>x>=l&&x<r&&y>=t&&y<b)) outside++;
    }
  }
  assert.equal(outside,0,`${name}: unexpected pixels outside the reviewed correction`);
  if(corrected) assert.ok(changed>0,`${name}: intended repair is absent`); else assert.equal(changed,0,`${name}: unaffected image changed`);
  comparisons.push({name,before_sha256:digest(beforeBytes),after_sha256:digest(afterBytes),changed_pixels:changed,outside_intended_regions:outside,intended_regions:regions,geometry_unchanged:true});
}
const result={purpose:'Unapproved bounded Windows visual proposal; no golden approval or mutation.',sources:inputs,contrast_regression:regression,
  compared_images:24,intended_dark_desktop_changes:6,unchanged_images:18,unexpected_changed_pixels:0,comparisons};
writeFileSync(path.join(output,'comparison.json'),JSON.stringify(result,null,2)+'\n');
console.log('DARK_SHELL_WINDOWS_PROPOSAL=PASS; six bounded changes and eighteen unchanged images; independent visual approval remains required.');
