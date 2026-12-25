// Relay do Discord (Activity) ponta a ponta: host sintético publica, viewers
// assistem por /discord/?sala=CODE (o mesmo player da Activity, fora do Discord).

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  countVideoDecoders, endHostRoom, hostRelay, launchBrowser, signUp, skipReason, startServer, uniqueUser,
} from './helpers.js';

describe('relay da Activity', { skip: skipReason }, () => {
  let server;
  let browser;
  let hostLogin; // uma conta só: o cadastro tem limite de 5 por minuto por IP

  before(async () => {
    server = await startServer();
    browser = await launchBrowser();
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(server.base + '/');
    assert.equal(await signUp(page, uniqueUser('relay')), 200);
    hostLogin = await ctx.storageState();
    await ctx.close();
  });
  after(async () => {
    await browser?.close();
    await server?.stop();
  });

  async function newHost(opts) {
    const ctx = await browser.newContext({ storageState: hostLogin });
    const page = await ctx.newPage();
    const logs = [];
    page.on('console', (m) => { if (m.text().includes('[relay]')) logs.push(m.text()); });
    await page.goto(server.base + '/');
    const room = await hostRelay(page, opts);
    return { ctx, page, room, logs };
  }

  async function newViewer(code) {
    const ctx = await browser.newContext();
    await countVideoDecoders(ctx);
    const page = await ctx.newPage();
    await page.goto(`${server.base}/discord/?sala=${code}`);
    return { ctx, page };
  }

  const stats = (page) => page.evaluate(() => ({ ...window.__miniBlink, decoders: window.__videoDecodersCreated }));

  // Cor do pixel central do canvas: o host alterna vermelho e azul.
  const tone = (page) => page.evaluate(() => {
    const c = document.querySelector('#screen');
    if (!c.width) return null;
    const [r, , b] = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
    return r >= b ? 'red' : 'blue';
  });

  test('a config do áudio não recria o decoder de vídeo, e a imagem continua mudando', async () => {
    const host = await newHost({ audio: true });
    const viewer = await newViewer(host.room.roomCode);
    try {
      await viewer.page.waitForFunction(() => window.__miniBlink?.videoFrames > 20, null, { timeout: 20000 });
      // Tempo de sobra para a config do áudio chegar depois da do vídeo.
      await viewer.page.waitForTimeout(1500);
      const a = await stats(viewer.page);
      await viewer.page.waitForTimeout(2000);
      const b = await stats(viewer.page);

      const relayStats = await host.page.evaluate(() => window.__pub?.stats);
      assert.equal(b.decoders, 1, `decoders de vídeo criados: ${b.decoders} (esperado 1) — viewer: ${JSON.stringify(b)} | host: ${JSON.stringify(relayStats)} | avisos do host: ${host.logs.join(' ; ') || 'nenhum'}`);
      assert.ok(b.videoFrames > a.videoFrames + 10, `quadros parados: ${a.videoFrames} → ${b.videoFrames}`);
      if (!(b.audioChunks > a.audioChunks)) {
        const hostDiag = await host.page.evaluate(() => ({ ...window.__hostDiag, ...window.__pub?.stats }));
        assert.fail(`áudio não chegou — viewer: ${JSON.stringify(b)} | host: ${JSON.stringify(hostDiag)} | avisos do host: ${host.logs.join(' ; ') || 'nenhum'}`);
      }

      const seen = new Set();
      for (let i = 0; i < 20 && seen.size < 2; i++) {
        seen.add(await tone(viewer.page));
        await viewer.page.waitForTimeout(60);
      }
      assert.equal(seen.size, 2, 'a imagem não alternou de cor (cena congelada)');
    } finally {
      await endHostRoom(host.page);
      await viewer.ctx.close();
      await host.ctx.close();
    }
  });

  test('a conexão cai e volta: a imagem reaparece (canvas visível, painel escondido)', async () => {
    const host = await newHost({ audio: false });
    const ctx = await browser.newContext();
    // Guarda os WebSockets da página pra derrubar o do relay de propósito.
    await ctx.addInitScript(() => {
      const Native = window.WebSocket;
      window.__sockets = [];
      window.WebSocket = class extends Native {
        constructor(...a) { super(...a); window.__sockets.push(this); }
      };
    });
    const page = await ctx.newPage();
    await page.goto(`${server.base}/discord/?sala=${host.room.roomCode}`);
    const visible = () => page.evaluate(() => ({
      canvas: getComputedStyle(document.querySelector('#screen')).display !== 'none',
      panel: !document.querySelector('#panel').hidden,
    }));
    try {
      await page.waitForFunction(() => window.__miniBlink?.videoFrames > 10, null, { timeout: 20000 });
      assert.deepEqual(await visible(), { canvas: true, panel: false }, 'antes da queda');

      await page.evaluate(() => window.__sockets.filter((w) => w.url.includes('/relay/view')).forEach((w) => w.close()));
      await page.waitForFunction(() => window.__miniBlink?.state === 'reconnecting', null, { timeout: 5000 });
      const before = (await stats(page)).videoFrames;
      await page.waitForFunction((n) => window.__miniBlink?.videoFrames > n + 20, before, { timeout: 20000 });

      assert.deepEqual(await visible(), { canvas: true, panel: false }, 'depois da queda: quadros chegando, mas a imagem tem de aparecer');
      assert.equal((await stats(page)).state, 'playing');
    } finally {
      await endHostRoom(host.page);
      await ctx.close();
      await host.ctx.close();
    }
  });

  test('fonte 5.1 (6 canais): o áudio chega no Discord em estéreo', async () => {
    const host = await newHost({ audio: true, audioChannels: 6 });
    const viewer = await newViewer(host.room.roomCode);
    const pub = () => host.page.evaluate(() => window.__pub?.stats);
    try {
      await viewer.page.waitForFunction(() => window.__miniBlink?.videoFrames > 5, null, { timeout: 20000 });
      await host.page.waitForTimeout(2000);
      const s = await pub();
      assert.ok(s.audioFrames > 0, `a fonte não entregou áudio: ${JSON.stringify(s)}`);
      assert.equal(s.audioInputChannels, 6, 'a fonte de teste tem 6 canais');
      assert.ok(s.audioChunks > 20, `pacotes de áudio enviados: ${s.audioChunks} (fonte com ${s.audioInputChannels} canais)`);
      assert.equal(s.audioCfg?.numberOfChannels, 2);
      const v = await stats(viewer.page);
      assert.ok(v.audioPackets > 20, `pacotes de áudio no viewer: ${v.audioPackets}`);
    } finally {
      await endHostRoom(host.page);
      await viewer.ctx.close();
      await host.ctx.close();
    }
  });

  test('quem entra no meio recebe imagem rápido', async () => {
    const host = await newHost({ audio: false });
    const first = await newViewer(host.room.roomCode);
    try {
      await first.page.waitForFunction(() => window.__miniBlink?.videoFrames > 5, null, { timeout: 20000 });
      const late = await newViewer(host.room.roomCode);
      const t0 = Date.now();
      await late.page.waitForFunction(() => window.__miniBlink?.videoFrames > 0, null, { timeout: 10000 });
      assert.ok(Date.now() - t0 < 5000, `primeiro quadro demorou ${Date.now() - t0} ms`);
      await late.ctx.close();
    } finally {
      await endHostRoom(host.page);
      await first.ctx.close();
      await host.ctx.close();
    }
  });

  test('host sem codec de vídeo: o viewer não fica esperando para sempre', async () => {
    const host = await newHost({ audio: false, forceNoCodec: true });
    const viewer = await newViewer(host.room.roomCode);
    try {
      await viewer.page.waitForFunction(() => window.__miniBlink?.state === 'unsupported', null, { timeout: 10000 });
      assert.ok(await viewer.page.isVisible('#open-browser'), 'botão "Abrir no navegador" não apareceu');
    } finally {
      await endHostRoom(host.page);
      await viewer.ctx.close();
      await host.ctx.close();
    }
  });

  // Volume da Activity (0–200%) e o som que o Discord suspende (janelinha,
  // app minimizado): antes o botão "Ligar o som" já tinha sumido e a live
  // ficava muda até reabrir a Activity.
  test('Activity: volume até 200% e o som volta depois de o Discord suspender', async () => {
    const host = await newHost({ audio: true });
    const viewer = await newViewer(host.room.roomCode);
    const { page } = viewer;
    try {
      await page.waitForFunction(() => window.__miniBlink?.videoFrames > 5, null, { timeout: 20000 });
      await page.waitForSelector('#sound', { state: 'visible', timeout: 10000 });
      await page.click('#sound');
      await page.waitForFunction(() => window.__miniBlink.audioState === 'running' && window.__miniBlink.audioPlayed > 10, null, { timeout: 10000 });

      await page.mouse.move(200, 200);
      await page.locator('#volume').fill('150');
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => Math.round(window.__miniBlinkAudio().gain.gain.value * 100)), 150);
      assert.equal(await page.textContent('#vol-val'), '150%');
      assert.equal(await page.evaluate(() => localStorage.getItem('mb:volume')), '150');

      // O Discord suspende o áudio do iframe.
      await page.evaluate(() => window.__miniBlinkAudio().ctx.suspend());
      await page.waitForSelector('#sound', { state: 'visible', timeout: 3000 });
      assert.equal(await page.textContent('#sound-label'), 'Religar o som');
      // Um toque em qualquer lugar religa.
      await page.mouse.click(30, 30);
      await page.waitForFunction(() => window.__miniBlink.audioState === 'running', null, { timeout: 5000 });
      const played = await page.evaluate(() => window.__miniBlink.audioPlayed);
      await page.waitForFunction((n) => window.__miniBlink.audioPlayed > n + 10, played, { timeout: 5000 });
      assert.equal(await page.isVisible('#sound'), false);
    } finally {
      await viewer.ctx.close();
      await host.ctx.close();
    }
  });

  // Firefox não tem MediaStreamTrackProcessor; o Safari só em Worker. Antes,
  // quem transmitia por eles não mandava nada pro Discord ("precisa ser
  // Chrome ou Edge"). Simulado no Chromium apagando a API da página.
  test('host sem MediaStreamTrackProcessor (Firefox/Safari): vídeo e áudio chegam no Discord', async () => {
    const host = await newHost({ audio: true, noProcessor: true });
    const viewer = await newViewer(host.room.roomCode);
    try {
      assert.equal(await host.page.evaluate(() => typeof MediaStreamTrackProcessor), 'undefined');
      await viewer.page.waitForFunction(() => window.__miniBlink?.videoFrames > 20, null, { timeout: 20000 });
      const a = await tone(viewer.page);
      await viewer.page.waitForFunction((prev) => {
        const c = document.querySelector('#screen');
        const [r, , b] = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
        return (r >= b ? 'red' : 'blue') !== prev;
      }, a, { timeout: 5000 });
      await viewer.page.waitForFunction(() => window.__miniBlink?.audioPackets > 20, null, { timeout: 10000 });
      const s = await host.page.evaluate(() => window.__pub.stats);
      assert.ok(s.audioChunks > 20, `áudio codificado pelo AudioWorklet: ${s.audioChunks}`);
      assert.equal(s.audioEncoderErrors, 0);
    } finally {
      await viewer.ctx.close();
      await host.ctx.close();
    }
  });

  // A captura de tela só entrega quadro quando algo muda. Com a tela parada,
  // quem entrava pelo Discord pedia um keyframe que nunca vinha.
  test('tela parada: quem entra depois vê a imagem mesmo sem nada mudar', async () => {
    const host = await newHost({ audio: false, still: true });
    await host.page.waitForTimeout(1500); // a fonte já parou de mandar quadros
    const viewer = await newViewer(host.room.roomCode);
    try {
      await viewer.page.waitForFunction(() => window.__miniBlink?.videoFrames > 0, null, { timeout: 8000 });
      const late = await newViewer(host.room.roomCode);
      await late.page.waitForFunction(() => window.__miniBlink?.videoFrames > 0, null, { timeout: 8000 });
      await late.ctx.close();
    } finally {
      await endHostRoom(host.page);
      await viewer.ctx.close();
      await host.ctx.close();
    }
  });

  // Placa de vídeo que aceita H.264 no isConfigSupported() e falha na hora.
  test('encoder H.264 falha: o host troca de codec sozinho e a imagem chega', async () => {
    const host = await newHost({ audio: false, brokenH264: true });
    const viewer = await newViewer(host.room.roomCode);
    try {
      await viewer.page.waitForFunction(() => window.__miniBlink?.videoFrames > 10, null, { timeout: 12000 });
      assert.match((await stats(viewer.page)).codec, /^vp/);
    } finally {
      await endHostRoom(host.page);
      await viewer.ctx.close();
      await host.ctx.close();
    }
  });

  test('encoder H.264 mudo: o host percebe e troca de codec', async () => {
    const host = await newHost({ audio: false, brokenH264: 'mudo' });
    const viewer = await newViewer(host.room.roomCode);
    try {
      await viewer.page.waitForFunction(() => window.__miniBlink?.videoFrames > 10, null, { timeout: 20000 });
      assert.match((await stats(viewer.page)).codec, /^vp/);
    } finally {
      await endHostRoom(host.page);
      await viewer.ctx.close();
      await host.ctx.close();
    }
  });

  test('página travada por uns segundos não troca o codec à toa', async () => {
    const host = await newHost({ stallMs: 4000 });
    const viewer = await newViewer(host.room.roomCode);
    try {
      await viewer.page.waitForFunction(() => window.__miniBlink?.videoFrames > 20, null, { timeout: 25000 });
      const s = await stats(viewer.page);
      assert.deepEqual(host.logs.filter((l) => l.includes('trocando de codec')), [], 'trocou de codec sem o encoder ter falhado');
      assert.equal(s.decoders, 1);
    } finally {
      await endHostRoom(host.page);
      await viewer.ctx.close();
      await host.ctx.close();
    }
  });

  test('sala inexistente e fim da live mostram a mensagem certa', async () => {
    const ghost = await newViewer('000000');
    await ghost.page.waitForFunction(() => window.__miniBlink?.state === 'not-found', null, { timeout: 10000 });
    await ghost.ctx.close();

    const host = await newHost({ audio: false });
    const viewer = await newViewer(host.room.roomCode);
    try {
      await viewer.page.waitForFunction(() => window.__miniBlink?.videoFrames > 0, null, { timeout: 20000 });
      await endHostRoom(host.page);
      await viewer.page.waitForFunction(() => window.__miniBlink?.state === 'ended', null, { timeout: 10000 });
    } finally {
      await viewer.ctx.close();
      await host.ctx.close();
    }
  });
});
