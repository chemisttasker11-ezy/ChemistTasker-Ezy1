import { useSyncExternalStore } from 'react';
import { configureApi } from '@chemisttasker/shared-core';
const accounts = [
  null,
  { id: 1, username: 'Fixture pharmacist', email: 'worker@fixture.invalid', role: 'PHARMACIST' },
  { id: 2, username: 'Fixture owner', email: 'owner@fixture.invalid', role: 'OWNER' },
];
let account = Number(new URLSearchParams(location.search).get('persona') || 0);
let generation = 1;
const listeners = new Set();
const subscribe = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
window.switchContactFixtureAccount = index => {
  account = index;
  generation++;
  listeners.forEach(listener => listener());
};
export const useAuth = () => ({ user: useSyncExternalStore(subscribe, () => accounts[account]) });
export const getSessionGeneration = () => generation;
export const watchSessionGeneration = subscribe;
window.contactRequests = [];
configureApi({
  baseURL: 'https://fixture.invalid/api/v1',
  getToken: async () => null,
  getSessionGeneration,
  fetchImpl: async (input, options = {}) => {
    window.contactRequests.push({ method: options.method ?? 'GET', path: new URL(input).pathname });
    throw Error('This no-submit fixture never permits a transport call.');
  },
});
