import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveOwnerCheck, liveOwnerMessage } from '../src/live-owner.js';
import { createBlinkClient } from '../src/blink.js';

const ME = '111111111111111111';
const OTHER = '222222222222222222';

test('/live: só passa quando o Discord de quem manda é o do dono da sala', () => {
  assert.equal(liveOwnerCheck({ open: true, discordId: ME }, ME), 'ok');
  assert.equal(liveOwnerCheck({ open: true, discordId: OTHER }, ME), 'not_yours');
  assert.equal(liveOwnerCheck({ open: true, discordId: null }, ME), 'host_not_linked');
  assert.equal(liveOwnerCheck({ open: false, discordId: null }, ME), 'closed');
  assert.equal(liveOwnerCheck(null, ME), 'unknown', 'sem resposta do Blink não posta');
});

test('/live: cada recusa tem mensagem; ok não tem', () => {
  for (const r of ['closed', 'not_yours', 'host_not_linked', 'unknown']) {
    assert.ok(liveOwnerMessage(r, 'AB12CD'), r);
  }
  assert.equal(liveOwnerMessage('ok', 'AB12CD'), null);
});

test('ownerOf: manda o segredo, lê a resposta e devolve null quando falha', async () => {
  const seen = [];
  const mk = (impl, secret = 's3cr3t') => createBlinkClient('https://b.test', {
    secret,
    fetchImpl: async (url, opts) => { seen.push({ url, auth: opts.headers.Authorization }); return impl(); },
  });
  const ok = (body) => async () => ({ ok: true, json: async () => body });

  assert.deepEqual(await mk(ok({ open: true, discordId: ME })).ownerOf('AB12CD'), { open: true, discordId: ME });
  assert.deepEqual(seen[0], { url: 'https://b.test/api/discord/owner/AB12CD', auth: 'Bearer s3cr3t' });
  assert.deepEqual(await mk(ok({ open: false, discordId: null })).ownerOf('AB12CD'), { open: false, discordId: null });
  assert.equal(await mk(async () => ({ ok: false })).ownerOf('AB12CD'), null);
  assert.equal(await mk(async () => { throw new Error('down'); }).ownerOf('AB12CD'), null);
  assert.equal(await mk(ok({})).ownerOf('AB12CD'), null);
  // Sem segredo nem pergunta: o Blink recusaria.
  const before = seen.length;
  assert.equal(await mk(ok({ open: true, discordId: ME }), '').ownerOf('AB12CD'), null);
  assert.equal(seen.length, before);
});
