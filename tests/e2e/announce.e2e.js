// "Avisar no Discord": ao abrir a sala, o bot posta a live sozinho.
//
// O bot real precisa do Discord, então o teste corta em dois pontos:
// 1. Navegador + servidor de verdade: a caixa só aparece para quem vinculou o
//    Discord (o /api/me é simulado só nesse campo) e o pedido de abrir sala
//    leva `announce` conforme a caixa.
// 2. Sinalização de verdade no mesmo processo (login e Postgres reais): a sala
//    aberta com `announce: true` chama o anúncio com o código e a conta certos.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { launchBrowser, signUp, skipReason, startServer, uniqueUser } from './helpers.js';

// Fonte sintética no lugar do seletor de tela (headless não tem seletor).
const FAKE_DISPLAY = () => {
  navigator.mediaDevices.getDisplayMedia = async () => {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 360;
    const g = c.getContext('2d');
    setInterval(() => { g.fillStyle = `hsl(${Date.now() % 360} 60% 50%)`; g.fillRect(0, 0, 640, 360); }, 50);
    return c.captureStream(15);
  };
};

async function openRoom(page) {
  const sent = [];
  page.on('websocket', (ws) => ws.on('framesent', (f) => {
    try { const m = JSON.parse(f.payload); if (m.type === 'host-create-room') sent.push(m); } catch { /* binário */ }
  }));
  await page.click('#host-start');
  await page.waitForFunction(() => document.querySelector('#room-tag')?.textContent.startsWith('Sala '), null, { timeout: 15000 });
  assert.equal(sent.length, 1, 'um pedido de abrir sala');
  return sent[0];
}

test('a caixa "Avisar no Discord" aparece só com Discord vinculado e manda announce', { skip: skipReason, timeout: 90000 }, async () => {
  const srv = await startServer();
  const browser = await launchBrowser();
  try {
    // Controle: conta sem Discord. A caixa fica escondida e announce vai false.
    {
      const ctx = await browser.newContext();
      await ctx.addInitScript(FAKE_DISPLAY);
      const page = await ctx.newPage();
      await page.goto(srv.base);
      assert.equal(await signUp(page, uniqueUser('ann')), 200);
      await page.reload();
      await page.waitForSelector('#host-start');
      assert.equal(await page.isVisible('#host-discord-opt'), false, 'sem Discord: caixa escondida');
      const msg = await openRoom(page);
      assert.equal(msg.announce, false);
      await ctx.close();
    }

    // Discord vinculado e bot pronto (só esse campo do /api/me é simulado).
    for (const checked of [true, false]) {
      const ctx = await browser.newContext();
      await ctx.addInitScript(FAKE_DISPLAY);
      await ctx.route('**/api/me', async (route) => {
        try {
          const res = await route.fetch();
          const body = await res.json();
          if (body.user) body.discord = { enabled: true, linked: true, announce: true };
          await route.fulfill({ response: res, json: body });
        } catch { /* pedido descartado pelo reload da página */ }
      });
      const page = await ctx.newPage();
      await page.goto(srv.base);
      assert.equal(await signUp(page, uniqueUser('ann')), 200);
      await page.reload();
      await page.waitForSelector('#host-discord-opt', { state: 'visible' });
      assert.equal(await page.isChecked('#host-discord'), true, 'vem marcada');
      if (!checked) await page.click('#host-discord-opt .check-text');
      const msg = await openRoom(page);
      assert.equal(msg.announce, checked);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await srv.stop();
  }
});

// O bug do "não vai automático": o serviço acorda com a visita e o bot ainda
// está logando quando a página carrega (announce: false, bot: true). Antes a
// caixa sumia e a sala abria com announce: false.
test('bot ainda ligando na carga da página: a caixa aparece e a sala pede o aviso', { skip: skipReason, timeout: 60000 }, async () => {
  const srv = await startServer();
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext();
    await ctx.addInitScript(FAKE_DISPLAY);
    await ctx.route('**/api/me', async (route) => {
      try {
        const res = await route.fetch();
        const body = await res.json();
        if (body.user) body.discord = { enabled: true, linked: true, announce: false, bot: true };
        await route.fulfill({ response: res, json: body });
      } catch { /* pedido descartado pelo reload da página */ }
    });
    const page = await ctx.newPage();
    await page.goto(srv.base);
    assert.equal(await signUp(page, uniqueUser('ann')), 200);
    await page.reload();
    await page.waitForSelector('#host-discord-opt', { state: 'visible', timeout: 5000 });
    const msg = await openRoom(page);
    assert.equal(msg.announce, true);
    await page.waitForSelector('#send-discord', { state: 'visible', timeout: 5000 });
    await ctx.close();
  } finally {
    await browser.close();
    await srv.stop();
  }
});

test('sala aberta com announce chama o anúncio com o código e a conta certos', { skip: skipReason, timeout: 60000 }, async () => {
  // A config lê o endereço público no import: a porta vem antes.
  const port = await new Promise((res) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const base = `http://localhost:${port}`;
  Object.assign(process.env, {
    PUBLIC_URL: base,
    BETTER_AUTH_SECRET: 'e2e-secret-0123456789abcdef0123456789abcdef',
  });
  const { runMigrations, pool } = await import('../../server/src/db/index.js');
  const { createApp } = await import('../../server/src/app.js');
  const { attachSignaling } = await import('../../server/src/signaling.js');
  const { default: WebSocket } = await import('../../server/node_modules/ws/index.js');
  await runMigrations();

  const calls = [];
  const server = http.createServer(createApp());
  const wss = attachSignaling(server, { onRoomCreated: async (args) => { calls.push(args); } });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));

  try {
    const u = uniqueUser('ann');
    const r = await fetch(`${base}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ email: `${u}@t.dev`, password: 'senha12345', name: 'Host E2E', username: u }),
    });
    assert.equal(r.status, 200);
    const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const userId = (await r.json()).user.id;

    async function create(announce) {
      const ws = new WebSocket(base.replace('http', 'ws'), { headers: { cookie, origin: base } });
      await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
      ws.send(JSON.stringify({ type: 'host-create-room', source: 'screen', ...(announce === undefined ? {} : { announce }) }));
      const room = await new Promise((res) => ws.on('message', (d) => {
        const m = JSON.parse(String(d));
        if (m.type === 'room-created') res(m);
      }));
      ws.send('{"type":"leave"}');
      ws.close();
      await new Promise((res) => setTimeout(res, 200));
      return room.roomCode;
    }

    const code = await create(true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].code, code);
    assert.equal(calls[0].user.id, userId);

    await create(false);
    await create(undefined); // página antiga, sem o campo
    assert.equal(calls.length, 1, 'sem announce: true, não anuncia');
  } finally {
    wss.close();
    await new Promise((r) => server.close(r));
    await pool.end();
  }
});
