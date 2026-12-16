import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAutoAnnounce } from '../../server/src/auto-announce.js';

function setup({ linked = '111', canAnnounce = true, readyAfter = 0, result = { ok: true, channel: 'lives' }, throws = null, hasBot = true, open = () => true } = {}) {
  const calls = [];
  const sent = [];
  let polls = 0;
  const bot = {
    // readyAfter: quantas checagens até o bot terminar o login no Discord.
    canAnnounce: () => canAnnounce && polls >= readyAfter,
    announce: async (args) => {
      calls.push(args);
      if (throws) throw throws;
      if (!canAnnounce || polls < readyAfter) return { ok: false, error: 'bot_offline' };
      return result;
    },
  };
  const autoAnnounce = createAutoAnnounce({
    discordIdOf: async () => linked,
    getBot: () => (hasBot ? bot : null),
    send: (ws, msg) => sent.push({ ws, msg }),
    isOpen: open,
    waitMs: 10_000, pollMs: 2_000,
    sleep: async () => { polls++; },
  });
  return { autoAnnounce, calls, sent, polls: () => polls };
}

const WS = { id: 'host' };

test('abriu a sala com Discord vinculado: o bot posta a sala certa e o host fica sabendo', async () => {
  const { autoAnnounce, calls, sent } = setup();
  await autoAnnounce({ user: { id: 'u1' }, code: 'AB12CD', ws: WS });
  assert.deepEqual(calls, [{ discordUserId: '111', code: 'AB12CD' }]);
  assert.deepEqual(sent, [{ ws: WS, msg: { type: 'discord-announced', ok: true, already: false, channel: 'lives' } }]);
});

test('sem Discord vinculado ou sem bot configurado: não posta nem avisa', async () => {
  for (const opts of [{ linked: null }, { hasBot: false }]) {
    const { autoAnnounce, calls, sent } = setup(opts);
    await autoAnnounce({ user: { id: 'u1' }, code: 'AB12CD', ws: WS });
    assert.equal(calls.length, 0);
    assert.equal(sent.length, 0);
  }
});

// O bug do "não tá indo automático": no Render grátis o serviço acorda com a
// visita e o bot ainda está logando quando a sala abre. A regra antiga
// (canAnnounce() falso → desiste calado) nunca postava nesse caso.
test('bot ainda ligando quando a sala abre: espera e posta quando ele fica pronto', async () => {
  const { autoAnnounce, calls, sent, polls } = setup({ readyAfter: 3 });
  await autoAnnounce({ user: { id: 'u1' }, code: 'AB12CD', ws: WS });
  assert.equal(polls(), 3, 'esperou 3 checagens');
  assert.deepEqual(calls, [{ discordUserId: '111', code: 'AB12CD' }]);
  assert.equal(sent[0].msg.ok, true);
});

test('bot não fica pronto na espera: o host recebe o motivo em vez de silêncio', async () => {
  const { autoAnnounce, sent, polls } = setup({ canAnnounce: false });
  await autoAnnounce({ user: { id: 'u1' }, code: 'AB12CD', ws: WS });
  assert.equal(polls(), 5, '10 s de espera em passos de 2 s');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].msg.ok, false);
  assert.equal(sent[0].msg.message, 'O bot do Discord está desligado agora.');
});

test('a live acaba enquanto espera o bot: não posta uma live que já fechou', async () => {
  const { autoAnnounce, calls, sent } = setup({ readyAfter: 3, open: () => false });
  const r = await autoAnnounce({ user: { id: 'u1' }, code: 'AB12CD', ws: WS });
  assert.equal(r.skipped, 'closed');
  assert.equal(calls.length, 0);
  assert.equal(sent.length, 0);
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
