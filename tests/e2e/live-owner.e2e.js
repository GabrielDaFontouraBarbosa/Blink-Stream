// /live só anuncia a própria sala. O bot pergunta ao Blink quem abriu a sala
// (/api/discord/owner/:code) e compara com quem mandou o comando.
//
// Servidor, sinalização e Postgres de verdade no mesmo processo; o Discord
// vinculado é uma linha em `account`, como o Better Auth grava ao conectar.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { skipReason, uniqueUser } from './helpers.js';
import { createBlinkClient } from '../../mini-blink/src/blink.js';
import { liveOwnerCheck } from '../../mini-blink/src/live-owner.js';

const SECRET = 'e2e-mini-blink-secret';

test('o dono da sala anuncia; outra pessoa, não', { skip: skipReason, timeout: 60000 }, async () => {
  const port = await new Promise((res) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const base = `http://localhost:${port}`;
  Object.assign(process.env, {
    PUBLIC_URL: base,
    BETTER_AUTH_SECRET: 'e2e-secret-0123456789abcdef0123456789abcdef',
    MINI_BLINK_SECRET: SECRET,
  });
  const { runMigrations, pool, db, schema } = await import('../../server/src/db/index.js');
  const { createApp } = await import('../../server/src/app.js');
  const { attachSignaling } = await import('../../server/src/signaling.js');
  const { default: WebSocket } = await import('../../server/node_modules/ws/index.js');
  await runMigrations();

  const server = http.createServer(createApp());
  const wss = attachSignaling(server);
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const sockets = [];

  async function account(discordId) {
    const u = uniqueUser('own');
    const r = await fetch(`${base}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ email: `${u}@t.dev`, password: 'senha12345', name: 'Host E2E', username: u }),
    });
    assert.equal(r.status, 200);
    const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const userId = (await r.json()).user.id;
    if (discordId) {
      await db.insert(schema.account).values({ id: crypto.randomUUID(), accountId: discordId, providerId: 'discord', userId });
    }
    return { cookie };
  }

  async function openRoom({ cookie }) {
    const ws = new WebSocket(base.replace('http', 'ws'), { headers: { cookie, origin: base } });
    sockets.push(ws);
    await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
    ws.send(JSON.stringify({ type: 'host-create-room', source: 'screen' }));
    const m = await new Promise((res) => ws.on('message', (d) => {
      const msg = JSON.parse(String(d));
      if (msg.type === 'room-created') res(msg);
    }));
    return m.roomCode;
  }

  try {
    const ana = '300000000000000001';
    const beto = '300000000000000002';
    const salaAna = await openRoom(await account(ana));
    const salaSemDiscord = await openRoom(await account(null));

    // Sem o segredo, o Blink não diz de quem é a sala.
    const anon = await fetch(`${base}/api/discord/owner/${salaAna}`);
    assert.equal(anon.status, 401);
    const wrong = await fetch(`${base}/api/discord/owner/${salaAna}`, { headers: { Authorization: 'Bearer errado' } });
    assert.equal(wrong.status, 401);

    const blink = createBlinkClient(base, { secret: SECRET });
    const owner = await blink.ownerOf(salaAna);
    assert.deepEqual(owner, { open: true, discordId: ana });
    assert.equal(liveOwnerCheck(owner, ana), 'ok', 'Ana anuncia a sala dela');
    assert.equal(liveOwnerCheck(owner, beto), 'not_yours', 'Beto não anuncia a sala da Ana');

    assert.equal(liveOwnerCheck(await blink.ownerOf(salaSemDiscord), beto), 'host_not_linked');
    const livre = salaAna === 'ABCDEF' ? 'FEDCBA' : 'ABCDEF';
    assert.equal(liveOwnerCheck(await blink.ownerOf(livre), ana), 'closed');
  } finally {
    for (const ws of sockets) { try { ws.send('{"type":"leave"}'); ws.close(); } catch { /* fechado */ } }
    await new Promise((r) => setTimeout(r, 200));
    wss.close();
    await new Promise((r) => server.close(r));
    await pool.end();
  }
});
