/* ═══════════════════════════════════════════════════════════
   Blink — que som vai junto com a tela
   (sem DOM: testado em tests/unit/capture-plan.test.js)

   O navegador não separa o som de cada programa: ou manda o de uma aba, ou
   o do PC inteiro, que leva junto a voz de quem está na call. E desde o
   Chrome 141 compartilhar uma JANELA manda, por padrão, o PC inteiro
   (windowAudio: "system"); "só a janela" ainda não existe no Chrome.
   https://developer.mozilla.org/docs/Web/API/MediaDevices/getDisplayMedia
   ═══════════════════════════════════════════════════════════ */

export const SOUNDS = ['tab', 'system', 'off'];

// Preferência salva. `legacy` é a caixinha antiga ("Mandar o áudio junto").
export function readSound(saved, legacy) {
  if (SOUNDS.includes(saved)) return saved;
  return legacy === false ? 'off' : 'tab';
}

// Opções do getDisplayMedia. Até 1080p (mais que isso só gasta upload) e som
// sem filtro de voz (cancelamento de eco e de ruído estragam música e jogo).
export function displayOptions({ sound, fps }) {
  const whole = sound === 'system' ? 'include' : 'exclude';
  return {
    video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { ideal: fps, max: fps } },
    audio: sound === 'off' ? false : { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    systemAudio: whole,
    windowAudio: sound === 'system' ? 'system' : 'exclude',
    surfaceSwitching: 'include',   // Chrome: trocar de aba sem parar a transmissão
    selfBrowserSurface: 'exclude', // não oferecer a própria aba do Blink (efeito espelho)
  };
}

// As opções acima são só pedido: o navegador pode ignorar. Com "só a aba",
// som vindo de janela ou tela é o do PC inteiro, e tem de ser descartado.
export function leaksCallAudio(sound, surface) {
  return sound === 'tab' && (surface === 'window' || surface === 'monitor');
}
