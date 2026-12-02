import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';
import { createEndLive, MAX_END_ATTEMPTS } from '../src/end-live.js';

function setup(results) {
  const store = createStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mb-end-')), 'lives.json'));
  store.add({ messageId: 'm1', userId: 'u', channelId: 'c', code: 'AB12CD' });
  let edits = 0;
  const endLive = createEndLive({
    store,
    log: () => {},
    async editEnded() {
      const r = results[Math.min(edits++, results.length - 1)];
      if (r instanceof Error) throw r;
    },
  });
  const live = () => store.all().find((l) => l.messageId === 'm1');
  return { store, endLive, live, edits: () => edits };
}

const apiError = (code, message = 'erro do Discord') => Object.assign(new Error(message), { code });

test('erro passageiro ao editar: o anúncio continua guardado e a próxima tentativa encerra', async () => {
  const { endLive, live } = setup([new Error('fetch failed'), 'ok']);
  assert.equal(await endLive(live()), false);
  assert.equal(live().ending, true, 'marcado pra tentar de novo');
  assert.equal(live().endAttempts, 1);
  assert.equal(await endLive(live()), true);
  assert.equal(live(), undefined, 'só esquece depois que o Discord confirmou');
});

test('mensagem ou canal apagado: esquece na hora', async () => {
  for (const code of [10008, 10003]) {
    const { endLive, live } = setup([apiError(code)]);
    assert.equal(await endLive(live()), true);
    assert.equal(live(), undefined);
  }
});

test('sem permissão para sempre: desiste depois do limite de tentativas', async () => {
  const { endLive, live, edits } = setup([apiError(50013, 'Missing Permissions')]);
  let r;
  for (let i = 0; i < MAX_END_ATTEMPTS; i++) r = await endLive(live());
  assert.equal(r, true);
  assert.equal(live(), undefined);
  assert.equal(edits(), MAX_END_ATTEMPTS);
});

test('edição certa de primeira: esquece', async () => {
  const { endLive, live } = setup(['ok']);
  assert.equal(await endLive(live()), true);
  assert.equal(live(), undefined);
});
