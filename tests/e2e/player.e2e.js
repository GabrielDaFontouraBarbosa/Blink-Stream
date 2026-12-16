// Player de quem assiste no navegador: volume até 200% (reforço pelo Web
// Audio, medido no sinal), a live que volta a tocar sozinha depois de uma
// pausa do navegador, o "Recarregar" e o "Reiniciar live" do host.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launchBrowser, signUp, skipReason, startServer, uniqueUser } from './helpers.js';

const FAKE_DISPLAY = () => {
  window.__captures = 0;
  navigator.mediaDevices.getDisplayMedia = async () => {
    window.__captures++;
    const c = document.createElement('canvas');
    c.width = 320; c.height = 180;
    const g = c.getContext('2d');
    let f = 0;
    setInterval(() => { g.fillStyle = (f++ % 2) ? '#c0392b' : '#2471a3'; g.fillRect(0, 0, 320, 180); }, 50);
    const ac = new AudioContext();
    const o = ac.createOscillator();
    const d = ac.createMediaStreamDestination();
    o.connect(d);
    o.start();
    return new MediaStream([...c.captureStream(15).getVideoTracks(), ...d.stream.getAudioTracks()]);
  };
};

describe('player do navegador', { skip: skipReason }, () => {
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

  async function hostLive() {
    const ctx = await browser.newContext();
    await ctx.addInitScript(FAKE_DISPLAY);
    const page = await ctx.newPage();
    await page.goto(server.base + '/');
    assert.equal(await signUp(page, uniqueUser('ply')), 200);
    await page.reload();
    await page.waitForSelector('#host-start');
    await page.click('#host-start');
    await page.waitForFunction(() => /^Sala [0-9A-F]{6}$/.test(document.querySelector('#room-tag').textContent), null, { timeout: 15000 });
    return { ctx, page, code: (await page.textContent('#room-tag')).slice(5) };
  }

  async function watch(code) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${server.base}/?sala=${code}`);
    await page.fill('#viewer-name', 'Amigo');
    await page.click('#viewer-join');
    await page.waitForFunction(() => {
      const v = document.querySelector('#remote-video');
      return v && !v.hidden && v.currentTime > 0.3;
    }, null, { timeout: 20000 });
    return { ctx, page };
  }

  // Volume pelo slider, com o mouse de verdade passando no vídeo (gesto).
  async function setVolume(page, v) {
    await page.hover('#remote-video');
    await page.hover('#viewer-mute');
    await page.locator('#viewer-volume').fill(String(v));
    await page.waitForTimeout(400);
  }

  // RMS do som depois do ganho do reforço (o que sai pras caixas).
  const gainRms = (page) => page.evaluate(async () => {
    const { ctx, gain } = window.__blinkVolume.debug;
    if (!ctx || !gain) return -1;
    const an = ctx.createAnalyser();
    gain.connect(an);
    await new Promise((r) => setTimeout(r, 400));
    const buf = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(buf);
    gain.disconnect(an);
    return Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length);
  });

  const audioState = (page) => page.evaluate(() => {
    const v = document.querySelector('#remote-video');
    return { muted: v.muted, volume: v.volume, path: window.__blinkVolume.plan.path, label: document.querySelector('#viewer-vol-val').textContent };
  });

  test('volume até 200%: até 100% no <video>, acima disso o som sai pelo ganho', async () => {
    const host = await hostLive();
    const v = await watch(host.code);

    await setVolume(v.page, 60);
    assert.deepEqual(await audioState(v.page), { muted: false, volume: 0.6, path: 'element', label: '60%' });

    await setVolume(v.page, 150);
    const boosted = await audioState(v.page);
    assert.equal(boosted.path, 'graph');
    assert.equal(boosted.muted, true, 'o <video> fica mudo pra não tocar dobrado');
    assert.equal(boosted.label, '150%');
    const loud = await gainRms(v.page);
    assert.ok(loud > 0.05, `som passando pelo reforço (rms ${loud})`);

    // Controle: o mesmo medidor com 0% tem de dar silêncio.
    await setVolume(v.page, 0);
    const quiet = await gainRms(v.page);
    assert.ok(quiet < 0.005, `0% = silêncio (rms ${quiet})`);
    assert.equal((await audioState(v.page)).muted, true);

    // Fica salvo pro próximo acesso.
    await setVolume(v.page, 130);
    assert.equal(await v.page.evaluate(() => localStorage.getItem('blink:volume')), '130');
    await v.ctx.close();
    await host.ctx.close();
  });

  test('o navegador pausou a live (janela flutuante fechada, tecla de mídia): volta a tocar', async () => {
    const host = await hostLive();
    const v = await watch(host.code);
    await v.page.evaluate(() => document.querySelector('#remote-video').pause());
    await v.page.waitForTimeout(800);
    assert.equal(await v.page.evaluate(() => document.querySelector('#remote-video').paused), false);
    await v.ctx.close();
    await host.ctx.close();
  });

  // O PiP comum do <video> não tem volume: o som "bugava" lá. A janela com o
  // player inteiro (Document Picture-in-Picture) leva o slider junto.
  test('janela flutuante leva o player com volume; ao fechar, volta tocando', async () => {
    const host = await hostLive();
    const v = await watch(host.code);
    assert.equal(await v.page.evaluate(() => 'documentPictureInPicture' in window), true);
    const popup = v.ctx.waitForEvent('page', { timeout: 5000 });
    await v.page.hover('#remote-video');
    await v.page.click('#viewer-pip');
    const pip = await popup;
    await pip.waitForSelector('#viewer-player #remote-video');
    assert.equal(await v.page.isVisible('.pip-placeholder'), true, 'aviso no lugar do player');
    await pip.hover('#remote-video');
    await pip.hover('#viewer-mute');
    await pip.locator('#viewer-volume').fill('40');
    assert.deepEqual(await pip.evaluate(() => {
      const el = document.querySelector('#remote-video');
      return { paused: el.paused, volume: el.volume, muted: el.muted };
    }), { paused: false, volume: 0.4, muted: false });

    await pip.close();
    await v.page.waitForSelector('#viewer-live #viewer-player #remote-video', { timeout: 5000 });
    await v.page.waitForTimeout(800);
    assert.equal(await v.page.evaluate(() => document.querySelector('#remote-video').paused), false, 'voltou tocando');
    assert.equal(await v.page.isVisible('.pip-placeholder'), false);
    await v.ctx.close();
    await host.ctx.close();
  });

  test('"Recarregar" entra de novo na mesma sala com conexão nova', async () => {
    const host = await hostLive();
    const v = await watch(host.code);
    // O id da stream vem do host (não muda); marca o objeto da conexão antiga.
    await v.page.evaluate(() => { document.querySelector('#remote-video').srcObject.__old = true; });
    await v.page.hover('#remote-video');
    await v.page.click('#viewer-reload');
    await v.page.waitForFunction(() => {
      const el = document.querySelector('#remote-video');
      return el.srcObject && !el.srcObject.__old && !el.hidden && el.currentTime > 0.3;
    }, null, { timeout: 20000 });
    assert.equal(await host.page.textContent('#viewer-n'), '1', 'não ficou um fantasma na lista do host');
    assert.equal(await v.page.textContent('#room-tag'), `Sala ${host.code}`);
    await v.ctx.close();
    await host.ctx.close();
  });

  test('"Reiniciar live": nova captura, mesma sala, e quem assiste recebe a imagem nova', async () => {
    const host = await hostLive();
    const v = await watch(host.code);
    const before = await v.page.evaluate(() => document.querySelector('#remote-video').srcObject.id);
    await host.page.click('#host-restart');
    await host.page.waitForFunction(() => window.__captures === 2, null, { timeout: 5000 });
    await v.page.waitForFunction((old) => {
      const el = document.querySelector('#remote-video');
      return el.srcObject && el.srcObject.id !== old && el.srcObject.getAudioTracks().length === 1 && el.currentTime > 0.3;
    }, before, { timeout: 20000 });
    assert.equal(await host.page.textContent('#room-tag'), `Sala ${host.code}`, 'mesmo código');
    assert.equal(await v.page.textContent('#room-tag'), `Sala ${host.code}`);
    assert.equal(await host.page.textContent('#viewer-n'), '1', 'o espectador continua na lista');
    await v.ctx.close();
    await host.ctx.close();
  });
});
