/* ═══════════════════════════════════════════════════════════
   Blink — quanto mandar pra cada espectador
   (sem DOM: testado em tests/unit/send-plan.test.js)

   No P2P o navegador do host codifica a tela UMA VEZ POR ESPECTADOR. Três
   amigos em 1080p60 são três codificações de 1080p60 ao mesmo tempo: o PC
   engasga, o jogo cai de FPS e a live trava pra todo mundo.
   ═══════════════════════════════════════════════════════════ */

// Upload total que dá pra gastar, dividido entre os espectadores.
export const UPLOAD_BUDGET_KBPS = 12000;
export const MIN_KBPS = 500;

// Teto de quadros e de altura conforme a sala enche.
// TODO(human): estes degraus são um chute inicial. Ajuste pro seu grupo: em
// quantos espectadores cai a resolução, em quantos caem os quadros.
export function loadLimits(viewers) {
  if (viewers <= 1) return { fps: 60, height: 1080 };
  if (viewers === 2) return { fps: 60, height: 720 };
  return { fps: 30, height: 720 };
}

// `quality`: um dos perfis do app.js. `height`: altura real da trilha.
// Texto e código não perdem resolução (letra borrada é pior que menos quadros).
export function sendPlan({ viewers, quality, height }) {
  const n = Math.max(1, viewers);
  const limit = loadLimits(n);
  const keepSize = quality.degrade === 'maintain-resolution';
  return {
    maxBitrate: Math.max(MIN_KBPS, Math.min(quality.maxKbps, Math.floor(UPLOAD_BUDGET_KBPS / n))) * 1000,
    maxFramerate: Math.min(quality.fps, limit.fps),
    scaleResolutionDownBy: keepSize || !height ? 1 : Math.max(1, height / limit.height),
  };
}
