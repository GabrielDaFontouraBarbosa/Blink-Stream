/* ═══════════════════════════════════════════════════════════
   Blink — volume de quem assiste no navegador (0–200%)

   A regra (qual caminho toca o som) fica em volume-plan.js; aqui só se
   aplica: no <video> e, para o reforço acima de 100%, num GainNode.

   O <video> continua com a stream mesmo quando o som vai pelo Web Audio:
   no Chrome, áudio WebRTC remoto não chega ao Web Audio se a stream não
   estiver presa a um elemento de mídia (mudo serve).
   ═══════════════════════════════════════════════════════════ */

import { clampVolume, needsGraph, volumePlan } from './volume-plan.js';

// iOS ignora video.volume (só leitura). Testa num elemento à parte.
function volumeIsWritable() {
  const probe = document.createElement('video');
  try { probe.volume = 0.5; } catch { return false; }
  return Math.abs(probe.volume - 0.5) < 0.01;
}

export function createVolume(video, { onApply = () => {} } = {}) {
  const volumeWritable = volumeIsWritable();
  let value = 100;
  let ctx = null;
  let gain = null;
  let source = null;
  let sourceKey = ''; // stream + trilha de áudio ligadas ao ganho agora
  let plan = volumePlan(value, { volumeWritable });

  const graphRunning = () => !!(ctx && gain && source && ctx.state === 'running');

  function apply() {
    plan = volumePlan(value, { graphRunning: graphRunning(), volumeWritable });
    video.muted = plan.elementMuted;
    try { video.volume = plan.elementVolume; } catch { /* iOS: só leitura */ }
    if (gain && ctx) gain.gain.setTargetAtTime(plan.gain, ctx.currentTime, 0.02); // sem estalo
    onApply(value, plan);
  }

  // Liga a stream atual ao ganho (stream nova, trilha de áudio que chegou depois).
  function attachSource() {
    if (!ctx || !gain) return;
    const stream = video.srcObject;
    const track = stream?.getAudioTracks?.()[0];
    const key = track ? `${stream.id}:${track.id}` : '';
    if (key === sourceKey) return;
    try { source?.disconnect(); } catch { /* já solto */ }
    source = null;
    sourceKey = key;
    if (track) {
      try {
        source = ctx.createMediaStreamSource(stream);
        source.connect(gain);
      } catch { source = null; }
    }
  }

  // Só com gesto do usuário (o AudioContext nasce parado sem gesto).
  function ensureGraph() {
    if (!needsGraph(value, { volumeWritable })) return;
    if (!ctx) {
      try { ctx = new AudioContext({ latencyHint: 'playback' }); } catch { return; }
      // Parou (aba em segundo plano no iPhone, fone desconectado): o plano
      // volta pro <video> sozinho; voltou a rodar, reforço de novo.
      ctx.onstatechange = apply;
      gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);
    }
    attachSource();
    if (ctx.state !== 'running') ctx.resume().then(apply, () => {});
  }

  return {
    volumeWritable,
    get value() { return value; },
    get plan() { return plan; },
    set(v) {
      value = clampVolume(v);
      ensureGraph();
      apply();
    },
    // srcObject trocou ou ganhou trilha de áudio.
    streamChanged() {
      attachSource();
      apply();
    },
    // Toque na página: tenta religar o Web Audio parado.
    wake() {
      if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().then(apply, () => {});
    },
    // Testes E2E medem o sinal depois do ganho.
    get debug() { return { ctx, gain, running: graphRunning() }; },
  };
}
