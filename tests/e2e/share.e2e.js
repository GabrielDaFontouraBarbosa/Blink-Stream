// O que a pessoa faz pra compartilhar, no app de verdade: abrir a sala, copiar
// o link, escolher o som, chamar um amigo. Captura de tela e câmera são
// simuladas (canvas + oscilador); o resto é o caminho real.

import { after, afterEach, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, signUp, skipReason, startServer, uniqueUser } from './helpers.js';

describe('compartilhar', { skip: skipReason }, () => {
  let server;
  let browser;
  let login; // uma conta só pros testes de som: o cadastro tem limite por minuto

  before(async () => {
    server = await startServer();
    browser = await launchBrowser();
    const { ctx } = await person('som');
    login = await ctx.storageState();
    await ctx.close();
  });
  // Teste que falha no meio não deixa a sala dele aberta pro próximo.
  afterEach(async () => { for (const c of browser.contexts()) await c.close(); });
  after(async () => {
    await browser?.close();
    await server?.stop();
  });

  // `surface`: o que a pessoa escolheu na janela de compartilhar.
  async function fakeCapture(ctx, surface = 'browser') {
    await ctx.addInitScript((displaySurface) => {
      const fake = (audio) => {
        const c = document.createElement('canvas');
        c.width = 640; c.height = 360;
        const g = c.getContext('2d');
        let f = 0;
        setInterval(() => { g.fillStyle = `hsl(${f++ * 7} 60% 40%)`; g.fillRect(0, 0, 640, 360); }, 60);
        const [video] = c.captureStream(15).getVideoTracks();
        const real = video.getSettings.bind(video);
        video.getSettings = () => ({ ...real(), displaySurface });
        const tracks = [video];
        if (audio) {
          const ac = new AudioContext();
          const o = ac.createOscillator();
          const d = ac.createMediaStreamDestination();
          o.connect(d);
          o.start();
          tracks.push(...d.stream.getAudioTracks());
        }
        return new MediaStream(tracks);
      };
      navigator.mediaDevices.getDisplayMedia = async (o) => fake(o.audio);
      navigator.mediaDevices.getUserMedia = async (o) => fake(o.audio);
      window.__shared = 0;
      navigator.share = async () => { window.__shared++; await new Promise((r) => setTimeout(r, 3000)); };
    }, surface);
  }

  async function person(prefix) {
    const ctx = await browser.newContext();
    await fakeCapture(ctx);
    const page = await ctx.newPage();
    await page.goto(server.base + '/');
    const username = uniqueUser(prefix);
    assert.equal(await signUp(page, username), 200);
    await page.goto(server.base + '/');
    await page.waitForSelector('#host-setup:not([hidden])');
    return { ctx, page, username };
  }

  async function host({ surface, before = async () => {} } = {}) {
    const ctx = await browser.newContext({ storageState: login, permissions: ['clipboard-read', 'clipboard-write'] });
    await fakeCapture(ctx, surface);
    const page = await ctx.newPage();
    await page.goto(server.base + '/');
    await page.waitForSelector('#host-setup:not([hidden])');
    await before(page);
    await page.click('#host-start');
    await page.waitForFunction(() => /^Sala [0-9A-F]{6}$/.test(document.querySelector('#room-tag').textContent), null, { timeout: 15000 });
    return { ctx, page, code: (await page.textContent('#room-tag')).slice(5) };
  }

  const sounds = (page) => page.evaluate(() => document.querySelector('#local-video').srcObject.getAudioTracks().length);

  test('som: aba manda, janela não vaza a call, câmera não manda o microfone', async () => {
    const cases = [
      { name: 'aba', surface: 'browser', want: 1 }, // controle: com som de verdade, a contagem acusa
      { name: 'janela', surface: 'window', want: 0 },
      { name: 'tela inteira', surface: 'monitor', want: 0 },
      { name: 'câmera', before: (p) => p.click('[data-mode="camera"]'), want: 0 },
    ];
    for (const c of cases) {
      const h = await host(c);
      assert.equal(await sounds(h.page), c.want, c.name);
      await h.ctx.close();
    }
  });

  test('som do PC e microfone só quando a pessoa escolhe', async () => {
    const pc = await host({ surface: 'monitor', before: (p) => p.click('[data-sound="system"]') });
    assert.equal(await sounds(pc.page), 1, 'PC inteiro');
    // Trocar pra câmera ao vivo leva o som da tela embora, e não liga o mic.
    await pc.page.click('#host-switch');
    await pc.page.waitForFunction(() => document.querySelector('#local-video').srcObject.getAudioTracks().length === 0);
    await pc.ctx.close();

    const mic = await host({ before: async (p) => { await p.click('[data-mode="camera"]'); await p.click('#host-cam-mic-opt'); } });
    assert.equal(await sounds(mic.page), 1, 'microfone ligado de propósito');
    await mic.ctx.close();
  });

  test('live saiu muda: o selo no vídeo oferece o som do PC e resolve', async () => {
    const h = await host({ surface: 'window' });
    await h.page.click('#host-noaudio');
    await h.page.waitForFunction(() => document.querySelector('#local-video').srcObject.getAudioTracks().length === 1);
    assert.equal(await h.page.isVisible('#host-noaudio'), false);
    await h.ctx.close();
  });

  test('mudo vale também pra quem assiste pelo Discord', async () => {
    const h = await host();
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${server.base}/discord/?sala=${h.code}`);
    await page.waitForFunction(() => window.__miniBlink?.audioChunks > 5, null, { timeout: 20000 });
    await page.click('#sound');
    await page.waitForFunction(() => window.__miniBlink.audioPlayed > 5, null, { timeout: 10000 });
    const level = () => page.evaluate(async () => {
      const { ctx: ac, gain } = window.__miniBlinkAudio();
      const an = ac.createAnalyser();
      gain.connect(an);
      const buf = new Float32Array(an.fftSize);
      let max = 0;
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 50));
        an.getFloatTimeDomainData(buf);
        for (const v of buf) max = Math.max(max, Math.abs(v));
      }
      gain.disconnect(an);
      return max;
    });
    assert.ok(await level() > 0.05, 'controle: com som, o medidor acusa');
    await h.page.click('#host-mic');
    await page.waitForTimeout(1500); // esvazia o que já estava a caminho
    assert.ok(await level() < 0.005, 'mudo no host e o Discord continua ouvindo');
    await h.page.click('#host-mic');
    await page.waitForTimeout(1500);
    assert.ok(await level() > 0.05, 'som não voltou');
    await ctx.close();
    await h.ctx.close();
  });

  test('link: já sai copiado, e o botão copia na hora sem abrir janela', async () => {
    const h = await host();
    const url = `${server.base}/s/${h.code}`;
    const clip = () => h.page.evaluate(() => navigator.clipboard.readText());
    assert.equal(await clip(), url, 'abrir a sala já deixa o link copiado');
    assert.equal(await h.page.inputValue('#room-link'), url);

    await h.page.evaluate(() => navigator.clipboard.writeText('outra coisa'));
    const ms = await h.page.evaluate(async (want) => {
      const t0 = performance.now();
      document.querySelector('#copy-link').click();
      while (performance.now() - t0 < 2500) {
        if (await navigator.clipboard.readText() === want) return performance.now() - t0;
        await new Promise((r) => setTimeout(r, 5));
      }
      return Infinity;
    }, url);
    assert.ok(ms < 300, `cópia levou ${ms} ms`);
    assert.equal(await h.page.evaluate(() => window.__shared), 0, 'abriu o compartilhar do sistema');
    await h.ctx.close();
  });

  test('conta: nada abre sozinho; a tela só aparece no clique e o "voltar" fecha', async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    for (const path of ['/', '/?perfil=fulano', '/?aba=host']) {
      await page.goto(server.base + path);
      await page.waitForSelector('#login-btn:not([hidden])');
      await page.waitForTimeout(400);
      assert.equal(await page.isVisible('#auth'), false, `conta abriu sozinha em ${path}`);
      assert.equal(await page.locator('dialog[open]').count(), 0);
    }
    await page.goto(server.base + '/?perfil=fulano');
    assert.match(await page.textContent('#friends-guest'), /@fulano te chamou/);

    await page.click('#login-btn');
    await page.waitForSelector('#auth', { state: 'visible' });
    assert.equal(await page.locator('dialog[open]').count(), 0, 'conta abriu como janela');
    assert.equal(await page.isVisible('.console'), false);
    await page.goBack();
    await page.waitForSelector('#auth', { state: 'hidden' });
    assert.match(page.url(), /perfil=fulano/, 'voltar saiu do site');
    await page.waitForSelector('.console', { state: 'visible' });
    await ctx.close();
  });

  test('link /@fulano: um clique pede amizade, e a lista acompanha quem está ao vivo', async () => {
    const ana = await person('ana');
    const bia = await person('bia');
    await bia.page.goto(`${server.base}/@${ana.username}`);
    await bia.page.click('#invite-card button');
    await ana.page.click('#tab-friends');
    await ana.page.click('#request-list .btn-primary');
    await bia.page.waitForSelector('#friend-list .friend-row');
    assert.equal(await bia.page.isVisible('#now-join'), false);

    // Vai e volta de status em seguida: a linha tem de ficar com o último.
    await ana.page.goto(server.base + '/');
    await ana.page.click('#host-start');
    await bia.page.waitForSelector('#friend-list [data-status="live"] .btn-live');
    assert.equal(await bia.page.locator('#friend-list li').count(), 1);
    assert.match(await bia.page.textContent('#now-title'), /está ao vivo/);
    assert.equal(await bia.page.getAttribute('#logo3d', 'data-mood'), 'live');

    // Pede pra entrar, a outra aceita, e a live abre sozinha.
    await bia.page.click('#now-join');
    await ana.page.click('#toasts .btn-primary');
    await bia.page.waitForFunction(() => { const v = document.querySelector('#remote-video'); return !v.hidden && v.currentTime > 0; }, null, { timeout: 20000 });

    // Remover pede confirmação no próprio botão.
    await ana.page.click('#tab-friends');
    await ana.page.click('.friend-rm');
    assert.equal(await ana.page.locator('.friend-row').count(), 1, 'removeu no primeiro clique');
    await ana.page.click('.friend-rm');
    await ana.page.waitForSelector('#friend-list .empty');
    await ana.ctx.close();
    await bia.ctx.close();
  });
});
