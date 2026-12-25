// Front do site (caderno 05): primeira tela no celular, entrada antes de
// transmitir, menu de conta e prévia do convite.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, signUp, skipReason, startServer, uniqueUser } from './helpers.js';

describe('front do site', { skip: skipReason }, () => {
  let server;
  let browser;

  before(async () => {
    server = await startServer();
    browser = await launchBrowser();
  });
  after(async () => {
    await browser?.close();
    await server?.stop();
  });

  test('celular 390×844 sem conta: título em até 2 linhas e entrada sem rolar', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    try {
      await page.goto(server.base + '/');
      await page.waitForSelector('#host-guest:not([hidden])');
      assert.equal(await page.isVisible('#host-setup'), false, 'opções de transmitir aparecem sem conta');
      assert.equal(await page.isVisible('.console-head'), false, '"Sem sala/offline" aparece antes de abrir sala');

      const lines = await page.evaluate(() => {
        const h = document.querySelector('.hero-title');
        return Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight));
      });
      assert.ok(lines <= 2, `título com ${lines} linhas`);

      const cta = await page.locator('#host-guest-login').boundingBox();
      assert.ok(cta && cta.y + cta.height <= 844, `botão de entrar abaixo da dobra (y=${cta?.y})`);

      // controle positivo: numa tela baixa a mesma medida acusa o botão fora
      await page.setViewportSize({ width: 390, height: 480 });
      const low = await page.locator('#host-guest-login').boundingBox();
      assert.ok(low.y + low.height > 480, 'a medida da dobra não acusaria nada');
    } finally {
      await ctx.close();
    }
  });

  test('menu da conta: abre no avatar, mostra o @ e fecha no Escape devolvendo o foco', async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    try {
      await page.goto(server.base + '/');
      const user = uniqueUser('menu');
      assert.equal(await signUp(page, user), 200);
      await page.reload();
      await page.waitForSelector('#account:not([hidden])');
      assert.equal(await page.isVisible('.hero'), false, 'logado ainda vê a capa');
      assert.equal(await page.isVisible('#host-setup'), true);

      await page.click('#me-chip');
      assert.equal(await page.getAttribute('#me-chip', 'aria-expanded'), 'true');
      assert.equal(await page.textContent('#menu-user'), '@' + user);
      await page.keyboard.press('Escape');
      assert.equal(await page.isVisible('#account-menu'), false);
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'me-chip');
    } finally {
      await ctx.close();
    }
  });

  test('leitor de tela: opções de transmitir dizem qual está escolhida e o chat tem nome', async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    try {
      await page.goto(server.base + '/');
      assert.equal(await signUp(page, uniqueUser('a11y')), 200);
      await page.reload();
      const mode = page.getByRole('group', { name: 'O que transmitir' });
      await mode.waitFor();
      const pressed = async (group) => Object.fromEntries(await group.getByRole('button').evaluateAll(
        (bs) => bs.map((b) => [b.textContent.trim(), b.getAttribute('aria-pressed')])));
      assert.deepEqual(await pressed(mode), { Tela: 'true', 'Câmera': 'false' });
      await mode.getByRole('button', { name: 'Câmera' }).click();
      assert.deepEqual(await pressed(mode), { Tela: 'false', 'Câmera': 'true' });
      await mode.getByRole('button', { name: 'Tela' }).click();
      const quality = page.getByRole('group', { name: 'O que você vai mostrar' });
      assert.deepEqual(await pressed(quality), { 'Jogo ou vídeo': 'true', 'Texto ou código': 'false' });

      // O chat fica escondido até abrir sala: confere o nome acessível no DOM.
      assert.equal(await page.getAttribute('#chat-input', 'aria-label'), 'Mensagem no chat');
      assert.equal(await page.getAttribute('#chat-log', 'role'), 'log');
    } finally {
      await ctx.close();
    }
  });

  test('movimento: marca e luz do mouse rodam; com "reduzir movimento", nada fica rodando', async () => {
    // O que está animando sem fim agora (piscada da marca, anel do ao vivo…).
    const running = (page) => page.evaluate(() => document.getAnimations()
      .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity)
      .map((a) => a.animationName).sort());
    const probe = async (reducedMotion) => {
      const ctx = await browser.newContext({ reducedMotion });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        window.__csp = [];
        document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective));
      });
      try {
        await page.goto(server.base + '/');
        await page.waitForTimeout(400);
        const anims = await running(page);
        const box = await page.locator('.console').boundingBox();
        await page.mouse.move(box.x + 40, box.y + 30);
        await page.mouse.move(box.x + 120, box.y + 60);
        await page.waitForTimeout(100);
        const light = await page.evaluate(() => {
          const c = document.querySelector('.console');
          return { lit: c.classList.contains('lit'), mx: c.style.getPropertyValue('--mx') };
        });
        const bumped = await page.evaluate(async () => {
          const { bump } = await import('/motion.js');
          const el = document.createElement('span');
          document.body.append(el);
          bump(el);
          return el.classList.contains('bump');
        });
        return { anims, light, bumped, csp: await page.evaluate(() => window.__csp) };
      } finally {
        await ctx.close();
      }
    };

    const normal = await probe('no-preference');
    assert.ok(normal.anims.includes('mark-blink'), `marca não pisca: ${normal.anims}`);
    assert.deepEqual(normal.light, { lit: true, mx: '120px' }, 'luz não seguiu o mouse');
    assert.equal(normal.bumped, true);
    assert.deepEqual(normal.csp, [], 'efeito violou a CSP');

    const reduced = await probe('reduce');
    assert.deepEqual(reduced.anims, [], `com "reduzir movimento" ainda roda: ${reduced.anims}`);
    assert.deepEqual(reduced.light, { lit: false, mx: '' });
    assert.equal(reduced.bumped, false);
  });

  // A cena 3D da capa. O navegador do teste pode não ter placa de vídeo, então
  // `gl` diz o nome da placa que a página enxerga (null = sem WebGL).
  test('logo 3D: desenha e para na sala; sem placa ou com "reduzir movimento", fica o SVG', async () => {
    const open = async ({ gl, reducedMotion = 'no-preference' }) => {
      const ctx = await browser.newContext({ reducedMotion });
      const page = await ctx.newPage();
      const seen = { three: 0, errors: [] };
      page.on('request', (q) => { if (q.url().endsWith('/vendor/three.js')) seen.three++; });
      page.on('pageerror', (e) => seen.errors.push(e.message));
      await page.addInitScript((mode) => {
        window.__csp = [];
        window.__draws = 0;
        document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective));
        const native = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, opts) {
          if (type !== 'webgl2') return native.call(this, type, opts);
          if (!mode) return null;
          return native.call(this, type, { ...opts, failIfMajorPerformanceCaveat: false });
        };
        const read = WebGL2RenderingContext.prototype.getParameter;
        WebGL2RenderingContext.prototype.getParameter = function (k) { return k === 0x9246 || k === this.RENDERER ? mode : read.call(this, k); };
        const draw = WebGL2RenderingContext.prototype.drawArrays;
        WebGL2RenderingContext.prototype.drawArrays = function (...a) { window.__draws++; return draw.apply(this, a); };
      }, gl);
      await page.goto(server.base + '/');
      return { page, seen, close: () => ctx.close() };
    };
    const svgShown = (page) => page.evaluate(() => ({
      canvas: document.querySelectorAll('canvas.scene').length,
      opacity: getComputedStyle(document.querySelector('#logo3d img')).opacity,
    }));

    const on = await open({ gl: 'Intel(R) HD Graphics' });
    try {
      await on.page.waitForFunction(() => document.querySelector('#logo3d.is-3d') && window.__draws > 0, null, { timeout: 20000 });
      // Dentro da sala não sai mais nenhum quadro: a placa é da live.
      const [a, b, hidden] = await on.page.evaluate(async () => {
        document.body.classList.add('in-room');
        await new Promise((f) => setTimeout(f, 300));
        const before = window.__draws;
        await new Promise((f) => setTimeout(f, 700));
        return [before, window.__draws, document.querySelector('canvas.scene')?.hidden];
      });
      assert.equal(b, a, 'a cena continuou desenhando dentro da sala');
      assert.equal(hidden, true);
      assert.deepEqual(await on.page.evaluate(() => window.__csp), [], 'a cena violou a CSP');
      assert.deepEqual(on.seen.errors, []);
    } finally { await on.close(); }

    // Sem WebGL, e com WebGL simulado pelo processador (o que pesaria no PC fraco).
    for (const gl of [null, 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))']) {
      const noGpu = await open({ gl });
      try {
        await noGpu.page.waitForTimeout(2500);
        assert.deepEqual(await svgShown(noGpu.page), { canvas: 0, opacity: '1' }, `placa: ${gl}`);
        assert.equal(noGpu.seen.three, 0, `baixou o three.js sem placa: ${gl}`);
        assert.deepEqual(noGpu.seen.errors, []);
      } finally { await noGpu.close(); }
    }

    const calm = await open({ gl: 'Intel(R) HD Graphics', reducedMotion: 'reduce' });
    try {
      await calm.page.waitForTimeout(2500);
      assert.equal(calm.seen.three, 0, 'baixou o three.js sem precisar');
      assert.deepEqual(await svgShown(calm.page), { canvas: 0, opacity: '1' });
    } finally { await calm.close(); }
  });

  // As bibliotecas (public/vendor/) de fato animam: o aviso entra pelo
  // AutoAnimate e a mola do Motion mexe no ícone. Controle: com "reduzir
  // movimento" do sistema, as mesmas ações não criam animação nenhuma.
  test('bibliotecas de animação rodam; com "reduzir movimento", não', async () => {
    const probe = async (reducedMotion) => {
      const ctx = await browser.newContext({ reducedMotion });
      const page = await ctx.newPage();
      try {
        await page.goto(server.base + '/');
        await page.click('#tab-viewer');
        await page.click('#viewer-join'); // sem código: mostra um aviso
        return await page.evaluate(async () => {
          const toast = document.querySelector('#toasts .toast');
          const toastAnims = toast ? toast.getAnimations().length : -1;
          const { pop } = await import('/motion.js');
          const pill = document.querySelector('#net-pill');
          pop(pill);
          return { toastAnims, popAnims: pill.getAnimations().length };
        });
      } finally {
        await ctx.close();
      }
    };
    const on = await probe('no-preference');
    assert.ok(on.toastAnims > 0, `aviso entrou animado (${on.toastAnims})`);
    assert.ok(on.popAnims > 0, `mola do Motion rodou (${on.popAnims})`);
    assert.deepEqual(await probe('reduce'), { toastAnims: 0, popAnims: 0 });
  });

  test('Apoiar o Blink abre a janela com o QR PIX e fecha', async () => {
    const page = await browser.newPage();
    try {
      await page.goto(server.base + '/');
      await page.click('#support-btn');
      await page.waitForSelector('#support[open]');
      const qr = await page.evaluate(() => {
        const img = document.querySelector('.support-qr');
        return { loaded: img.complete && img.naturalWidth > 0, w: img.getBoundingClientRect().width };
      });
      assert.ok(qr.loaded && qr.w > 100, `QR não apareceu: ${JSON.stringify(qr)}`);
      await page.click('#support-close');
      assert.equal(await page.evaluate(() => document.querySelector('#support').open), false);
    } finally {
      await page.close();
    }
  });

  test('convite: HTML inicial com título de convite, imagem absoluta e sem cache', async () => {
    const r = await fetch(`${server.base}/?sala=abc123`);
    const html = await r.text();
    assert.match(html, /<meta property="og:title" content="Convite para uma transmissão no Blink"/);
    assert.match(html, new RegExp(`<meta property="og:image" content="${server.base}/icon-512.png"`));
    assert.match(html, new RegExp(`<meta property="og:url" content="${server.base}/s/ABC123"`));
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');

    const home = await (await fetch(server.base + '/')).text();
    assert.match(home, /<meta property="og:title" content="Blink"/);
  });
});
