import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAutoAnnounce } from '../../server/src/auto-announce.js';

function setup({ linked = '111', canAnnounce = true, result = { ok: true, channel: 'lives' }, throws = null } = {}) {
  const calls = [];
  const sent = [];
  const bot = {
    canAnnounce: () => canAnnounce,
    announce: async (args) => { calls.push(args); if (throws) throw throws; return result; },
  };
  const autoAnnounce = createAutoAnnounce({
    discordIdOf: async () => linked,
    getBot: () => bot,
    send: (ws, msg) => sent.push({ ws, msg }),
  });
  return { autoAnnounce, calls, sent };
}

const WS = { id: 'host' };

test('abriu a sala com Discord vinculado: o bot posta a sala certa e o host fica sabendo', async () => {
  const { autoAnnounce, calls, sent } = setup();
  await autoAnnounce({ user: { id: 'u1' }, code: 'AB12CD', ws: WS });
  assert.deepEqual(calls, [{ discordUserId: '111', code: 'AB12CD' }]);
  assert.deepEqual(sent, [{ ws: WS, msg: { type: 'discord-announced', ok: true, already: false, channel: 'lives' } }]);
});

test('sem Discord vinculado ou bot sem canal: não posta nem avisa', async () => {
  for (const opts of [{ linked: null }, { canAnnounce: false }]) {
    const { autoAnnounce, calls, sent } = setup(opts);
    await autoAnnounce({ user: { id: 'u1' }, code: 'AB12CD', ws: WS });
    assert.equal(calls.length, 0);
    assert.equal(sent.length, 0);
  }
});

test('o bot recusa (fora do servidor): o host recebe a mensagem em português', async () => {
  const { autoAnnounce, sent } = setup({ result: { ok: false, error: 'not_member' } });
  await autoAnnounce({ user: { id: 'u1' }, code: 'AB12CD', ws: WS });
  assert.equal(sent[0].msg.ok, false);
  assert.equal(sent[0].msg.message, 'Sua conta do Discord não está no servidor das lives.');
});

test('erro inesperado do bot não derruba a sala: vira aviso pro host', async () => {
  const { autoAnnounce, sent } = setup({ throws: new Error('gateway caiu') });
  const r = await autoAnnounce({ user: { id: 'u1' }, code: 'AB12CD', ws: WS });
  assert.equal(r.ok, false);
  assert.equal(sent[0].msg.message, 'Não deu pra avisar no Discord agora.');
});
