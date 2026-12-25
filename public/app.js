/* ═══════════════════════════════════════════════════════════
   Blink — cliente
   Sem dependências: WebRTC + WebSocket + Canvas puro.
   Organizado em módulos para poder ser reaproveitado numa
   extensão de navegador depois.
   ═══════════════════════════════════════════════════════════ */

import { createRelayPublisher } from './relay-host.js';
import { displayOptions, leaksCallAudio, readSound, SOUNDS } from './capture-plan.js';
import { createEye } from './eye.js';
import { bump, liveList, nudge, pop, spin, spotlight, swapPane, swapView } from './motion.js';
import { sendPlan } from './send-plan.js';
import { createVolume } from './volume.js';
import { clampVolume, volumeIcon } from './volume-plan.js';

const $ = (s) => document.querySelector(s);

/* Título abre (a piscada) quando a fonte dele chega, ou em 1,2s no máximo. */
(function fontsReady() {
  const go = () => document.documentElement.classList.add('fonts-ready');
  document.fonts?.load('850 100px Anybody').then(go, go);
  setTimeout(go, 1200);
})();

const eye = createEye($('#eye'));
eye.set('open');

/* Mensagem quebrada não deve derrubar o handler inteiro: sem isso, um
   frame corrompido interrompe o onmessage e a sala trava sem nenhum
   sinal na tela. */
function safeParse(raw) {
  try { return JSON.parse(raw); } catch { return null; }
}

/* ICE vem do servidor (/api/ice): STUN sempre, TURN da Cloudflare quando
   configurado. A credencial TURN é temporária e nunca fica no HTML. */
const ICE_FALLBACK = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
let iceCache = null;
/* `sala`: espectador sem conta ganha TURN se o código for de uma sala aberta. */
async function loadIce(sala) {
  if (iceCache && iceCache.until > Date.now() && (iceCache.turn || !sala)) return iceCache.servers;
  try {
    const q = sala ? '?sala=' + encodeURIComponent(sala) : '';
    const j = await fetch('/api/ice' + q, { credentials: 'same-origin' }).then((r) => r.json());
    iceCache = { servers: j.iceServers?.length ? j.iceServers : ICE_FALLBACK, turn: !!j.turn, until: Date.now() + 30 * 60e3 };
  } catch {
    iceCache = { servers: ICE_FALLBACK, turn: false, until: Date.now() + 60e3 };
  }
  return iceCache.servers;
}

/* Reconexão do WebSocket de sinalização: 1s, 2s, 4s… até 8s, e desiste
   depois de RESUME_WINDOW (o servidor segura a sala por 45s). */
const RESUME_WINDOW = 42000;
const backoff = (n) => Math.min(1000 * 2 ** n, 8000);

/* Mídia P2P oscilou: 'disconnected' costuma voltar sozinho em segundos;
   se não voltar, ou se der 'failed', renegocia o ICE (troca de rota). */
const ICE_GRACE_MS = 3500;
// Síncrono: usado dentro dos handlers de sinalização (já pré-carregado).
const iceNow = () => iceCache?.servers ?? ICE_FALLBACK;
const DEFAULT_WS = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ── Preferências ──────────────────────────────────────────── */

const NS = 'blink:';
const NS_LEGACY = 'sam:'; // prefixo da marca anterior

/* Copia as preferências do prefixo antigo pro novo, uma vez só. As chaves
   antigas ficam onde estão: não custam nada e servem de rede de segurança. */
(function migratePrefs() {
  try {
    // `myid` marca quem já migrou na versão anterior às contas.
    if (localStorage.getItem(NS + 'migrated') !== null || localStorage.getItem(NS + 'myid') !== null) return;
    const olds = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(NS_LEGACY)) olds.push(k);
    }
    // Só depois de coletar: escrever durante o laço remexe os índices.
    for (const k of olds) {
      localStorage.setItem(NS + k.slice(NS_LEGACY.length), localStorage.getItem(k));
    }
    localStorage.setItem(NS + 'migrated', '1');
  } catch { /* modo privado */ }
})();

const prefs = {
  read(k, fallback) {
    try { const v = localStorage.getItem(NS + k); return v === null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  write(k, v) {
    try { localStorage.setItem(NS + k, JSON.stringify(v)); } catch { /* modo privado */ }
  },
};

/* ── Avisos ────────────────────────────────────────────────── */

function toast(text, kind = 'info', ms = 3400) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.dataset.kind = kind;
  el.append(document.createTextNode(text));
  $('#toasts').append(el);
  setTimeout(() => el.remove(), ms); // a saída animada é do AutoAnimate
}
liveList($('#toasts'));

/* Aviso com botões (pedido de entrada, amigo ao vivo…). */
function actionToast(text, actions, ms = 20000, onTimeout) {
  const el = document.createElement('div');
  el.className = 'toast toast-request';
  const label = document.createElement('span');
  label.textContent = text;
  el.append(label);
  const remove = () => el.remove();
  const timer = setTimeout(() => { onTimeout?.(); remove(); }, ms);
  for (const [i, act] of actions.entries()) {
    const b = document.createElement('button');
    b.className = 'btn btn-sm ' + (i === 0 ? 'btn-primary' : 'btn-quiet');
    b.textContent = act.label;
    b.onclick = () => { clearTimeout(timer); act.run(); remove(); };
    el.append(b);
  }
  $('#toasts').append(el);
  return () => { clearTimeout(timer); remove(); };
}

/* ── Service worker (PWA + avisos push) ────────────────────── */

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

/* ── Abas ──────────────────────────────────────────────────── */

const tabs = (function () {
  const btns = [...document.querySelectorAll('.tab')];
  const ink = $('.tab-ink');

  function moveInk() {
    const active = document.querySelector('.tab.active');
    if (!active) return;
    ink.style.setProperty('--x', active.offsetLeft + 'px');
    ink.style.setProperty('--w', active.offsetWidth + 'px');
  }

  function go(name) {
    const before = btns.findIndex((b) => b.classList.contains('active'));
    const after = btns.findIndex((b) => b.dataset.tab === name);
    // Ao vivo, a troca é seca: a placa de vídeo está ocupada com a live.
    const still = before === after || document.body.classList.contains('in-room');
    if (still) show(name);
    else swapPane($('.console'), () => show(name), Math.sign(after - before));
  }

  function show(name) {
    btns.forEach((b) => {
      const on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
      // Roving tabindex: Tab entra e sai do grupo inteiro, as setas andam
      // entre as abas. Sem isso o teclado para em cada uma das três.
      b.tabIndex = on ? 0 : -1;
    });
    document.querySelectorAll('.pane').forEach((p) => {
      p.classList.toggle('active', p.id === 'pane-' + name);
    });
    moveInk();
    return $('#pane-' + name);
  }

  btns.forEach((b, i) => {
    b.onclick = () => go(b.dataset.tab);
    b.onkeydown = (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      let next = null;
      if (step) next = btns[(i + step + btns.length) % btns.length];
      else if (e.key === 'Home') next = btns[0];
      else if (e.key === 'End') next = btns[btns.length - 1];
      if (!next) return;
      e.preventDefault();
      go(next.dataset.tab);
      next.focus();
    };
  });
  // Observa as próprias abas: o layout muda ao entrar na sala, não só no resize.
  new ResizeObserver(moveInk).observe($('.tabs'));
  document.fonts?.ready.then(moveInk);
  requestAnimationFrame(moveInk);

  return { go, current: () => document.querySelector('.tab.active')?.dataset.tab };
})();

/* ── Utilitários ───────────────────────────────────────────── */

function fullscreen(el) {
  const d = document;
  if (d.fullscreenElement || d.webkitFullscreenElement) {
    (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    return;
  }
  if (el.requestFullscreen) el.requestFullscreen().catch(() => toast('Tela cheia bloqueada pelo navegador.', 'err'));
  else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  else if (el.webkitEnterFullscreen) el.webkitEnterFullscreen(); // vídeo no iOS
  else toast('Tela cheia não disponível aqui.', 'err');
}

/* Copiar: responde na hora, no próprio botão (o <span> dele vira "Copiado"),
   sem aviso por cima da tela. `field` é o campo com o texto: se o navegador
   negar a área de transferência, ele fica selecionado pra um Ctrl+C. */
async function writeClipboard(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* sem HTTPS ou permissão */ }
  const tmp = document.createElement('textarea');
  tmp.className = 'offscreen';
  tmp.value = text;
  document.body.append(tmp);
  tmp.select();
  const ok = document.execCommand('copy');
  tmp.remove();
  return ok;
}

const copied = new Map(); // botão → timer do "Copiado" que está na tela
function showCopied(btn) {
  const label = btn.querySelector('span');
  const icon = btn.querySelector('use');
  if (copied.has(btn)) clearTimeout(copied.get(btn).timer);
  else copied.set(btn, { nodes: [...label.childNodes], icon: icon.getAttribute('href') });
  const was = copied.get(btn);
  label.replaceChildren('Copiado');
  icon.setAttribute('href', '#i-check');
  btn.classList.add('copied');
  pop(btn.querySelector('svg'));
  eye.blink();
  was.timer = setTimeout(() => {
    label.replaceChildren(...was.nodes);
    icon.setAttribute('href', was.icon);
    btn.classList.remove('copied');
    copied.delete(btn);
  }, 1800);
}

async function copyFrom(btn, text, field) {
  if (await writeClipboard(text)) { showCopied(btn); return; }
  field?.focus();
  field?.select();
  toast(field ? 'O navegador não deixou copiar. O link está selecionado: aperte Ctrl+C.' : 'O navegador não deixou copiar: ' + text, 'err', 6000);
}

function initials(name) {
  return (name || '?').trim().slice(0, 2).toUpperCase();
}

// Foto do Discord quando a pessoa entrou por ele; senão, as iniciais.
function avatarOf({ name, image }, el = document.createElement('span')) {
  el.className = 'avatar';
  el.textContent = initials(name);
  if (image?.startsWith('https://cdn.discordapp.com/')) {
    const img = new Image();
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => el.replaceChildren(img);
    img.src = image;
  }
  return el;
}

// Estado da sala no topo do painel. Antes de existir sala não há o que
// mostrar: "Sem sala" e "offline" pareciam painel de desenvolvedor.
function setNet(state, label = '') {
  const pill = $('#net-pill');
  if (state === 'live' && pill.dataset.state !== 'live') pop(pill);
  pill.dataset.state = state;
  $('#net-label').textContent = label;
  $('.console-head').hidden = state === 'idle';
}

/* Diagnóstico honesto em vez de engolir o erro em silêncio. */
function mediaError(err) {
  if (!window.isSecureContext) return 'Precisa de HTTPS pra capturar tela ou câmera.';
  switch (err?.name) {
    case 'NotAllowedError': return 'Você negou a permissão (ou cancelou a escolha).';
    case 'NotFoundError':   return 'Nenhuma câmera/microfone encontrado.';
    case 'NotReadableError':return 'O dispositivo já está em uso por outro programa.';
    case 'AbortError':      return 'A captura foi interrompida.';
    default: return 'Não rolou capturar: ' + (err?.message || 'erro desconhecido');
  }
}

/* Pediu som e a live saiu muda: explica por quê. O Firefox e o Safari não
   mandam o som da tela em lugar nenhum; Linux (e em geral o Mac), só o de
   uma ABA. */
function audioMissingHint(sound, surface) {
  const ua = navigator.userAgent;
  if (/Firefox\//.test(ua)) return 'Live sem som: o Firefox não manda o áudio da tela. Use o Chrome ou o Edge pra transmitir com som.';
  if (/Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua)) return 'Live sem som: o Safari não manda o áudio da tela. Use o Chrome ou o Edge pra transmitir com som.';
  if (sound === 'tab' && surface && surface !== 'browser') {
    return 'Live sem som: janela e tela só mandam o som do PC inteiro, com a voz da call junto. Escolha uma aba, ou clique em "Sem som" no vídeo pra mandar tudo.';
  }
  if (sound === 'tab') return 'Live sem som: na janela de compartilhar, deixe "Compartilhar também o áudio da guia" ligado.';
  if (/Linux|Macintosh|Mac OS X/.test(ua) && !/Android/.test(ua)) {
    return 'Live sem som: no Linux e no Mac o navegador costuma mandar só o áudio de uma ABA. Reinicie a live e escolha uma aba.';
  }
  return 'Live sem som: na janela de compartilhar, ligue "Compartilhar também o áudio do sistema".';
}

/* ── Chat (compartilhado entre os dois modos) ──────────────── */

const chat = (function () {
  const box = $('#chat');
  const log = $('#chat-log');
  const form = $('#chat-form');
  const input = $('#chat-input');
  let socket = null;

  function attach(ws) { socket = ws; box.hidden = false; }
  function detach() { socket = null; box.hidden = true; log.innerHTML = ''; }

  function push(name, text, sys = false) {
    const li = document.createElement('li');
    if (sys) {
      li.className = 'sys';
      li.textContent = text;
    } else {
      const b = document.createElement('b');
      b.textContent = name;
      li.append(b, document.createTextNode(text));
    }
    log.append(li);
    log.scrollTop = log.scrollHeight;
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ type: 'chat', text }));
    input.value = '';
  };

  return { attach, detach, push };
})();

/* ── Conta (Better Auth) ───────────────────────────────────── */

/* A sessão mora num cookie httpOnly que o servidor renova sozinho — o
   navegador "lembra" sem guardar token nenhum em localStorage. */
const account = (function () {
  const page = $('#auth');
  const loginForm = $('#login-form');
  const signupForm = $('#signup-form');
  const errEl = $('#auth-error');
  let me = null;
  let discord = { enabled: false, linked: false, announce: false, bot: false, autoFriends: false };
  let site = { discordLogin: false, supportUrl: null };

  const ERRORS = {
    INVALID_EMAIL_OR_PASSWORD: 'Email ou senha incorretos.',
    INVALID_USERNAME_OR_PASSWORD: 'Usuário ou senha incorretos.',
    USER_ALREADY_EXISTS: 'Já existe uma conta com esse email.',
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'Já existe uma conta com esse email.',
    USERNAME_IS_ALREADY_TAKEN: 'Esse usuário já está em uso.',
    USERNAME_IS_ALREADY_TAKEN_PLEASE_TRY_ANOTHER: 'Esse usuário já está em uso.',
    INVALID_USERNAME: 'Usuário inválido: 3–20 letras, números ou _.',
    USERNAME_TOO_SHORT: 'Usuário muito curto (mín. 3).',
    USERNAME_TOO_LONG: 'Usuário muito longo (máx. 20).',
    PASSWORD_TOO_SHORT: 'Senha muito curta (mín. 8).',
    INVALID_EMAIL: 'Email inválido.',
  };

  async function post(url, body) {
    const r = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status === 429) throw new Error('Muitas tentativas. Espera um minutinho.');
      throw new Error(ERRORS[j.code] || j.message || 'Não deu certo. Tenta de novo.');
    }
    return j;
  }

  function showErr(msg) { errEl.textContent = msg; errEl.hidden = !msg; }

  function mode(m, title = m === 'login' ? 'Entre no Blink' : 'Crie sua conta') {
    $('#auth-title').textContent = title;
    document.querySelectorAll('[data-group="auth"] .seg').forEach((b) => {
      b.classList.toggle('active', b.dataset.auth === m);
      b.setAttribute('aria-pressed', String(b.dataset.auth === m));
    });
    loginForm.hidden = m !== 'login';
    signupForm.hidden = m !== 'signup';
    showErr('');
  }
  document.querySelectorAll('[data-group="auth"] .seg').forEach((b) => (b.onclick = () => mode(b.dataset.auth)));

  /* Entrar e criar conta são uma tela no lugar do painel, nunca uma janela
     por cima, e só abrem por clique. Entram no histórico: o "voltar" do
     navegador (e o gesto do celular) fecha em vez de sair do site. */
  let opener = null;
  function open(m = 'login', why) {
    mode(m, why);
    if (!page.hidden) return;
    opener = document.activeElement;
    history.pushState({ auth: true }, '');
    swapView(() => {
      page.hidden = false;
      document.body.classList.add('auth-open');
      scrollTo(0, 0);
      $('#auth-title').focus({ preventScroll: true });
    });
  }
  addEventListener('popstate', () => {
    if (page.hidden) return;
    swapView(() => {
      page.hidden = true;
      document.body.classList.remove('auth-open');
      opener?.focus?.();
    });
  });
  const close = () => history.back();
  page.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  async function submit(form, fn) {
    const btn = form.querySelector('button');
    btn.disabled = true;
    showErr('');
    try {
      await fn();
      location.reload(); // recarrega já logado (cookie novo vale pros WebSockets)
    } catch (err) {
      showErr(err.message);
      btn.disabled = false;
    }
  }

  loginForm.onsubmit = (e) => {
    e.preventDefault();
    const id = $('#login-id').value.trim();
    const password = $('#login-pass').value;
    submit(loginForm, () => id.includes('@')
      ? post('/api/auth/sign-in/email', { email: id, password, rememberMe: true })
      : post('/api/auth/sign-in/username', { username: id.replace(/^@/, ''), password, rememberMe: true }));
  };

  const suUser = $('#su-username');
  suUser.addEventListener('input', () => {
    suUser.value = suUser.value.replace(/[^A-Za-z0-9_]/g, '');
    $('#su-preview').textContent = '/@' + (suUser.value.toLowerCase() || '…');
  });

  signupForm.onsubmit = (e) => {
    e.preventDefault();
    submit(signupForm, () => post('/api/auth/sign-up/email', {
      name: $('#su-name').value.trim(),
      username: suUser.value.trim(),
      email: $('#su-email').value.trim(),
      password: $('#su-pass').value,
    }));
  };

  $('#auth-back').onclick = close;
  $('#auth-guest').onclick = () => { tabs.go('viewer'); close(); };
  $('#login-btn').onclick = () => open('login');
  $('#logout-btn').onclick = async () => {
    try { await post('/api/auth/sign-out'); } catch { /* sai mesmo assim */ }
    location.reload();
  };
  document.querySelectorAll('[data-open-auth]').forEach((b) => (b.onclick = () => open('signup')));

  async function loadSite() {
    try {
      const r = await fetch('/api/site');
      if (r.ok) site = await r.json();
    } catch { /* offline */ }
    $('#auth-discord-wrap').hidden = !site.discordLogin;
    const support = $('#support-link');
    if (site.supportUrl) { support.href = site.supportUrl; support.hidden = false; }
  }

  // Botão "Apoiar o Blink": abre a janela com o QR PIX (e o link, se houver).
  const supportDlg = $('#support');
  $('#support-btn').onclick = () => supportDlg.showModal();
  $('#support-close').onclick = () => supportDlg.close();

  // Rodapé: a versão no ar, pelo /version (não toca no banco).
  (async function footStatus() {
    const el = $('#foot-status');
    try {
      const r = await fetch('/version', { cache: 'no-store' });
      const v = await r.json();
      el.textContent = `Versão ${v.commit}`;
    } catch {
      el.textContent = 'O servidor não respondeu';
    }
    el.hidden = false;
  })();

  // Entrar (ou criar conta) com o Discord. Quem chegou por um convite
  // (?perfil=, ?sala=) volta pra ele.
  function backTo(status) {
    const here = new URLSearchParams(location.search);
    const p = new URLSearchParams();
    for (const k of ['perfil', 'sala']) if (here.has(k)) p.set(k, here.get(k));
    p.set('discord', status);
    return '/?' + p;
  }
  async function signInDiscord() {
    const r = await post('/api/auth/sign-in/social', {
      provider: 'discord',
      callbackURL: backTo('login'),
      newUserCallbackURL: backTo('novo'),
      errorCallbackURL: backTo('erro'),
    });
    if (r.url) location.href = r.url;
  }
  $('#auth-discord').onclick = () => signInDiscord().catch((err) => showErr(err.message));

  /* ── Menu da conta (no avatar) ──
     Botão que mostra/esconde uma lista de botões comuns: sem role="menu",
     que exigiria o modelo de teclado inteiro. Escape fecha e devolve o foco. */
  const chip = $('#me-chip');
  const menu = $('#account-menu');
  function setMenu(open) {
    menu.hidden = !open;
    chip.setAttribute('aria-expanded', String(open));
  }
  chip.onclick = () => setMenu(menu.hidden);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || menu.hidden) return;
    setMenu(false);
    chip.focus();
  });
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !$('#account').contains(e.target)) setMenu(false);
  });
  $('#menu-copy-link').onclick = () => {
    copyFrom($('#menu-copy-link'), `${location.origin}/@${me.username}`);
  };

  async function load() {
    await loadSite();
    try {
      const r = await fetch('/api/me', { credentials: 'same-origin' });
      if (r.ok) {
        const data = await r.json();
        me = data.user;
        discord = data.discord ?? discord;
      }
    } catch { /* servidor dormindo / offline */ }
    renderDiscord();

    $('#account').hidden = !me;
    $('#login-btn').hidden = !!me;
    $('#signup-btn').hidden = !!me;
    $('#guest-note').hidden = !!me;
    // Logado, a capa sai e o painel sobe (styles.css: body.signed-in).
    document.body.classList.toggle('signed-in', !!me);
    $('#now').hidden = !me;
    if (me) {
      $('#me-name').textContent = me.name;
      avatarOf(me, $('#me-avatar'));
      chip.setAttribute('aria-label', `Sua conta: ${me.name}`);
      $('#menu-name').textContent = me.name;
      $('#menu-user').textContent = '@' + me.username;
    }
    return me;
  }

  /* ── Discord: vincular a conta (login oficial do Discord) ── */
  function renderDiscord() {
    const btn = $('#discord-btn');
    btn.hidden = !me || !discord.enabled;
    $('#discord-label').textContent = discord.linked ? 'Desconectar Discord' : 'Conectar Discord';
    btn.title = discord.linked ? 'Seu Discord está conectado' : 'Conecte pra mandar suas lives no Discord';
    // "Avisar no Discord" para quem vinculou, se o Blink tem bot. Não espera
    // o bot estar pronto: ele loga segundos depois de o servidor acordar, e a
    // caixa escondida nesse intervalo era o "não vai automático".
    $('#host-discord-opt').hidden = !canAnnounce();
  }

  async function linkDiscord() {
    const r = await post('/api/auth/link-social', {
      provider: 'discord',
      callbackURL: '/?discord=ok',
      errorCallbackURL: '/?discord=erro',
    });
    if (r.url) location.href = r.url;
  }

  $('#discord-btn').onclick = async () => {
    setMenu(false);
    try {
      if (!discord.linked) { await linkDiscord(); return; }
      if (!confirm('Desconectar sua conta do Discord do Blink?')) return;
      await post('/api/auth/unlink-account', { providerId: 'discord' });
      discord.linked = false;
      renderDiscord();
      toast('Discord desconectado.', 'ok');
    } catch (err) {
      toast(err.message, 'err', 5000);
    }
  };

  // Voltou do Discord: avisa e limpa a URL.
  (function discordReturn() {
    const p = new URLSearchParams(location.search);
    const status = p.get('discord');
    if (!status) return;
    const error = p.get('error') || '';
    p.delete('discord');
    p.delete('error');
    const rest = p.toString(); // não p.size: não existe no Safari antigo
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : ''));
    const notLinked = /account_not_linked|not_linked/i.test(error);
    setTimeout(() => {
      if (status === 'ok') toast('Discord conectado!', 'ok', 5000);
      else if (status === 'login') toast('Entrou com o Discord!', 'ok', 4000);
      else if (status === 'novo') toast(`Conta criada! Seu link é /@${me?.username ?? '…'}`, 'ok', 7000);
      else if (notLinked) toast('Já existe uma conta com o e-mail do seu Discord. Entre com a senha e clique em "Conectar Discord".', 'err', 9000);
      else toast('Não deu pra entrar com o Discord. Tenta de novo.', 'err', 5000);
    }, 600);
  })();

  // Status do Discord de AGORA (o da carga da página pode estar velho: o bot
  // ainda ligando depois de um deploy, ou o Discord conectado em outra aba).
  function canAnnounce() {
    return !!(me && discord.linked && (discord.bot || discord.announce));
  }

  async function refreshDiscord() {
    try {
      const r = await fetch('/api/me', { credentials: 'same-origin', cache: 'no-store' });
      if (r.ok) discord = (await r.json()).discord ?? discord;
    } catch { /* fica com o que tinha */ }
    renderDiscord();
    return discord;
  }

  return { get me() { return me; }, get discord() { return discord; }, get site() { return site; }, load, open, refreshDiscord, signInDiscord, linkDiscord, canAnnounce };
})();

await account.load();
spotlight(document.querySelector('.console'));
// Conta é opcional e nunca se abre sozinha: só por clique, quando a ação
// precisa dela. Abrir na chegada espantava quem só veio assistir.
if (account.me) loadIce(); // já deixa as credenciais TURN prontas

/* ── Conexão social (presença de amigos) ───────────────────── */

/* Fica aberta a sessão inteira, separada da conexão de sinalização de
   sala. O servidor sabe quem você é pelo cookie — o cliente não diz. */
const social = (function () {
  let ws = null;
  let retryDelay = 1500;
  let ping = null;
  let stopped = false;
  const queue = [];
  const handlers = new Map();

  function on(type, fn) {
    if (!handlers.has(type)) handlers.set(type, new Set());
    handlers.get(type).add(fn);
  }

  function send(msg) {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    else queue.push(msg);
  }

  function connect() {
    ws = new WebSocket(DEFAULT_WS);
    ws.onopen = () => {
      retryDelay = 1500;
      ws.send(JSON.stringify({ type: 'identify' }));
      while (queue.length) ws.send(JSON.stringify(queue.shift()));
      ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('{"type":"ping"}'), 25000);
    };
    ws.onmessage = (ev) => {
      const m = safeParse(ev.data);
      if (!m) return;
      if (m.type === 'auth-required') { stopped = true; ws.close(); return; }
      handlers.get(m.type)?.forEach((fn) => fn(m));
    };
    ws.onclose = () => {
      clearInterval(ping);
      if (stopped) return;
      setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 1.6, 20000);
    };
    ws.onerror = () => ws.close();
  }

  if (account.me) {
    connect();
    addEventListener('beforeunload', () => { stopped = true; ws?.close(); });
  }

  return {
    on,
    requestJoin(targetUserId) { send({ type: 'join-request', targetUserId }); },
    respond(toUserId, accept) { send({ type: 'join-response', toUserId, accept }); },
  };
})();

/* ── Modo transmissor ──────────────────────────────────────── */

const host = (function () {
  const serverEl = $('#host-server');
  const camMicEl = $('#host-cam-mic');
  const linkEl = $('#room-link');
  const copyLinkBtn = $('#copy-link');
  const startBtn = $('#host-start');
  const stopBtn = $('#host-stop');
  const micBtn = $('#host-mic');
  const switchBtn = $('#host-switch');
  const fsBtn = $('#host-fs');
  const restartBtn = $('#host-restart');
  const setup = $('#host-setup');
  const live = $('#host-live');
  const video = $('#local-video');
  const codeEl = $('#room-code');
  const listEl = $('#viewer-list');
  const countEl = $('#viewer-n');

  let stream = null;
  // Mini Blink: quem assiste pelo Discord recebe por WebSocket (lá não tem WebRTC).
  const relay = createRelayPublisher({
    onViewers: (n) => {
      discordViewers = n;
      if (n > 0) chat.push('', `${n} ${n === 1 ? 'pessoa assistindo' : 'pessoas assistindo'} pelo Discord.`, true);
      showLive();
    },
    log: (...a) => console.info(...a),
  });
  let discordViewers = 0;
  let announcing = false; // pediu o aviso automático no Discord nesta sala
  let ws = null;
  let heartbeat = null;
  let roomCode = '';
  let links = { room: null, profile: null };
  let mode = prefs.read('mode', 'screen');
  // Sem captura de tela (celular): já começa na câmera.
  const canScreen = !!navigator.mediaDevices?.getDisplayMedia;
  if (!canScreen) mode = 'camera';
  let attempt = 0;           // tentativas de reconexão seguidas
  let resumeUntil = 0;       // depois disso, desiste da sala
  let retryTimer = null;
  const peers = new Map();   // viewerId → RTCPeerConnection
  const names = new Map();   // viewerId → nome
  const iceTimers = new Map();   // viewerId → timer do 'disconnected'
  const restarts = new Map();    // viewerId → ICE restarts seguidos

  // Mensagem pro servidor só se o socket estiver aberto; fechado, a
  // renegociação acontece de novo quando ele voltar (room-resumed).
  const sig = (msg) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg));

  serverEl.value = DEFAULT_WS;
  // Transmitir exige conta: sem ela, a aba já diz isso em vez de deixar a
  // pessoa preencher tudo e só pedir login no clique final. O nome vem da
  // conta (o servidor ignora o que o cliente mandar).
  $('#host-guest').hidden = !!account.me;
  setup.hidden = !account.me;
  $('#host-guest-discord').hidden = !account.site.discordLogin;
  $('#host-guest-discord').onclick = () => account.signInDiscord().catch((err) => toast(err.message, 'err', 5000));
  $('#host-guest-login').onclick = () => account.open('login', 'Entre pra transmitir');
  // Som da tela: só da aba, do PC inteiro ou nenhum (capture-plan.js).
  // Microfone é outra coisa: só existe no modo câmera, e desligado por padrão.
  let sound = readSound(prefs.read('sound', null), prefs.read('audio', null));
  let muted = false;
  camMicEl.checked = prefs.read('cam-mic', false);
  camMicEl.onchange = () => prefs.write('cam-mic', camMicEl.checked);
  const discordOptEl = $('#host-discord');
  discordOptEl.checked = prefs.read('discord', true);
  const wantsAnnounce = () => !$('#host-discord-opt').hidden && discordOptEl.checked;

  /* Qualidade. "Jogo ou vídeo" segura o FPS e deixa a resolução cair quando
     a rede aperta; "Texto ou código" segura a nitidez e sacrifica FPS — um
     slide borrado é pior que um slide a 15 quadros. Câmera é sempre movimento. */
  const QUALITY = {
    motion: { hint: 'motion', fps: 60, degrade: 'maintain-framerate', maxKbps: 6000,
      label: 'Prioriza fluidez: até 60 quadros por segundo.' },
    detail: { hint: 'detail', fps: 30, degrade: 'maintain-resolution', maxKbps: 4000,
      label: 'Prioriza nitidez: letra pequena continua legível.' },
    camera: { hint: 'motion', fps: 30, degrade: 'balanced', maxKbps: 2500 },
  };
  let quality = prefs.read('quality', 'motion');
  const SOUND_HINT = {
    tab: 'Vai o som da aba que você escolher, sem a voz da call. Jogo e janela saem mudos.',
    system: 'Vai tudo que toca no PC, inclusive a voz de quem está na call com você.',
    off: 'A live sai muda.',
  };
  const q = (m = mode) => (m === 'camera' ? QUALITY.camera : QUALITY[quality] || QUALITY.motion);

  function updateModeUI() {
    // aria-pressed: o leitor de tela anuncia qual opção está escolhida.
    const pick = (x, on) => { x.classList.toggle('active', on); x.setAttribute('aria-pressed', String(on)); };
    document.querySelectorAll('[data-group="mode"] .seg').forEach((x) => pick(x, x.dataset.mode === mode));
    document.querySelectorAll('[data-group="quality"] .seg').forEach((x) => pick(x, x.dataset.quality === quality));
    document.querySelectorAll('[data-group="sound"] .seg').forEach((x) => pick(x, x.dataset.sound === sound));
    $('#host-sound-field').hidden = mode === 'camera';
    $('#host-cam-mic-opt').hidden = mode !== 'camera';
    $('#host-sound-hint').textContent = SOUND_HINT[sound];
    $('#host-quality-field').hidden = mode === 'camera';
    $('#host-quality-hint').textContent = QUALITY[quality].label;
    switchBtn.title = (mode === 'screen' ? 'Trocar pra câmera' : 'Trocar pra tela') + ' (S)';
    switchBtn.setAttribute('aria-label', switchBtn.title);
  }
  document.querySelectorAll('[data-group="mode"] .seg').forEach((b) => {
    b.onclick = () => {
      mode = b.dataset.mode;
      prefs.write('mode', mode);
      updateModeUI();
    };
  });
  document.querySelectorAll('[data-group="quality"] .seg').forEach((b) => {
    b.onclick = () => {
      quality = b.dataset.quality;
      prefs.write('quality', quality);
      updateModeUI();
    };
  });
  function setSound(next) {
    if (!SOUNDS.includes(next)) return;
    sound = next;
    prefs.write('sound', sound);
    updateModeUI();
  }
  document.querySelectorAll('[data-group="sound"] .seg').forEach((b) => {
    b.onclick = () => setSound(b.dataset.sound);
  });
  updateModeUI();

  // Pede a captura já no formato certo (capture-plan.js) e devolve só o que
  // pode ir pro ar.
  async function capture(m = mode) {
    const { fps } = q(m);
    if (m === 'camera') {
      return navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: fps } },
        audio: camMicEl.checked,
      });
    }
    const options = displayOptions({ sound, fps });
    // O Chrome pularia pra aba escolhida; assim ele fica aqui, com o link à mão.
    if ('CaptureController' in window) {
      options.controller = new CaptureController();
      options.controller.setFocusBehavior?.('no-focus-change');
    }
    const s = await navigator.mediaDevices.getDisplayMedia(options);
    if (leaksCallAudio(sound, surfaceOf(s))) {
      for (const t of s.getAudioTracks()) { t.stop(); s.removeTrack(t); }
    }
    return s;
  }
  // 'browser' (aba), 'window' ou 'monitor'; undefined se o navegador não diz.
  const surfaceOf = (s) => s?.getVideoTracks()[0]?.getSettings().displaySurface;

  // contentHint diz pro codificador o que preservar quando a rede aperta.
  function hintTrack(track, m = mode) {
    if (track && 'contentHint' in track) track.contentHint = q(m).hint;
  }

  // Quanto mandar pra cada um (send-plan.js) e o que sacrificar primeiro. Sem
  // isso o navegador manda a tela inteira a 60 quadros pra todo mundo e engasga.
  async function tuneSender(pc) {
    const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
    if (!sender) return;
    const params = sender.getParameters();
    if (!params.encodings?.length) return; // ainda não negociou; tenta no 'connected'
    const { height } = sender.track.getSettings();
    Object.assign(params.encodings[0], sendPlan({ viewers: peers.size, quality: q(), height }));
    params.degradationPreference = q().degrade;
    await sender.setParameters(params).catch(() => {});
  }
  const retuneAll = () => { for (const pc of peers.values()) tuneSender(pc); };

  // "Ao vivo · 3 assistindo": quem está no navegador (P2P) + no Discord (relay).
  function showLive() {
    if (!roomCode || $('#net-pill').dataset.state !== 'live') return;
    const n = peers.size + discordViewers;
    setNet('live', n ? `ao vivo · ${n} assistindo` : 'ao vivo');
  }

  // Lista por chave (viewerId): só entra/sai quem mudou, e o AutoAnimate
  // anima isso. Refazer a lista inteira animava todo mundo a cada evento.
  liveList(listEl);
  function renderViewers() {
    showLive();
    if (countEl.textContent !== String(peers.size)) bump(countEl);
    countEl.textContent = String(peers.size);
    const want = new Set(peers.keys());
    for (const li of [...listEl.children]) {
      if (!want.has(li.dataset.id)) li.remove();
    }
    if (!peers.size) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.dataset.id = '';
      li.textContent = 'Esperando alguém entrar…';
      listEl.append(li);
      return;
    }
    const have = new Set([...listEl.children].map((li) => li.dataset.id));
    for (const id of peers.keys()) {
      if (have.has(id)) continue;
      const name = names.get(id) || 'Anônimo';
      const li = document.createElement('li');
      li.dataset.id = id;
      li.append(avatarOf({ name }), document.createTextNode(name));
      listEl.append(li);
    }
  }

  function dropPeer(viewerId) {
    clearTimeout(iceTimers.get(viewerId));
    iceTimers.delete(viewerId);
    restarts.delete(viewerId);
    peers.get(viewerId)?.close();
    if (peers.delete(viewerId)) retuneAll(); // sobrou upload pros outros
  }

  async function offerTo(viewerId) {
    dropPeer(viewerId); // oferta nova sempre começa de uma conexão limpa
    const pc = new RTCPeerConnection({ iceServers: iceNow(), bundlePolicy: 'max-bundle' });
    // Candidatos que chegarem antes do setRemoteDescription ficam aqui:
    // addIceCandidate rejeita sem descrição remota, e o onmessage é async.
    pc.pendingIce = [];
    peers.set(viewerId, pc);
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => {
      if (e.candidate) sig({ type: 'ice-candidate', viewerId, candidate: e.candidate });
    };
    pc.onconnectionstatechange = () => {
      if (peers.get(viewerId) !== pc) return;
      const st = pc.connectionState;
      clearTimeout(iceTimers.get(viewerId));
      if (st === 'connected') { restarts.delete(viewerId); tuneSender(pc); }
      else if (st === 'disconnected') iceTimers.set(viewerId, setTimeout(() => restartIce(viewerId), ICE_GRACE_MS));
      else if (st === 'failed') restartIce(viewerId);
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    sig({ type: 'offer', viewerId, sdp: pc.localDescription, fresh: true });
    retuneAll(); // um espectador a mais: redivide o upload
  }

  // Troca a rota da mídia sem derrubar a conexão (nem o vídeo do outro lado).
  // Três tentativas seguidas sem voltar: recomeça a conexão do zero.
  async function restartIce(viewerId) {
    const pc = peers.get(viewerId);
    if (!pc || !stream || pc.connectionState === 'connected') return;
    const n = (restarts.get(viewerId) || 0) + 1;
    if (n > 3) {
      toast(`Conexão com ${names.get(viewerId) || 'espectador'} instável — recomeçando.`, 'err');
      offerTo(viewerId).catch(() => {});
      return;
    }
    restarts.set(viewerId, n);
    if (pc.signalingState !== 'stable') {
      // Oferta anterior ficou sem resposta (sinalização caiu no meio).
      await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
    }
    try {
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);
      sig({ type: 'offer', viewerId, sdp: pc.localDescription });
    } catch { /* tenta de novo no próximo 'failed' */ }
  }

  // Volta pra sala depois de queda: quem já tem conexão P2P boa fica como
  // está; quem não tem (ou entrou enquanto estávamos fora) recebe oferta.
  async function syncPeer(viewerId, name) {
    if (name) names.set(viewerId, name);
    const pc = peers.get(viewerId);
    const ok = pc && pc.signalingState === 'stable' && !['failed', 'closed'].includes(pc.connectionState);
    if (!ok) await offerTo(viewerId);
  }

  function connect(resume = false) {
    clearTimeout(retryTimer);
    // URL inválida (campo apagado, ws:// faltando) faz o construtor lançar.
    try { ws = new WebSocket(serverEl.value); } catch {
      toast('Endereço do servidor inválido.', 'err', 5000);
      stop();
      return;
    }
    const sock = ws;
    if (!resume) setNet('wait', 'abrindo…');

    sock.onopen = () => {
      sock.send(JSON.stringify(resume
        ? { type: 'host-resume', roomCode, source: mode }
        : { type: 'host-create-room', source: mode, announce: (announcing = wantsAnnounce()) }));
      // Proxies (Railway incluso) matam WebSocket ocioso. Um ping leve segura.
      clearInterval(heartbeat);
      heartbeat = setInterval(() => sig({ type: 'ping' }), 20000);
    };

    sock.onmessage = async (ev) => {
      if (ws !== sock) return;
      const m = safeParse(ev.data);
      if (!m) return;
      switch (m.type) {
        case 'room-created':
          attempt = 0;
          roomCode = m.roomCode;
          links = m.links || { room: `/s/${roomCode}`, profile: null };
          $('#copy-profile').hidden = !links.profile;
          linkEl.value = roomUrl();
          copyLinkBtn.disabled = false;
          autoCopy();
          codeEl.textContent = roomCode;
          $('#room-tag').textContent = 'Sala ' + roomCode;
          relay.start({ stream, roomCode, relayKey: m.relayKey });
          showSendDiscord();
          setNet('live', 'ao vivo');
          showLive();
          chat.attach(sock);
          chat.push('', 'Sala aberta. Manda o link pra galera.', true);
          if (announcing) chat.push('', 'Avisando no Discord…', true);
          break;

        case 'discord-announced':
          if (!m.ok) toast(m.message || 'Não deu pra avisar no Discord agora.', 'err', 5000);
          else if (!m.already) toast(m.channel ? `Live avisada no #${m.channel} do Discord.` : 'Live avisada no Discord.', 'ok', 4000);
          break;

        case 'room-resumed':
          attempt = 0;
          links = m.links || links;
          relay.start({ stream, roomCode, relayKey: m.relayKey });
          showSendDiscord();
          setNet('live', 'ao vivo');
          showLive();
          chat.attach(sock);
          chat.push('', 'Conexão com o servidor voltou.', true);
          for (const v of m.viewers || []) await syncPeer(v.viewerId, v.name);
          renderViewers();
          break;

        case 'viewer-joined':
          names.set(m.viewerId, m.name || 'Anônimo');
          await offerTo(m.viewerId);
          renderViewers();
          chat.push('', `${m.name || 'Alguém'} entrou.`, true);
          break;

        case 'viewer-resumed':
          await syncPeer(m.viewerId, m.name);
          renderViewers();
          break;

        case 'restart-ice':
          restartIce(m.viewerId);
          break;

        case 'answer': {
          const pc = peers.get(m.viewerId);
          if (pc?.signalingState !== 'have-local-offer') break;
          await pc.setRemoteDescription(m.sdp).catch(() => {});
          for (const c of pc.pendingIce.splice(0)) await pc.addIceCandidate(c).catch(() => {});
          break;
        }

        case 'ice-candidate': {
          const pc = peers.get(m.viewerId);
          if (!pc || !m.candidate) break;
          if (pc.remoteDescription) await pc.addIceCandidate(m.candidate).catch(() => {});
          else pc.pendingIce.push(m.candidate);
          break;
        }

        case 'viewer-left': {
          dropPeer(m.viewerId);
          const who = names.get(m.viewerId);
          names.delete(m.viewerId);
          renderViewers();
          if (who) chat.push('', `${who} saiu.`, true);
          break;
        }

        case 'chat':
          chat.push(m.name, m.text);
          break;

        case 'error':
          toast(m.message, 'err', 5000);
          stop();
          break;
      }
    };

    // Caiu a sinalização: o vídeo P2P continua. Reconecta e retoma a mesma sala.
    sock.onclose = () => {
      if (ws !== sock || !stream) return;
      clearInterval(heartbeat);
      if (!roomCode) { toast('Não consegui abrir a sala. Tenta de novo.', 'err'); stop(); return; }
      if (attempt === 0) resumeUntil = Date.now() + RESUME_WINDOW;
      if (Date.now() > resumeUntil) {
        toast('Sem conexão com o servidor há muito tempo. Transmissão encerrada.', 'err', 6000);
        stop();
        return;
      }
      setNet('wait', 'reconectando…');
      retryTimer = setTimeout(() => connect(true), backoff(attempt++));
    };
  }

  async function start() {
    if (!account.me) { account.open('login', 'Entre pra transmitir'); return; }
    if (!navigator.mediaDevices) {
      toast('Seu navegador não permite captura aqui (precisa de HTTPS).', 'err', 6000);
      return;
    }
    // Celular (Android e iPhone) não captura a tela pelo navegador: a API
    // nem existe. Antes caía em "Não rolou capturar: undefined…".
    if (mode === 'screen' && !navigator.mediaDevices.getDisplayMedia) {
      toast('Este aparelho não deixa transmitir a tela pelo navegador. Use "Câmera" ou transmita de um computador.', 'err', 8000);
      return;
    }
    // Carrega enquanto a pessoa escolhe a tela, pra sala abrir na hora.
    const ready = Promise.all([loadIce(), account.refreshDiscord()]);
    startBtn.disabled = true;
    let next;
    try {
      next = await capture();
    } catch (err) {
      toast(mediaError(err), 'err', 5000);
      return;
    } finally {
      startBtn.disabled = false;
    }
    stream = next;
    prefs.write('discord', discordOptEl.checked);

    hintTrack(stream.getVideoTracks()[0]);
    // Quando o usuário clica "parar de compartilhar" na barra do navegador.
    watchEnd(stream.getVideoTracks()[0]);
    video.srcObject = stream;
    applyMute();
    setup.hidden = true;
    live.hidden = false;
    document.body.classList.add('in-room');
    renderViewers();
    showSound();

    // Servidor lento não segura a sala: STUN já serve e o resto chega depois.
    await Promise.race([ready, new Promise((r) => setTimeout(r, 1000))]);
    if (stream === next) connect(); // senão, encerrou nesse meio-tempo
  }

  /* ── som ── */

  // O botão vale pra tudo que sai daqui: navegador (P2P) e Discord (relay). O
  // ícone diz o que está no ar: alto-falante é o som da tela, microfone é você.
  function applyMute() {
    for (const t of stream?.getAudioTracks() ?? []) t.enabled = !muted;
    relay.setMuted(muted);
    const cam = mode === 'camera';
    const what = cam ? 'microfone' : 'som da live';
    micBtn.hidden = !stream?.getAudioTracks().length;
    micBtn.setAttribute('aria-pressed', String(muted));
    micBtn.setAttribute('aria-label', `Mutar ${what}`);
    micBtn.title = `${muted ? 'Ligar' : 'Mutar'} ${what} (M)`;
    micBtn.querySelector('use').setAttribute('href', cam ? (muted ? '#i-micoff' : '#i-mic') : (muted ? '#i-vol-off' : '#i-vol'));
  }

  // Pediu som e a live saiu muda: avisa. O selo no vídeo é um botão que
  // resolve (manda o som do PC, sabendo que a voz da call vai junto).
  const noAudioBtn = $('#host-noaudio');
  function showSound() {
    const missing = mode === 'screen' && sound !== 'off' && !stream.getAudioTracks().length;
    noAudioBtn.hidden = !missing;
    if (!missing) return;
    noAudioBtn.textContent = sound === 'tab' ? 'Sem som. Mandar o som do PC?' : 'Sem som. Escolher de novo?';
    toast(audioMissingHint(sound, surfaceOf(stream)), 'err', 9000);
  }
  noAudioBtn.onclick = () => { setSound('system'); restartLive(); };

  function stop() {
    relay.stop();
    for (const id of [...peers.keys()]) dropPeer(id);
    names.clear();
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
    noAudioBtn.hidden = true;
    muted = false;
    clearInterval(heartbeat);
    clearTimeout(retryTimer);
    attempt = 0;
    sig({ type: 'leave' }); // saída de propósito: o servidor encerra na hora
    const sock = ws;
    ws = null;
    sock?.close();
    roomCode = '';
    links = { room: null, profile: null };
    $('#copy-profile').hidden = true;
    $('#send-discord').hidden = true;
    linkEl.value = '';
    copyLinkBtn.disabled = true;
    setup.hidden = false;
    live.hidden = true;
    document.body.classList.remove('in-room');
    codeEl.textContent = '------';
    discordViewers = 0;
    $('#room-tag').textContent = '';
    setNet('idle');
    chat.detach();
  }

  // "Parar de compartilhar" na barra do navegador encerra a live, mas só se
  // for a trilha que está no ar (a de antes de reiniciar/trocar não conta).
  function watchEnd(track) {
    track?.addEventListener('ended', () => {
      if (stream && stream.getVideoTracks()[0] === track) stop();
    });
  }

  // Põe uma captura nova no ar no lugar da atual. O som acompanha a fonte
  // (sair da câmera leva o microfone embora) e o mudo continua valendo.
  async function swapStream(next, { fresh = false } = {}) {
    const old = stream;
    // Trilha de som apareceu ou sumiu: precisa renegociar. Senão dá pra trocar
    // na conexão aberta, e quem assiste nem percebe o corte.
    const sameShape = !old.getAudioTracks().length === !next.getAudioTracks().length;
    stream = next;
    hintTrack(next.getVideoTracks()[0]);
    watchEnd(next.getVideoTracks()[0]);
    video.srcObject = next;
    applyMute();
    relay.setStream(next);
    for (const [id, pc] of [...peers]) {
      if (fresh || !sameShape) { await offerTo(id).catch(() => {}); continue; }
      for (const sender of pc.getSenders()) {
        const track = next.getTracks().find((t) => t.kind === sender.track?.kind);
        if (track) await sender.replaceTrack(track).catch(() => {});
      }
    }
    old.getTracks().forEach((t) => t.stop());
    retuneAll(); // câmera e tela têm tetos diferentes
    renderViewers();
  }

  /* Reiniciar a live: escolhe a tela (ou câmera) de novo e reconecta cada
     espectador do zero, com a sala, o código, o chat e o anúncio no Discord
     intactos. Resolve captura travada, som que não veio e conexão que ficou
     ruim. */
  async function restartLive() {
    if (!stream || restartBtn.disabled) return;
    restartBtn.disabled = true;
    spin(restartBtn.querySelector('svg'));
    try {
      const next = await capture();
      if (!stream) { next.getTracks().forEach((t) => t.stop()); return; } // encerrou escolhendo
      await swapStream(next, { fresh: true });
      chat.push('', 'Live reiniciada.', true);
      showSound();
    } catch (err) {
      toast(mediaError(err), 'err', 5000);
    } finally {
      restartBtn.disabled = false;
    }
  }

  // Troca a fonte (tela ↔ câmera) sem derrubar a sala.
  async function switchSource() {
    if (!stream || switchBtn.disabled) return;
    const nextMode = mode === 'screen' ? 'camera' : 'screen';
    if (nextMode === 'screen' && !canScreen) {
      toast('Este aparelho não deixa transmitir a tela pelo navegador.', 'err', 5000);
      return;
    }
    switchBtn.disabled = true;
    try {
      const next = await capture(nextMode);
      if (!stream) { next.getTracks().forEach((t) => t.stop()); return; }
      mode = nextMode;
      prefs.write('mode', mode);
      updateModeUI();
      await swapStream(next);
      showSound();
    } catch (err) {
      toast(mediaError(err), 'err', 5000);
    } finally {
      switchBtn.disabled = false;
    }
  }

  // Amigo pediu pra entrar — só aceita/recusa se ainda estiver no ar. O
  // servidor é quem manda o código da sala pra ele, e só se você aceitar.
  social.on('incoming-request', ({ from }) => {
    if (!stream) { social.respond(from.id, false); return; }
    actionToast(`${from.name} (@${from.username}) quer entrar na sua sala.`, [
      { label: 'Aceitar', run: () => { social.respond(from.id, true); toast(`${from.name} foi liberado pra entrar!`, 'ok'); } },
      { label: 'Recusar', run: () => social.respond(from.id, false) },
    ], 20000, () => social.respond(from.id, false));
  });

  // Fechou a aba: avisa que foi de propósito (senão a sala espera 45s pela volta).
  addEventListener('pagehide', () => sig({ type: 'leave' }));

  startBtn.onclick = start;
  stopBtn.onclick = stop;
  restartBtn.onclick = restartLive;
  switchBtn.onclick = switchSource;
  fsBtn.onclick = () => fullscreen(video);

  micBtn.onclick = () => {
    if (!stream?.getAudioTracks().length) return;
    muted = !muted;
    applyMute();
    nudge(micBtn.querySelector('svg'));
  };

  /* ── convite ── */

  const roomUrl = () => location.origin + (links.room || `/s/${roomCode}`);
  linkEl.onclick = () => linkEl.select();
  copyLinkBtn.onclick = () => roomCode && copyFrom(copyLinkBtn, roomUrl(), linkEl);
  $('#copy-code').onclick = () => copyFrom($('#copy-code'), roomCode);
  // Link fixo /@usuario: só amigos conseguem pedir pra entrar por ele.
  $('#copy-profile').onclick = () => links.profile && copyFrom($('#copy-profile'), location.origin + links.profile);

  // A sala abriu: já deixa o link copiado. Se o navegador não deixar (o foco
  // foi pra outra janela), fica quieto: o botão está ali do lado.
  function autoCopy() {
    if (!document.hasFocus()) return;
    navigator.clipboard?.writeText(roomUrl()).then(() => showCopied(copyLinkBtn), () => {});
  }

  // Menu de compartilhar do sistema: útil no celular. No computador ele abria
  // uma janela do Windows antes de copiar, e era essa a demora do botão.
  const shareBtn = $('#share-link');
  shareBtn.hidden = !(navigator.share && matchMedia('(pointer: coarse)').matches);
  shareBtn.onclick = () => roomCode && navigator.share({ title: 'Blink', text: 'Entra na minha sala', url: roomUrl() }).catch(() => {});

  // "Mandar no Discord" só aparece se o Discord está conectado e o bot pode
  // postar — perguntado na hora, não na carga da página.
  async function showSendDiscord() {
    await account.refreshDiscord();
    if (!roomCode) return; // a live acabou enquanto perguntava
    $('#send-discord').hidden = !account.canAnnounce();
  }

  // Manda a live pro canal de lives do Discord (pelo bot, em seu nome).
  $('#send-discord').onclick = async () => {
    const btn = $('#send-discord');
    btn.disabled = true;
    try {
      const r = await fetch('/api/discord/announce', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Não deu pra mandar no Discord agora.');
      toast(j.already ? 'Essa live já está no Discord.' : `Live enviada pro #${j.channel} em ${j.guild}!`, 'ok', 4000);
    } catch (err) {
      toast(err.message, 'err', 5000);
    } finally {
      btn.disabled = false;
    }
  };

  return {
    isLive: () => !!stream,
    fs: () => fullscreen(video),
    mic: () => micBtn.onclick(),
    copyLink: () => copyLinkBtn.onclick(),
    switchSource: () => switchSource(),
    restart: () => restartLive(),
  };
})();

/* ── Modo espectador ───────────────────────────────────────── */

const viewer = (function () {
  const nameEl = $('#viewer-name');
  const serverEl = $('#viewer-server');
  const codeEl = $('#room-input');
  const joinBtn = $('#viewer-join');
  const leaveBtn = $('#viewer-leave');
  const setup = $('#viewer-setup');
  const live = $('#viewer-live');
  const video = $('#remote-video');
  const tuning = $('#tuning');

  let ws = null, pc = null, heartbeat = null, joined = false;

  serverEl.value = DEFAULT_WS;
  $('#viewer-name-field').hidden = !!account.me;
  nameEl.value = account.me?.name ?? prefs.read('name', '');

  codeEl.addEventListener('input', () => {
    codeEl.value = codeEl.value.toUpperCase().replace(/[^0-9A-F]/g, '');
  });
  codeEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });

  let viewerId = null, room = '', attempt = 0, resumeUntil = 0, retryTimer = null, iceTimer = null;
  let pendingIce = []; // candidatos que chegaram antes da oferta ser aplicada
  const sig = (msg) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg));

  /* Volume da transmissão, 0–200% (como o volume por pessoa do Discord).
     O slider é a única fonte da verdade; volume.js decide se o som sai pelo
     <video> (até 100%) ou por um ganho do Web Audio (reforço). Fica salvo. */
  const volEl = $('#viewer-volume');
  const muteBtn = $('#viewer-mute');
  const volVal = $('#viewer-vol-val');
  const volBox = $('#viewer-vol');
  const player = $('#viewer-player');
  let lastVol = 100; // pra onde o desmutar volta
  // Mudança de volume que não veio do slider (menu da janela flutuante do
  // Firefox, controle do sistema): o slider acompanha em vez de mentir.
  let expected = null;
  const vol = createVolume(video, {
    onApply: (v, plan) => {
      expected = { muted: plan.elementMuted };
      volEl.value = v;
      volEl.style.setProperty('--a', Math.min(v, 100) / 2 + '%');
      volEl.style.setProperty('--b', v / 2 + '%');
      volVal.textContent = v + '%';
      volVal.classList.toggle('boost', v > 100);
      const off = v === 0;
      const icon = '#' + volumeIcon(v);
      if (muteBtn.querySelector('use').getAttribute('href') !== icon) nudge(muteBtn.querySelector('svg'));
      muteBtn.querySelector('use').setAttribute('href', icon);
      muteBtn.setAttribute('aria-label', off ? 'Ativar som' : 'Mutar');
      muteBtn.title = off ? 'Ativar som (M)' : 'Mutar (M)';
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = off ? 'paused' : 'playing';
    },
  });
  window.__blinkVolume = vol; // diagnóstico (e os testes E2E)

  function setVolume(v, { save = true } = {}) {
    v = clampVolume(v);
    vol.set(v);
    volBox.classList.remove('blocked');
    if (v > 0) { $('#viewer-unmute').hidden = true; lastVol = v; }
    if (save) prefs.write('volume', v);
    // Mexer no volume é gesto do usuário: libera o som se o navegador barrou.
    if (v > 0 && video.paused && video.srcObject) video.play().catch(() => {});
  }
  const toggleMute = () => setVolume(vol.value === 0 ? (lastVol || 100) : 0);
  const nudgeVolume = (d) => setVolume(vol.value + d);

  volEl.addEventListener('input', () => setVolume(volEl.value));
  muteBtn.onclick = toggleMute;
  // Rodinha do mouse em cima do volume: ±5%, igual ao Discord.
  volBox.addEventListener('wheel', (e) => {
    e.preventDefault();
    nudgeVolume(e.deltaY < 0 ? 5 : -5);
  }, { passive: false });
  video.addEventListener('volumechange', () => {
    if (!expected || vol.plan.path === 'graph') return;
    if (video.muted && !expected.muted) setVolume(0);
    else if (!video.muted && expected.muted && vol.value === 0) setVolume(lastVol || 100);
  });
  setVolume(prefs.read('volume', 100), { save: false });

  // Som barrado pelo navegador (entrou pelo link, sem clicar em nada): botão
  // grande em cima do vídeo — o slider pulsando passava despercebido.
  $('#viewer-unmute').onclick = () => {
    setVolume(lastVol || 100);
    video.play().catch(() => {});
  };

  /* A live não tem pausa. O navegador pausa o <video> sozinho em alguns
     casos — fechar a janela flutuante, tecla de mídia, fone desconectado,
     trocar o vídeo de documento — e o som "sumia" com a imagem congelada.
     Volta a tocar; se o navegador pausar de novo em seguida (ex.: vídeo mudo
     fora da tela), desiste até a próxima ação da pessoa. */
  let resumes = [];
  function keepPlaying() {
    if (!joined || !video.srcObject || !video.paused || document.hidden) return;
    const now = Date.now();
    resumes = resumes.filter((t) => now - t < 5000);
    if (resumes.length >= 3) return;
    resumes.push(now);
    video.play().catch(() => {});
  }
  video.addEventListener('pause', () => setTimeout(keepPlaying, 150));
  video.addEventListener('leavepictureinpicture', () => setTimeout(keepPlaying, 150));
  document.addEventListener('visibilitychange', () => { resumes = []; keepPlaying(); vol.wake(); });
  // Qualquer toque religa o Web Audio que o sistema parou (reforço de volume).
  addEventListener('pointerdown', () => vol.wake(), true);

  // Teclas de mídia e botões da janela flutuante: "pausar" uma live = mutar.
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler('pause', () => { if (joined && vol.value > 0) toggleMute(); });
      ms.setActionHandler('play', () => { if (joined) { if (vol.value === 0) toggleMute(); video.play().catch(() => {}); } });
    } catch { /* ação não suportada */ }
  }

  /* Barra de controles por cima do vídeo: some sozinha depois de 2,5 s sem
     mexer o mouse, volta com qualquer movimento ou foco. */
  let idleTimer = null;
  function wakeControls() {
    player.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!player.matches(':focus-within') && !video.hidden) player.classList.add('idle');
    }, 2500);
  }
  for (const ev of ['pointermove', 'pointerdown', 'focusin']) player.addEventListener(ev, wakeControls);
  player.addEventListener('pointerleave', () => { if (!video.hidden) player.classList.add('idle'); });

  // A live chegou sem faixa de áudio: avisa que o problema não é aqui.
  function checkRemoteAudio() {
    const s = video.srcObject;
    $('#viewer-noaudio').hidden = !s || s.getAudioTracks().length > 0;
  }

  /* "Sintonizando…" com diagnóstico: diz o que está acontecendo em vez de
     girar pra sempre. Some quando o primeiro quadro chega. */
  const tuningMsg = tuning.querySelector('p');
  let tuningTimers = [];
  function setTuning(text) { tuningMsg.textContent = text; }
  function clearTuning() { tuningTimers.forEach(clearTimeout); tuningTimers = []; }

  function watchTuning(conn) {
    clearTuning();
    setTuning('Conectando direto no transmissor…');
    tuningTimers.push(
      setTimeout(() => { if (pc === conn && video.hidden) setTuning('Ainda conectando… testando outra rota.'); }, 6000),
      setTimeout(() => {
        if (pc !== conn || !video.hidden) return;
        setTuning(iceCache?.turn
          ? 'A conexão está difícil. Se não abrir, saia e entre de novo.'
          : 'Sua rede (ou a de quem transmite) está bloqueando a conexão direta. Wi-Fi costuma resolver; 4G costuma bloquear.');
        setNet('wait', 'sem rota');
      }, 15000),
    );
  }

  function revealVideo() {
    clearTuning();
    tuning.hidden = true;
    video.hidden = false;
    video.classList.remove('stage-in');
    void video.offsetWidth; // reinicia a animação de entrada
    video.classList.add('stage-in');
    checkRemoteAudio();
    if (video.srcObject) video.srcObject.onaddtrack = () => { checkRemoteAudio(); vol.streamChanged(); };
    wakeControls();
    const badge = $('#viewer-badge');
    badge.hidden = false;
    pop(badge);
    if (pc?.connectionState === 'connected') setNet('live', 'ao vivo');
  }

  // Som automático só depois de um gesto do usuário (clicar em "Entrar"
  // normalmente basta). Se o navegador barrar mesmo assim, toca mudo em vez
  // de tela preta, e o slider pulsa: arrastar já devolve o som.
  function play() {
    video.play().catch(() => {
      const wanted = lastVol;
      setVolume(0, { save: false });
      lastVol = wanted;
      volBox.classList.add('blocked');
      $('#viewer-unmute').hidden = false;
      pop($('#viewer-unmute'));
      video.play().catch(() => {});
    });
  }

  function setupPeer() {
    pc?.close();
    clearTimeout(iceTimer);
    pendingIce = [];
    const conn = new RTCPeerConnection({ iceServers: iceNow(), bundlePolicy: 'max-bundle' });
    pc = conn;
    // ontrack dispara na NEGOCIAÇÃO, antes de existir conexão. Mostrar o
    // <video> aqui era a tela preta: se a rota P2P falhasse, ficava um
    // retângulo preto com "ao vivo" em cima. O vídeo só aparece no 1º quadro.
    conn.ontrack = (e) => {
      if (video.srcObject === e.streams[0]) { vol.streamChanged(); return; }
      video.srcObject = e.streams[0];
      vol.streamChanged();
      setMediaSession();
      video.onloadeddata = revealVideo;
      play();
      watchTuning(conn);
    };
    conn.onicecandidate = (e) => {
      if (e.candidate) sig({ type: 'ice-candidate', candidate: e.candidate });
    };
    // Mídia oscilou: espera um pouco (costuma voltar sozinha) e, se não
    // voltar, pede pro host trocar a rota (ICE restart). O vídeo congela
    // no último frame em vez de a sala fechar.
    conn.onconnectionstatechange = () => {
      if (pc !== conn) return;
      clearTimeout(iceTimer);
      const st = conn.connectionState;
      if (st === 'connected') {
        setNet(video.hidden ? 'wait' : 'live', video.hidden ? 'recebendo…' : 'ao vivo');
        return;
      }
      if (st === 'disconnected' || st === 'failed') {
        setNet('wait', 'instável…');
        iceTimer = setTimeout(() => sig({ type: 'restart-ice' }), st === 'failed' ? 0 : ICE_GRACE_MS);
      }
    };
  }

  function showRoom() {
    setup.hidden = true;
    live.hidden = false;
    video.hidden = true;
    tuning.hidden = false;
    setTuning('Esperando o vídeo do transmissor…');
    document.body.classList.add('in-room');
    $('#room-tag').textContent = 'Sala ' + room;
  }

  function connect(resume = false) {
    clearTimeout(retryTimer);
    try { ws = new WebSocket(serverEl.value); } catch {
      toast('Endereço do servidor inválido.', 'err', 5000);
      if (joined) leave();
      else { joinBtn.disabled = false; setNet('idle'); }
      return;
    }
    const sock = ws;
    const name = nameEl.value.trim() || 'Anônimo';

    sock.onopen = () => {
      sock.send(JSON.stringify(resume
        ? { type: 'viewer-resume', roomCode: room, viewerId, name }
        : { type: 'viewer-join', roomCode: room, name }));
      clearInterval(heartbeat);
      heartbeat = setInterval(() => sig({ type: 'ping' }), 20000);
    };

    sock.onmessage = async (ev) => {
      if (ws !== sock) return;
      const m = safeParse(ev.data);
      if (!m) return;
      switch (m.type) {
        case 'joined':
          attempt = 0;
          viewerId = m.viewerId;
          chat.attach(sock);
          if (m.resumed) {
            chat.push('', 'Conexão com o servidor voltou.', true);
            if (pc?.connectionState === 'connected') setNet('live', 'ao vivo');
            break;
          }
          joined = true;
          joinBtn.disabled = false;
          showRoom();
          chat.push('', 'Você entrou na sala.', true);
          break;

        case 'offer':
          // Oferta nova (fresh) = conexão do zero. Senão é ICE restart na
          // conexão atual: o vídeo segue tocando enquanto a rota troca.
          if (m.fresh || !pc || pc.connectionState === 'closed') setupPeer();
          try {
            await pc.setRemoteDescription(m.sdp);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sig({ type: 'answer', sdp: pc.localDescription });
            for (const c of pendingIce.splice(0)) await pc.addIceCandidate(c).catch(() => {});
          } catch {
            sig({ type: 'restart-ice' });
          }
          break;

        case 'ice-candidate':
          if (!m.candidate) break;
          // Perder candidato não dá erro visível: só sobra menos caminho.
          if (pc?.remoteDescription) await pc.addIceCandidate(m.candidate).catch(() => {});
          else pendingIce.push(m.candidate);
          break;

        case 'chat':
          chat.push(m.name, m.text);
          break;

        case 'host-left':
          toast('O transmissor encerrou a sala.', 'err');
          leave();
          break;

        case 'resume-failed':
          if (m.retry) sock.close(); // onclose agenda a próxima tentativa
          else { toast('Não deu pra voltar pra sala.', 'err'); leave(); }
          break;

        case 'error':
          toast(m.message, 'err', 5000);
          if (joined) { leave(); break; }
          joinBtn.disabled = false;
          setNet('idle');
          ws = null;
          sock.close();
          break;
      }
    };

    // Caiu a sinalização: o vídeo P2P continua. Reconecta e retoma a mesma sala.
    sock.onclose = () => {
      if (ws !== sock) return;
      clearInterval(heartbeat);
      if (!joined) {
        joinBtn.disabled = false;
        setNet('idle');
        toast('Não consegui falar com o servidor.', 'err');
        return;
      }
      if (attempt === 0) resumeUntil = Date.now() + RESUME_WINDOW;
      if (Date.now() > resumeUntil) {
        toast('Sem conexão com o servidor há muito tempo. Saí da sala.', 'err', 6000);
        leave();
        return;
      }
      if (pc?.connectionState !== 'connected') setNet('wait', 'reconectando…');
      retryTimer = setTimeout(() => connect(true), backoff(attempt++));
    };
  }

  async function join() {
    const code = codeEl.value.trim().toUpperCase();
    if (code.length !== 6) { toast('O código tem 6 caracteres.', 'err'); codeEl.focus(); return; }

    // Convite de amigo chama join() direto, sem passar pelo botão: sem isso
    // ws, pc e o heartbeat da sessão anterior ficavam pendurados.
    if (ws || joined) leave();

    if (!account.me) prefs.write('name', nameEl.value.trim());
    joinBtn.disabled = true;
    setNet('wait', 'conectando…');
    room = code;
    viewerId = null;
    attempt = 0;
    await loadIce(code); // ICE pronto antes da oferta chegar
    connect(false);
  }

  function leave() {
    joined = false;
    sig({ type: 'leave' }); // saída de propósito: o host fecha a conexão na hora
    clearTimeout(iceTimer);
    clearTimeout(retryTimer);
    pc?.close(); pc = null;
    pendingIce = [];
    clearInterval(heartbeat);
    const sock = ws;
    ws = null;
    sock?.close();
    viewerId = null;
    attempt = 0;
    closePip();
    setVolume(prefs.read('volume', 100), { save: false }); // desfaz o mudo forçado do autoplay
    $('#viewer-unmute').hidden = true;
    $('#viewer-noaudio').hidden = true;
    clearTuning();
    video.onloadeddata = null;
    video.srcObject = null;
    video.hidden = true;
    $('#viewer-badge').hidden = true;
    setup.hidden = false;
    live.hidden = true;
    document.body.classList.remove('in-room');
    $('#room-tag').textContent = '';
    setNet('idle');
    chat.detach();
  }

  // Chamado quando um amigo aceita seu pedido de entrada: preenche o
  // código que só ele revelou e entra direto, sem o usuário digitar nada.
  function requestedJoin(code) {
    tabs.go('viewer');
    codeEl.value = code;
    join();
  }

  addEventListener('pagehide', () => sig({ type: 'leave' }));

  joinBtn.onclick = join;
  leaveBtn.onclick = leave;
  // Tela cheia do player inteiro: volume e botões continuam na tela.
  // (iPhone só deixa o <video> sozinho em tela cheia: fullscreen() cai nele.)
  const fsPlayer = () => fullscreen(player.requestFullscreen || player.webkitRequestFullscreen ? player : video);
  $('#viewer-fs').onclick = fsPlayer;

  function setMediaSession() {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: `Sala ${room} · ao vivo`, artist: 'Blink',
      artwork: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
    });
  }

  /* Janela flutuante. Com Document Picture-in-Picture (Chrome/Edge 116+,
     Firefox 151+ no computador) o player inteiro vai pra janela, com
     volume e botões; o PiP comum do <video> não tem volume nenhum, e era
     ali que o som "bugava". Sem a API, cai no PiP comum. */
  let pipWin = null;
  const pipHome = document.createElement('div');
  pipHome.className = 'pip-placeholder';
  pipHome.textContent = 'A live está na janela flutuante.';

  function closePip() {
    if (pipWin) { pipWin.close(); return; } // o pagehide da janela devolve o player
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
  }

  async function openDocPip() {
    pipWin = await window.documentPictureInPicture.requestWindow({ width: 480, height: 270 });
    const css = pipWin.document.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('styles.css', location.href).href;
    pipWin.document.head.append(css);
    pipWin.document.body.classList.add('pip-doc');
    player.replaceWith(pipHome);
    pipWin.document.body.append(player);
    video.play().catch(() => {}); // trocar de documento pausa o <video>
    pipWin.addEventListener('pagehide', () => {
      pipWin = null;
      pipHome.replaceWith(player);
      player.classList.remove('idle');
      setTimeout(keepPlaying, 100);
    }, { once: true });
  }

  $('#viewer-pip').onclick = async () => {
    try {
      if (pipWin || document.pictureInPictureElement) { closePip(); return; }
      if ('documentPictureInPicture' in window) { await openDocPip(); return; }
      if (document.pictureInPictureEnabled) { await video.requestPictureInPicture(); return; }
      toast('Janela flutuante não suportada neste navegador.', 'err');
    } catch { toast('Não deu pra abrir a janela flutuante.', 'err'); }
  };

  // Recarregar: sai e entra de novo na mesma sala, com conexão nova. Resolve
  // imagem congelada ou som que sumiu sem a pessoa ter de achar o código.
  async function reload() {
    if (!joined) return;
    const code = room;
    spin($('#viewer-reload svg'));
    toast('Recarregando a live…');
    leave();
    codeEl.value = code;
    await join();
  }
  $('#viewer-reload').onclick = reload;

  // Link de convite: ?sala=A1B2C3 já abre na aba certa, preenchida.
  const invited = new URLSearchParams(location.search).get('sala');
  if (invited) {
    codeEl.value = invited.toUpperCase().slice(0, 6);
    tabs.go('viewer');
    setTimeout(() => nameEl.value ? joinBtn.focus() : nameEl.focus(), 300);
  }

  return { isLive: () => joined, fs: fsPlayer, toggleMute, nudgeVolume, reload, requestedJoin };
})();

/* Resposta do amigo a um "pedir pra entrar": aceito entra direto,
   recusado ou offline avisa por quê. */
social.on('join-response', ({ accept, roomCode, reason }) => {
  if (accept) {
    toast('Pedido aceito! Entrando...', 'ok');
    viewer.requestedJoin(roomCode);
  } else if (reason === 'offline') {
    toast('Esse amigo não está transmitindo agora.', 'err');
  } else {
    toast('Seu pedido foi recusado.', 'err');
  }
});

/* ── Amigos ────────────────────────────────────────────────── */

const friends = (function () {
  const listEl = $('#friend-list');
  const countEl = $('#friend-n');
  const reqBox = $('#requests');
  const reqList = $('#request-list');
  const reqCount = $('#request-n');
  const addForm = $('#friend-add');
  const addInput = $('#friend-add-username');

  const guest = !account.me;
  $('#friends-guest').hidden = !guest;
  $('#friends-app').hidden = guest;
  if (guest) return { requestJoin() {}, refresh() {}, invite() {} };

  const me = account.me;
  const myLink = `${location.origin}/@${me.username}`;
  $('#my-link').value = myLink;
  $('#my-link-copy').onclick = () => copyFrom($('#my-link-copy'), myLink, $('#my-link'));
  $('#my-link').onclick = () => $('#my-link').select();

  let data = { friends: [], incoming: [], outgoing: [] };
  const status = new Map(); // userId → 'live' | 'online' | 'offline'

  const ERR = {
    not_found: 'Não achei ninguém com esse usuário.',
    self: 'Esse é você!',
    already_friends: 'Vocês já são amigos.',
    already_requested: 'Pedido já enviado. Falta a outra pessoa aceitar.',
    username_required: 'Digita o usuário.',
  };

  async function api(method, url, body) {
    const r = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(ERR[j.error] || 'Algo deu errado. Tenta de novo.');
    return j;
  }

  async function refresh() {
    try {
      data = await api('GET', '/api/friends');
      for (const f of data.friends) status.set(f.id, f.status);
      render();
    } catch { /* offline — mantém a lista anterior */ }
  }

  function requestJoin(userId, name) {
    social.requestJoin(userId);
    toast(`Pedido enviado pra ${name}. Esperando resposta…`);
  }

  function row(user, extra = []) {
    const li = document.createElement('li');
    li.className = 'friend-row';
    const name = document.createElement('span');
    name.className = 'friend-name';
    name.textContent = user.name;
    const sub = document.createElement('span');
    sub.className = 'friend-sub';
    sub.textContent = '@' + user.username;
    name.append(sub);
    li.append(avatarOf(user), name, ...extra);
    return li;
  }

  function button(label, cls, fn) {
    const b = document.createElement('button');
    b.className = 'btn btn-sm ' + cls;
    b.textContent = label;
    b.onclick = async () => {
      b.disabled = true;
      try { await fn(b); } catch (err) { toast(err.message, 'err'); b.disabled = false; }
    };
    return b;
  }

  // Mexe só nas linhas que mudaram (a chave diz se é a mesma): refazer a
  // lista a cada "fulano ficou online" tirava o foco de quem ia clicar.
  // `rows`: [[chave, () => <li>]]. Sem AutoAnimate: ele devolve à lista a
  // linha removida, pra animar a saída, e duas mudanças seguidas de status
  // deixavam a antiga no lugar da nova.
  function sync(ul, rows) {
    const have = new Map([...ul.children].map((li) => [li.dataset.key, li]));
    const want = new Set(rows.map(([key]) => key));
    for (const [key, li] of have) if (!want.has(key)) li.remove();
    rows.forEach(([key, make], i) => {
      const li = have.get(key) ?? make();
      li.dataset.key = key;
      if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] ?? null);
    });
  }
  const answer = (what, requestId) => api('POST', `/api/friends/${what}`, { requestId }).then(refresh);

  function joinButton(f) {
    return button('Pedir pra entrar', 'btn-live', (b) => {
      requestJoin(f.id, f.name);
      b.textContent = 'Pedido enviado…';
      setTimeout(() => { b.disabled = false; b.textContent = 'Pedir pra entrar'; }, 20000);
    });
  }

  // Remover pede confirmação no próprio botão, sem janela: o primeiro clique
  // pergunta, o segundo (em até 4 s) remove.
  function removeButton(f) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'iconbtn friend-rm';
    const rest = () => {
      b.classList.remove('sure');
      b.innerHTML = '<svg class="ic"><use href="#i-close"/></svg>';
      b.setAttribute('aria-label', `Remover ${f.name}`);
    };
    rest();
    b.onclick = async () => {
      if (!b.classList.contains('sure')) {
        b.classList.add('sure');
        b.textContent = 'Remover?';
        b.setAttribute('aria-label', `Confirmar: remover ${f.name}`);
        setTimeout(rest, 4000);
        return;
      }
      try { await api('DELETE', `/api/friends/${encodeURIComponent(f.id)}`); refresh(); }
      catch (err) { toast(err.message, 'err'); }
    };
    return b;
  }

  const LABEL = { live: 'Ao vivo', online: 'Online', offline: 'Offline' };

  function friendRow(f, st) {
    const li = row(f, [...(st === 'live' ? [joinButton(f)] : []), removeButton(f)]);
    li.dataset.status = st;
    const dot = document.createElement('span');
    dot.className = 'friend-dot';
    dot.dataset.status = st;
    dot.title = LABEL[st];
    li.querySelector('.avatar').after(dot);
    return li;
  }

  function render() {
    // Pedidos
    reqBox.hidden = !(data.incoming.length + data.outgoing.length);
    reqCount.textContent = String(data.incoming.length);
    sync(reqList, [
      ...data.incoming.map((r) => ['in:' + r.requestId, () => row(r.user, [
        button('Aceitar', 'btn-primary', () => answer('accept', r.requestId)),
        button('Recusar', 'btn-quiet', () => answer('decline', r.requestId)),
      ])]),
      ...data.outgoing.map((r) => ['out:' + r.requestId, () => row(r.user, [
        button('Cancelar pedido', 'btn-quiet', () => answer('decline', r.requestId)),
      ])]),
    ]);

    // Amigos — ao vivo primeiro, depois online, depois o resto
    const order = { live: 0, online: 1, offline: 2 };
    const of = (f) => status.get(f.id) || 'offline';
    const list = [...data.friends].sort((a, b) => order[of(a)] - order[of(b)] || a.name.localeCompare(b.name));
    countEl.textContent = String(list.length);
    sync(listEl, list.length
      ? list.map((f) => [`${f.id}:${of(f)}`, () => friendRow(f, of(f))])
      : [['empty', () => {
        const li = document.createElement('li');
        li.className = 'empty';
        li.textContent = 'Nenhum amigo ainda. Copie seu link aqui embaixo e mande pra alguém.';
        return li;
      }]]);
    renderNow(list.filter((f) => of(f) === 'live'), list.filter((f) => of(f) === 'online').length, list.length);
  }

  // Lado esquerdo da página: quem está no ar agora (o olho acompanha).
  function renderNow(live, online, total) {
    const [first] = live;
    $('#now-title').textContent = !first ? 'Ninguém ao vivo agora'
      : live.length === 1 ? `${first.name} está ao vivo` : `${live.length} amigos ao vivo`;
    $('#now-sub').textContent = first ? 'Peça pra entrar e assista daqui mesmo.'
      : online ? `${online} ${online === 1 ? 'amigo online' : 'amigos online'}. Abre uma sala e manda o link.`
      : total ? 'Seus amigos ligados nos avisos ficam sabendo quando você entrar no ar.'
      : 'Abre uma sala e manda o link pra quem quiser assistir.';
    const btn = $('#now-join');
    btn.hidden = !first;
    btn.textContent = live.length > 1 ? 'Ver quem está ao vivo' : 'Pedir pra entrar';
    btn.onclick = () => (live.length > 1 ? tabs.go('friends') : requestJoin(first.id, first.name));
    eye.set(first ? 'live' : online ? 'open' : 'sleepy');
  }

  // Amigos pelo Discord: o servidor junta quem está no mesmo servidor do bot.
  (function discordNote() {
    const d = account.discord;
    if (!d.enabled || !d.autoFriends) return;
    $('#friends-discord').hidden = false;
    $('#friends-discord-btn').hidden = d.linked;
    $('#friends-discord-text').textContent = d.linked
      ? 'Quem estiver no mesmo servidor do Discord e também conectar aparece aqui sozinho.'
      : 'Conecte seu Discord: quem estiver no mesmo servidor aparece aqui como amigo, sem pedido.';
    $('#friends-discord-btn').onclick = () => account.linkDiscord().catch((err) => toast(err.message, 'err', 5000));
  })();

  // Chegou pelo link /@fulano: um clique manda o pedido.
  function invite(user) {
    const card = $('#invite-card');
    const text = document.createElement('p');
    text.textContent = `${user.name} (@${user.username}) te chamou pro Blink.`;
    card.replaceChildren(avatarOf(user), text, button('Adicionar', 'btn-primary', async () => {
      await request(user.username);
      card.hidden = true;
    }));
    card.hidden = false;
    pop(card);
  }

  async function request(username) {
    const r = await api('POST', '/api/friends/request', { username });
    toast(r.result === 'accepted' ? `Você e ${r.user.name} agora são amigos!` : `Pedido enviado pra @${r.user.username}.`, 'ok');
    refresh();
  }

  addInput.addEventListener('input', () => {
    addInput.value = addInput.value.replace(/[^A-Za-z0-9_@]/g, '');
  });

  addForm.onsubmit = async (e) => {
    e.preventDefault();
    const username = addInput.value.trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) { toast('Usuário inválido: 3 a 20 letras, números ou _.', 'err'); addInput.focus(); return; }
    const btn = $('#friend-add-btn');
    btn.disabled = true;
    try {
      await request(username);
      addInput.value = '';
    } catch (err) {
      toast(err.message, 'err');
    }
    btn.disabled = false;
  };

  social.on('presence-snapshot', ({ friends: list }) => {
    for (const f of list) status.set(f.userId, f.status);
    render();
  });
  social.on('presence', ({ userId, status: st }) => { status.set(userId, st); render(); });
  social.on('friends-changed', refresh);
  social.on('discord-friends', ({ added }) => {
    toast(added === 1 ? 'Um amigo do seu servidor do Discord entrou na lista.' : `${added} amigos do seu servidor do Discord entraram na lista.`, 'ok', 5000);
  });
  social.on('friend-request', ({ from }) => {
    // Já está olhando a lista: o pedido aparece nela, sem aviso por cima.
    if (tabs.current() === 'friends' && !host.isLive() && !viewer.isLive()) return;
    const dismiss = actionToast(`${from.name} (@${from.username}) quer ser seu amigo.`, [
      { label: 'Ver pedido', run: () => tabs.go('friends') },
    ], 8000);
    $('#tab-friends').addEventListener('click', dismiss, { once: true });
  });
  social.on('friend-accepted', ({ by }) => toast(`${by.name} aceitou seu pedido!`, 'ok'));
  social.on('friend-went-live', ({ userId, name }) => {
    if (host.isLive() || viewer.isLive()) { toast(`${name} entrou ao vivo.`); return; }
    actionToast(`${name} entrou ao vivo.`, [
      { label: 'Pedir pra entrar', run: () => requestJoin(userId, name) },
      { label: 'Depois', run: () => {} },
    ], 12000);
  });

  refresh();
  return { requestJoin, refresh, invite };
})();

/* ── Avisos push (app fechado) ─────────────────────────────── */

(async function pushNotifications() {
  const btn = $('#push-btn');
  const rowEl = btn.closest('.push-row');
  rowEl.hidden = true;
  if (!account.me || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;

  let key = null;
  try { key = (await fetch('/api/push/key').then((r) => r.json())).publicKey; } catch { /* sem push */ }
  if (!key) return;

  const toBytes = (b64) => {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  };
  const save = (sub) => fetch('/api/push/subscribe', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  const paint = () => {
    btn.textContent = sub ? 'Desligar avisos' : 'Ativar avisos';
    btn.classList.toggle('btn-primary', !sub);
    btn.classList.toggle('btn-quiet', !!sub);
  };
  if (sub) save(sub).catch(() => {}); // garante que está ligada à conta atual
  rowEl.hidden = false;
  paint();

  btn.onclick = async () => {
    btn.disabled = true;
    try {
      if (sub) {
        await fetch('/api/push/unsubscribe', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
        sub = null;
        toast('Avisos desligados neste aparelho.');
      } else {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') { toast('Sem permissão de notificação no navegador.', 'err'); return; }
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) });
        const r = await save(sub);
        if (!r.ok) throw new Error();
        toast('Pronto! Você vai ser avisado quando um amigo entrar ao vivo.', 'ok');
      }
    } catch {
      toast('Não consegui ativar os avisos aqui. No iPhone, instale o Blink na tela inicial primeiro.', 'err', 6000);
    } finally {
      btn.disabled = false;
      paint();
    }
  };
})();

/* ── Link /@usuario ────────────────────────────────────────── */

/* O servidor redireciona blink…/@fulano pra ?perfil=fulano. Se vocês são
   amigos e ele está ao vivo, já manda o pedido pra entrar. */
(async function profileLink() {
  const u = new URLSearchParams(location.search).get('perfil');
  if (!u) return;
  if (!account.me) {
    // Sem conta: diz quem chamou, na aba certa. O login só abre no clique.
    tabs.go('friends');
    $('#friends-guest-text').textContent = `@${u} te chamou pro Blink. Entre ou crie uma conta pra virarem amigos e assistir quando estiver ao vivo.`;
    return;
  }
  history.replaceState(null, '', location.pathname);
  if (u === account.me.username) { tabs.go('friends'); return; }

  const r = await fetch(`/api/users/${encodeURIComponent(u)}`, { credentials: 'same-origin' });
  if (!r.ok) { toast(`Não achei @${u}.`, 'err'); return; }
  const { user, friendship, status } = await r.json();
  tabs.go('friends');

  if (friendship?.status === 'accepted') {
    if (status === 'live') friends.requestJoin(user.id, user.name);
    else toast(`${user.name} não está ao vivo agora.`);
  } else if (friendship?.status === 'pending') {
    toast(friendship.outgoing ? `Seu pedido pra @${u} ainda está pendente.` : `@${u} te mandou um pedido: aceite aí embaixo.`);
  } else {
    friends.invite(user);
  }
})();

/* ── Atalhos do app instalado (?aba=host|viewer) ───────────── */

(function deepLinkTab() {
  const p = new URLSearchParams(location.search);
  if (p.get('sala') || p.get('perfil')) return; // convite manda mais que atalho
  const aba = p.get('aba');
  if (aba === 'host' || aba === 'viewer' || aba === 'friends') tabs.go(aba);
})();

/* ── Atalhos de teclado ────────────────────────────────────── */

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target;
  if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;

  switch (e.key.toLowerCase()) {
    case 'f':
      if (host.isLive()) host.fs();
      else if (viewer.isLive()) viewer.fs();
      break;
    case 'm':
      if (host.isLive()) host.mic();
      else if (viewer.isLive()) viewer.toggleMute();
      break;
    case 's':
      if (host.isLive()) host.switchSource();
      break;
    case 'p':
      if (viewer.isLive()) $('#viewer-pip').click();
      break;
    case 'r':
      if (host.isLive()) host.restart();
      else if (viewer.isLive()) viewer.reload();
      break;
    case 'arrowup':
    case 'arrowdown':
      if (!viewer.isLive() || t instanceof HTMLButtonElement) return;
      e.preventDefault();
      viewer.nudgeVolume(e.key === 'ArrowUp' ? 5 : -5);
      break;
    case 'c':
      if (host.isLive()) host.copyLink();
      break;
  }
});
