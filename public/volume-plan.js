/* ═══════════════════════════════════════════════════════════
   Blink — regra do volume de quem assiste (sem DOM: testada em
   tests/unit/volume-plan.test.js)

   Slider de 0 a 200%, igual ao volume por pessoa do Discord.

   - Até 100%: o próprio <video> toca o som (video.volume). É o caminho que
     mais funciona: segue tocando em segundo plano, na janela flutuante e
     com o AudioContext parado.
   - Acima de 100% (reforço): o <video> fica mudo e o som passa por um
     ganho do Web Audio. Só se o AudioContext estiver rodando; parado
     (aba em segundo plano no iPhone, sem gesto), volta pro <video> a 100%
     em vez de ficar calado.
   - iPhone/iPad: video.volume não muda nada (só leitura no iOS). Lá todo
     volume entre 1 e 200% vai pelo ganho, quando ele roda.
   ═══════════════════════════════════════════════════════════ */

export const MAX_VOLUME = 200;

export function clampVolume(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_VOLUME, n));
}

// v: 0–200. graphRunning: o ganho do Web Audio está ligado e tocando.
// volumeWritable: o navegador obedece video.volume (falso no iOS).
// Devolve o que aplicar no <video> e no ganho.
export function volumePlan(v, { graphRunning = false, volumeWritable = true } = {}) {
  v = clampVolume(v);
  if (v === 0) return { elementMuted: true, elementVolume: 0, gain: 0, path: 'mute' };
  const viaGraph = graphRunning && (v > 100 || !volumeWritable);
  if (viaGraph) return { elementMuted: true, elementVolume: 1, gain: v / 100, path: 'graph' };
  return { elementMuted: false, elementVolume: Math.min(v, 100) / 100, gain: 0, path: 'element' };
}

// O reforço precisa do Web Audio: liga o grafo só quando ele faz diferença.
export function needsGraph(v, { volumeWritable = true } = {}) {
  v = clampVolume(v);
  return v > 100 || (!volumeWritable && v > 0);
}

// Ícone do botão (mesmos níveis do Discord: mudo, baixo, normal).
export function volumeIcon(v) {
  v = clampVolume(v);
  return v === 0 ? 'i-vol-off' : v < 50 ? 'i-vol-low' : 'i-vol';
}
