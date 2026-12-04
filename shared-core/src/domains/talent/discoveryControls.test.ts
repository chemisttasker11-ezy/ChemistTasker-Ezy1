import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { talentFeedParams } from '../../talent';
import type { TalentFilters } from './presentation';

const empty: TalentFilters = { search: '', roles: [], states: [], workTypes: [], skills: [], willingToTravel: false, placementSeeker: false };
const nodes = (tree: any, type: string): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(row => nodes(row, type)) : [...(tree.type === type ? [tree.props] : []), ...nodes(tree.props?.children, type)];
function ui() {
  const state: any[] = [], cleanup: any[] = [], effects: any[] = []; let cursor = 0;
  const react = {
    useState(initial: any) { const index = cursor++; if (!(index in state)) state[index] = initial;
      return [state[index], (next: any) => { state[index] = typeof next === 'function' ? next(state[index]) : next; }]; },
    useRef(initial: any) { return state[cursor++] ??= { current: initial }; },
    useEffect(fn: any, deps: any[]) { const index = cursor++; if (!state[index] || deps.some((value, i) => value !== state[index][i])) effects.push(() => { cleanup[index]?.(); cleanup[index] = fn(); }); state[index] = deps; },
  };
  return { react, render(component: any, props: any) { cursor = 0; const value = component(props); while (effects.length) effects.shift()(); return value; }, unmount() { cleanup.forEach(fn => fn?.()); } };
}
const compile = (file: string, dependencies: Record<string, any>, navigator?: any) => {
  const result: any = {};
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  new Function('exports', 'require', 'navigator', code)(result, (name: string) => {
    if (name === 'react/jsx-runtime') return { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) };
    if (name in dependencies) return dependencies[name];
    throw new Error('Unexpected import ' + name);
  }, navigator);
  return result.default;
};

it('shared Vite/Next distance controls preserve edits, reject duplicate location reads and ignore cleared/unmounted replies', () => {
  const hooks = ui(), replies: Array<(value: any) => void> = [], failures: Array<() => void> = [];
  const component = compile('../../../../frontend_web/landing_next/shared-ui/talent/FiltersSidebar.tsx', {
    react: hooks.react, '@mui/material': new Proxy({}, { get: (_, key) => key }),
    '@mui/icons-material': new Proxy({}, { get: (_, key) => key }),
    '@chemisttasker/shared-core/skills_registry.json': { skills: [] },
    '@chemisttasker/shared-core': { findSkill: () => null, skillLabel: (_: any, value: any) => value, softwareSubgroups: () => [] },
    '@chemisttasker/shared-ui/SkillGlyph': { SkillSymbol: 'SkillSymbol' },
    '../filterParts': { FilterChip: 'FilterChip', FilterChips: 'FilterChips', FilterSection: 'FilterSection', FiltersHeader: 'FiltersHeader', filterColors: {} },
  }, { geolocation: { getCurrentPosition: (success: any, failure: any) => { replies.push(success); failures.push(failure); } } });
  let filters = { ...empty }, changed = 0;
  const props = () => ({ filters, onChange: (next: TalentFilters) => { filters = next; changed++; }, roleOptions: [], stateOptions: [], workTypeOptions: [], roleSkillOptions: {}, softwareOptions: [], expandedRoleSkills: {}, onToggleRoleSkillExpand() {} });
  const render = () => hooks.render(component, props());
  let tree = render();
  const locate = nodes(tree, 'Button').find(row => row.children === 'Use my current location');
  locate.onClick(); locate.onClick(); expect(replies).toHaveLength(1);
  filters = { ...filters, search: 'Melbourne' }; render();
  replies[0]({ coords: { latitude: 0, longitude: 151 } }); tree = render();
  expect(filters).toMatchObject({ search: 'Melbourne', originLatitude: 0, originLongitude: 151, maxDistanceKm: '25' });
  nodes(tree, 'TextField').find(row => row.label === 'Minimum $/hour').onChange({ target: { value: '65' } }); tree = render();
  nodes(tree, 'TextField').find(row => row.label === 'Maximum $/hour').onChange({ target: { value: '85' } });
  expect(talentFeedParams(filters)).toMatchObject({ min_hourly_rate: '65', max_hourly_rate: '85', origin_latitude: 0, max_distance_km: '25' });
  nodes(render(), 'Button').find(row => row.children === 'Update current location').onClick();
  nodes(render(), 'FiltersHeader')[0].onClearAll(); const afterClear = changed;
  replies[1]({ coords: { latitude: 12, longitude: 13 } }); expect(changed).toBe(afterClear);
  tree = render(); nodes(tree, 'Button').find(row => row.children === 'Use my current location').onClick();
  failures[2](); tree = render(); expect(nodes(tree, 'Typography').some(row => row.role === 'alert')).toBe(true);
  nodes(tree, 'Button').find(row => row.children === 'Use my current location').onClick(); hooks.unmount();
  const afterUnmount = changed; replies[3]({ coords: { latitude: 12, longitude: 13 } }); expect(changed).toBe(afterUnmount);
});

it('native distance, pay and saved-card controls use the same server query contract', () => {
  const component = compile('../../../../frontend_mobile/roles/shared/talent-board/components/DiscoveryPreferences.tsx', {
    react: {}, 'react-native': { View: 'View' },
    'react-native-paper': { Button: 'Button', Checkbox: { Item: 'CheckboxItem' }, Text: 'Text', TextInput: 'TextInput' },
    '../../pharmacies/GooglePlacesInput': { __esModule: true, default: 'GooglePlacesInput' },
  });
  let filters = { ...empty };
  const render = () => component({ filters, onChange: (next: TalentFilters) => { filters = next; } });
  nodes(render(), 'GooglePlacesInput')[0].onPlaceSelected({ address: 'Sydney', latitude: -33.8688, longitude: 151.2093 });
  nodes(render(), 'TextInput').find(row => row.label === 'Within kilometres').onChangeText('40');
  nodes(render(), 'TextInput').find(row => row.label === 'Maximum $/hour').onChangeText('75');
  nodes(render(), 'CheckboxItem')[0].onPress();
  expect(talentFeedParams(filters)).toMatchObject({ max_distance_km: '40', origin_latitude: -33.8688, origin_longitude: 151.2093,
    max_hourly_rate: '75', saved_only: true });
  nodes(render(), 'GooglePlacesInput')[0].onChangeText('New search');
  expect(talentFeedParams(filters)).not.toHaveProperty('origin_latitude');
  expect(nodes(component({ filters, onChange() {}, allowSaved: false }), 'CheckboxItem')).toHaveLength(0);
});
