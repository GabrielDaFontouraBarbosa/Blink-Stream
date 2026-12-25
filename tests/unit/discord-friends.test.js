// Amigos do mesmo servidor do Discord (server/src/discord-friends.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDiscordFriends } from '../../server/src/discord-friends.js';

const ACCOUNTS = [
  { userId: 'gabriel', discordId: 'd1' },
  { userId: 'amigo', discordId: 'd2' },
  { userId: 'de-fora', discordId: 'd3' },
];

function setup({ inGuild = { d1: true, d2: true, d3: false }, ready = () => true, already = [], ...opts } = {}) {
  const calls = { befriend: [], member: [], notified: [] };
  const sync = createDiscordFriends({
    linkedAccounts: async () => ACCOUNTS,
    getBot: () => ({ isReady: ready, isMember: async (id) => { calls.member.push(id); return inGuild[id]; } }),
    befriend: async (a, b) => { calls.befriend.push([a, b]); return !already.includes(b); },
    onFriends: (id, ids) => calls.notified.push([id, ids]),
    sleep: async () => {},
    ...opts,
  });
  return { sync, calls };
}

test('mesmo servidor vira amigo; quem está fora, não', async () => {
  const { sync, calls } = setup();
  assert.deepEqual(await sync('gabriel'), ['amigo']);
  assert.deepEqual(calls.befriend, [['gabriel', 'amigo']]);
  assert.deepEqual(calls.notified, [['gabriel', ['amigo']]]);
});

test('quem não está no servidor (ou não vinculou) não ganha amigo nenhum', async () => {
  const { sync, calls } = setup();
  assert.deepEqual(await sync('de-fora'), []);
  assert.deepEqual(await sync('sem-discord'), []);
  assert.deepEqual(calls.befriend, []);
});

test('Discord sem resposta não conclui nada e tenta de novo na próxima', async () => {
  const inGuild = { d1: null, d2: true, d3: false };
  const { sync, calls } = setup({ inGuild });
  assert.deepEqual(await sync('gabriel'), []);
  inGuild.d1 = true;
  assert.deepEqual(await sync('gabriel'), ['amigo']);
  assert.equal(calls.befriend.length, 1);
});

test('já amigos: não avisa de novo; e não repete a busca dentro de 5 min', async () => {
  let t = 0;
  const { sync, calls } = setup({ already: ['amigo'], now: () => t });
  assert.deepEqual(await sync('gabriel'), []);
  assert.deepEqual(calls.notified, []);
  t = 4 * 60_000;
  await sync('gabriel');
  assert.equal(calls.befriend.length, 1);
  t = 6 * 60_000;
  await sync('gabriel');
  assert.equal(calls.befriend.length, 2);
});

test('bot ainda ligando: espera ele ficar pronto', async () => {
  let polls = 0;
  const { sync } = setup({ ready: () => ++polls > 4 });
  assert.deepEqual(await sync('gabriel'), ['amigo']);
});
