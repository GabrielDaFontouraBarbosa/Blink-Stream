/* ═══════════════════════════════════════════════════════════
   Blink — publicador do relay (Mini Blink / Discord)

   Dentro do Discord não existe WebRTC, então quem assiste por lá recebe
   o vídeo por WebSocket: aqui a tela é codificada com WebCodecs e os
   pedaços vão pro servidor (/relay/host), que repassa.

   Só codifica enquanto o servidor disser que tem alguém assistindo pelo
   Discord ("demand" > 0) — sem ninguém lá, custo zero.

   MediaStreamTrackProcessor continua entregando frames com a aba em
   segundo plano (o host está no jogo, não no Blink), ao contrário de
   requestAnimationFrame/timers, que o navegador congela. Sem ele (Firefox,
   Safari), o relógio dos quadros vem de um Worker (relay-tick.js), que o
   navegador não congela do mesmo jeito.
   ═══════════════════════════════════════════════════════════ */

import { downmixToStereo } from './audio-mix.js';

const MAX_W = 1280;
const MAX_H = 720;
const FPS = 30;
const VIDEO_BPS = 2_000_000;
const AUDIO_BPS = 96_000;
const KEY_EVERY_US = 2_000_000; // keyframe a cada 2s: quem entra no meio espera no máximo isso
const SOCKET_BACKLOG = 4 * 1024 * 1024;

export const KIND_VIDEO = 1;
export const KIND_AUDIO = 2;

// H.264 primeiro: decodifica em tudo, iPhone incluso. Depois VP8/VP9.
const VIDEO_CANDIDATES = [
  { codec: 'avc1.42E01F', avc: { format: 'annexb' } },
  { codec: 'vp8' },
  { codec: 'vp09.00.10.08' },
];

// AudioData multicanal → AudioData estéreo, mesmo timestamp.
function toStereo(data) {
  const planes = [];
  for (let ch = 0; ch < data.numberOfChannels; ch++) {
    const p = new Float32Array(data.numberOfFrames);
    data.copyTo(p, { planeIndex: ch, format: 'f32-planar' });
    planes.push(p);
  }
  const [L, R] = downmixToStereo(planes);
  const out = new Float32Array(L.length * 2);
  out.set(L, 0);
  out.set(R, L.length);
  return new AudioData({
    format: 'f32-planar',
    sampleRate: data.sampleRate,
    numberOfFrames: data.numberOfFrames,
    numberOfChannels: 2,
    timestamp: data.timestamp,
    data: out,
  });
}

const HAS_PROCESSOR = () => typeof MediaStreamTrackProcessor !== 'undefined';

// Chrome/Edge leem a track direto (MediaStreamTrackProcessor). Firefox e
// Safari não têm essa API na página (o Safari só em Worker): lá o vídeo sai
// de um <video> escondido (new VideoFrame(video)) e o áudio, de um
// AudioWorklet. O que falta mesmo é o VideoEncoder (WebCodecs).
export function relaySupported() {
  return typeof VideoEncoder !== 'undefined' &&
    (HAS_PROCESSOR() || typeof VideoFrame !== 'undefined');
}

/* Fontes de quadros/áudio: devolvem uma função next() que resolve com o
   próximo VideoFrame/AudioData, ou null quando a sessão acaba. */

function processorSource(track, s) {
  const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  s.readers.push(reader);
  return () => reader.read().then((r) => (r.done ? null : r.value));
}

function videoElementSource(track, s) {
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.srcObject = new MediaStream([track]);
  el.play().catch(() => {});
  const tick = new Worker(new URL('./relay-tick.js', import.meta.url));
  tick.postMessage({ fps: FPS });
  let wake = null;
  tick.onmessage = () => { const w = wake; wake = null; w?.(); };
  s.closers.push(() => { tick.terminate(); el.srcObject = null; wake?.(); });
  const t0 = performance.now();
  return async () => {
    while (s.alive) {
      await new Promise((r) => { wake = r; });
      if (!s.alive) break;
      if (el.readyState < 2 || !el.videoWidth) continue;
      try {
        return new VideoFrame(el, { timestamp: Math.round((performance.now() - t0) * 1000) });
      } catch { /* quadro ainda não disponível */ }
    }
    return null;
  };
}

async function workletAudioSource(track, s) {
  if (typeof AudioWorkletNode === 'undefined' || typeof AudioData === 'undefined') return null;
  const ctx = new AudioContext();
  s.closers.push(() => ctx.close().catch(() => {}));
  try {
    await ctx.audioWorklet.addModule(new URL('./relay-audio-worklet.js', import.meta.url));
    if (ctx.state !== 'running') await ctx.resume();
  } catch { return null; }
  if (ctx.state !== 'running') return null; // sem gesto (Safari): não dá
  const src = ctx.createMediaStreamSource(new MediaStream([track]));
  const node = new AudioWorkletNode(ctx, 'blink-capture');
  const sink = ctx.createGain();
  sink.gain.value = 0; // só pra manter o nó processando; nada sai na caixa
  src.connect(node).connect(sink).connect(ctx.destination);

  const queue = [];
  let wake = null;
  let samples = 0;
  node.port.onmessage = ({ data }) => {
    const { planes, sampleRate } = data;
    const frames = planes[0].length;
    const flat = new Float32Array(frames * planes.length);
    planes.forEach((p, i) => flat.set(p, i * frames));
    const audio = new AudioData({
      format: 'f32-planar', sampleRate, numberOfFrames: frames, numberOfChannels: planes.length,
      timestamp: Math.round((samples / sampleRate) * 1e6), data: flat,
    });
    samples += frames;
    if (queue.length > 50) queue.shift()?.close(); // encoder parado: não acumula
    queue.push(audio);
    const w = wake; wake = null; w?.();
  };
  s.closers.push(() => { node.port.onmessage = null; wake?.(); });
  return async () => {
    while (s.alive) {
      if (queue.length) return queue.shift();
      await new Promise((r) => { wake = r; });
    }
    return null;
  };
}

function fit(w, h) {
  const s = Math.min(1, MAX_W / w, MAX_H / h);
  const even = (n) => Math.max(2, Math.round((n * s) / 2) * 2);
  return { width: even(w), height: even(h) };
}

export function packet(kind, isKey, timestamp, chunk) {
  const buf = new Uint8Array(10 + chunk.byteLength);
  buf[0] = kind;
  buf[1] = isKey ? 1 : 0;
  new DataView(buf.buffer).setFloat64(2, timestamp);
  chunk.copyTo(buf.subarray(10));
  return buf;
}

async function pickVideoConfig(width, height) {
  for (const c of VIDEO_CANDIDATES) {
    const cfg = { ...c, width, height, bitrate: VIDEO_BPS, framerate: FPS, latencyMode: 'realtime' };
    try {
      const { supported } = await VideoEncoder.isConfigSupported(cfg);
      if (supported) return cfg;
    } catch { /* tenta o próximo */ }
  }
  return null;
}

export function createRelayPublisher({ onViewers = () => {}, log = () => {} } = {}) {
  let ws = null;
  let stream = null;
  let roomCode = '';
  let key = '';
  let stopped = true;
  let retry = 0;
  let retryTimer = null;
  let demand = 0;
  let session = null; // pipelines rodando agora
  let forceKey = false;
  let videoCfg = null;
  let audioCfg = null;
  const notes = new Map(); // trilha → aviso de "não consigo mandar" (reenviado ao reconectar)
  // Contadores por etapa (diagnóstico: onde a mídia para, se parar).
  const counters = { videoChunks: 0, audioFrames: 0, audioInputChannels: 0, audioDownmixed: 0, audioChunks: 0, audioDropped: 0, audioEncoderErrors: 0 };

  const open = () => ws && ws.readyState === WebSocket.OPEN;

  function send(data) {
    if (open()) ws.send(data);
  }

  function sendConfig() {
    send(JSON.stringify({ type: 'config', video: videoCfg, audio: audioCfg }));
  }

  // Avisa quem assiste pelo Discord que esta trilha não vai chegar, em vez
  // de deixar a pessoa esperando. reason: 'browser' | 'codec' | 'none'.
  function unsupported(track, reason) {
    const note = JSON.stringify({ type: 'unsupported', track, reason });
    notes.set(track, note);
    send(note);
    log(`relay: sem ${track === 'video' ? 'vídeo' : 'áudio'} pro Discord (${reason})`);
  }

  function connect() {
    clearTimeout(retryTimer);
    if (stopped) return;
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    const sock = new WebSocket(`${proto}${location.host}/relay/host?sala=${roomCode}&key=${encodeURIComponent(key)}`);
    sock.binaryType = 'arraybuffer';
    ws = sock;

    sock.onopen = () => {
      retry = 0;
      if (session) sendConfig();
      for (const note of notes.values()) sock.send(note);
    };
    sock.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'demand') setDemand(m.viewers | 0);
      if (m.type === 'keyframe') forceKey = true;
    };
    sock.onclose = () => {
      if (ws !== sock) return;
      ws = null;
      setDemand(0);
      if (stopped) return;
      // Sala pode estar se recuperando (queda/redeploy): tenta de novo, com calma.
      retryTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** retry++));
    };
  }

  function setDemand(n) {
    if (n !== demand) onViewers(n);
    demand = n;
    if (n > 0 && !session && stream) startPipelines();
    if (n === 0 && session) stopPipelines();
  }

  /* ── vídeo ─────────────────────────────────────────────── */

  async function runVideo(s, track) {
    const next = HAS_PROCESSOR() ? processorSource(track, s) : videoElementSource(track, s);
    let encoder = null;
    let dims = null;
    let lastTs = -Infinity;
    let lastKeyTs = -Infinity;
    let canvas = null;
    let ctx = null;

    try {
      while (s.alive) {
        const frame = await next();
        if (!frame || !s.alive) { frame?.close(); break; }

        // Limita o FPS (tela pode vir a 60).
        if (frame.timestamp - lastTs < 1e6 / FPS - 4000) { frame.close(); continue; }

        const want = fit(frame.displayWidth, frame.displayHeight);
        if (!encoder || want.width !== dims.width || want.height !== dims.height) {
          encoder?.close();
          const cfg = await pickVideoConfig(want.width, want.height);
          if (!cfg) { frame.close(); unsupported('video', 'codec'); break; }
          dims = want;
          encoder = new VideoEncoder({
            output: (chunk) => {
              if (open() && ws.bufferedAmount > SOCKET_BACKLOG && chunk.type !== 'key') { forceKey = true; return; }
              counters.videoChunks++;
              send(packet(KIND_VIDEO, chunk.type === 'key', chunk.timestamp, chunk));
            },
            error: (e) => log('relay: encoder', e.message),
          });
          s.closers.push(() => encoder.state !== 'closed' && encoder.close());
          encoder.configure(cfg);
          videoCfg = { codec: cfg.codec, width: dims.width, height: dims.height };
          sendConfig();
          forceKey = true;
          canvas = null;
        }

        // Codificador atrasado (CPU apertada): pula o frame em vez de acumular.
        if (encoder.encodeQueueSize > 2) { frame.close(); continue; }

        let out = frame;
        if (frame.displayWidth !== dims.width || frame.displayHeight !== dims.height) {
          if (!canvas) { canvas = new OffscreenCanvas(dims.width, dims.height); ctx = canvas.getContext('2d'); }
          ctx.drawImage(frame, 0, 0, dims.width, dims.height);
          out = new VideoFrame(canvas, { timestamp: frame.timestamp });
          frame.close();
        }

        const keyFrame = forceKey || out.timestamp - lastKeyTs >= KEY_EVERY_US;
        if (keyFrame) { forceKey = false; lastKeyTs = out.timestamp; }
        lastTs = out.timestamp;
        encoder.encode(out, { keyFrame });
        out.close();
      }
    } catch (e) {
      if (s.alive) log('relay: vídeo parou', e.message);
    }
  }

  /* ── áudio ─────────────────────────────────────────────── */

  async function runAudio(s, track) {
    if (typeof AudioEncoder === 'undefined') { unsupported('audio', 'codec'); return; }
    const next = HAS_PROCESSOR() ? processorSource(track, s) : await workletAudioSource(track, s);
    if (!next) { if (s.alive) unsupported('audio', 'browser'); return; }
    let encoder = null;

    try {
      while (s.alive) {
        const data = await next();
        if (!data || !s.alive) { data?.close(); break; }
        counters.audioFrames++;
        counters.audioInputChannels = data.numberOfChannels;
        if (!encoder) {
          const cfg = {
            codec: 'opus',
            sampleRate: data.sampleRate,
            numberOfChannels: Math.min(2, data.numberOfChannels),
            bitrate: AUDIO_BPS,
          };
          const { supported } = await AudioEncoder.isConfigSupported(cfg).catch(() => ({ supported: false }));
          if (!supported) { data.close(); unsupported('audio', 'codec'); break; }
          encoder = new AudioEncoder({
            output: (chunk) => {
              if (open() && ws.bufferedAmount > SOCKET_BACKLOG) { counters.audioDropped++; return; }
              counters.audioChunks++;
              send(packet(KIND_AUDIO, true, chunk.timestamp, chunk));
            },
            error: (e) => { counters.audioEncoderErrors++; log('relay: áudio', e.message); },
          });
          s.closers.push(() => encoder.state !== 'closed' && encoder.close());
          encoder.configure(cfg);
          audioCfg = { codec: 'opus', sampleRate: cfg.sampleRate, numberOfChannels: cfg.numberOfChannels };
          sendConfig();
        }
        // 5.1 e afins: mistura em estéreo antes do Opus (audio-mix.js).
        const input = data.numberOfChannels > 2 ? toStereo(data) : data;
        if (input !== data) { counters.audioDownmixed++; data.close(); }
        encoder.encode(input);
        input.close();
      }
    } catch (e) {
      if (s.alive) log('relay: áudio parou', e.message);
    }
  }

  /* ── ciclo de vida ─────────────────────────────────────── */

  function startPipelines() {
    if (!stream) return;
    notes.clear();
    // Navegador sem VideoEncoder (Safari antigo, Firefox < 130). Conecta
    // mesmo assim só pra avisar quem está no Discord.
    if (!relaySupported()) { unsupported('video', 'browser'); return; }
    const s = { alive: true, readers: [], closers: [], clones: [] };
    session = s;
    videoCfg = null;
    audioCfg = null;
    // Clones: parar o relay não pode parar a track que vai pro WebRTC.
    const v = stream.getVideoTracks()[0]?.clone();
    const a = stream.getAudioTracks()[0]?.clone();
    if (v) { s.clones.push(v); runVideo(s, v); }
    if (a) { s.clones.push(a); runAudio(s, a); } else unsupported('audio', 'none');
    log('relay: transmitindo pro Discord');
  }

  function stopPipelines() {
    const s = session;
    session = null;
    if (!s) return;
    s.alive = false;
    for (const r of s.readers) r.cancel().catch(() => {});
    for (const close of s.closers) { try { close(); } catch { /* já fechado */ } }
    for (const t of s.clones) t.stop();
  }

  return {
    supported: relaySupported,

    start(opts) {
      if (!opts?.relayKey || !opts?.roomCode) return false;
      stream = opts.stream;
      const same = !stopped && roomCode === opts.roomCode && key === opts.relayKey && ws;
      roomCode = opts.roomCode;
      key = opts.relayKey;
      stopped = false;
      if (!same) { ws?.close(); ws = null; retry = 0; connect(); }
      return relaySupported();
    },

    // Fonte trocada (tela ↔ câmera): recomeça a codificação com a track nova.
    setStream(next) {
      stream = next;
      if (session) { stopPipelines(); startPipelines(); }
    },

    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      stopPipelines();
      const sock = ws;
      ws = null;
      sock?.close();
      demand = 0;
    },

    get viewers() { return demand; },
    get stats() { return { ...counters, demand, audioCfg }; },
  };
}
