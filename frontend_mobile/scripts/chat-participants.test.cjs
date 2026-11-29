const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(relativePath, imports = {}) {
  const source = fs.readFileSync(path.resolve(__dirname, relativePath), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: (id) => imports[id] || {} });
  return exports;
}

test('mobile uses live eligible DM discovery, not history or email, and starts by user ID', async () => {
  const calls = [];
  const { searchParticipants, startDirectChat } = load('../roles/shared/chat/hooks.ts', {
    '@chemisttasker/shared-core': {
      searchDirectMessageContacts: async q => {
        calls.push(['search', q]);
        return q === 'Nora' ? [{ id: 91, first_name: 'Nora', last_name: 'Ali' }] : [];
      },
      startDirectMessageByMembership: async id => { calls.push(['membership', id]); return { id: 12 }; },
      startDirectMessageByUser: async id => { calls.push(['user', id]); return { id: 13 }; },
    },
  });
  const matches = await searchParticipants('Nora');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, 91);
  assert.equal(matches[0].membership_id, undefined);
  assert.equal((await searchParticipants('unrelated')).length, 0);
  assert.equal((await startDirectChat({ userId: matches[0].id })).id, 13);
  assert.deepEqual(calls, [['search', 'Nora'], ['search', 'unrelated'], ['user', 91]]);
  // Existing room history and other callers still support membership IDs.
  assert.equal((await startDirectChat({ membershipId: 7 })).id, 12);
  assert.deepEqual(calls.at(-1), ['membership', 7]);
});

test('Expo discovery preserves worker DM access, admin group gating and session fences', () => {
  const page = fs.readFileSync(path.resolve(__dirname, '../roles/shared/chat/ChatPage.tsx'), 'utf8');
  const modal = fs.readFileSync(path.resolve(__dirname, '../roles/shared/chat/NewChatModal.tsx'), 'utf8');
  const sidebar = fs.readFileSync(path.resolve(__dirname, '../roles/shared/chat/ChatSidebar.tsx'), 'utf8');
  assert.match(page, /canStartDm=\{accountId != null\}/);
  assert.match(sidebar, /\{canStartDm \? \(/);
  assert.match(sidebar, /\{canCreate && \(/);
  assert.match(modal, /sessionGeneration === getSessionGeneration\(\)/);
  assert.match(modal, /if \(!current\(\)\) return;/);
  assert.match(modal, /startDirectChat\(\{ userId: user.id \}\)/);
  assert.doesNotMatch(modal, /Search by name or email/);
});

test('Expo chat pin gate uses the canonical OTHER_STAFF role', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../roles/shared/chat/ChatPage.tsx'), 'utf8');
  assert.match(source, /const canPin = useMemo\([\s\S]*?role === 'OTHER_STAFF'/);
  assert.doesNotMatch(source, /role === 'OTHERSTAFF'/);
});

test('Expo reaction picker accepts custom emoji and trusts the acknowledged state instead of toggling twice', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../roles/shared/messages/[id].tsx'), 'utf8');
  assert.match(src, /Choose any emoji/);
  assert.match(src, /await reactToMessageOutcome\(messageId, reaction\)/);
  assert.match(src, /applyOwnReactionOutcome\(message.reactions, requestedAccountId, reaction, active\)/);
  assert.match(src, /pendingReactions.current.has\(key\)/);
  assert.match(src, /reactionEvents.current.get\(messageId\)/);
  assert.doesNotMatch(src, /mine\?\.reaction === reaction \? remaining/);
});
