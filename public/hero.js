/* ═══════════════════════════════════════════════════════════
   Blink — a logo 3D e as partículas da página inicial (porta de entrada)

   Leve de propósito: a página abre com a logo em SVG, e a cena (three.js) só é
   baixada depois. Sem placa de vídeo, com "reduzir movimento" ou economia de
   dados, fica o SVG e nada mais acontece.
   ═══════════════════════════════════════════════════════════ */

import { isSoftwareGpu, wants3d } from './hero-plan.js';

// Pergunta o nome da placa antes de baixar o three.js.
function hasGpu() {
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return !isSoftwareGpu(name);
}

export function createHero(slot) {
  let mood = 'open';
  let scene = null;

  async function load() {
    try {
      if (!hasGpu()) return;
      const { createScene } = await import('./hero-scene.js');
      scene = createScene(slot, { onFail: () => { scene = null; } });
      scene?.set(mood);
    } catch (e) {
      console.info('logo 3D indisponível, fica a logo comum:', e.message);
    }
  }

  const ok = wants3d({
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    saveData: navigator.connection?.saveData === true,
  });
  // Depois da primeira pintura: a cena não atrasa a página.
  if (ok) (window.requestIdleCallback ?? ((f) => setTimeout(f, 300)))(load, { timeout: 1500 });

  return {
    // Volta completa com uma onda nas partículas ("deu certo").
    spin() { scene?.spin(); },
    // sleepy: ninguém no ar · open: normal · live: amigo ao vivo (rosa)
    set(next) {
      mood = next;
      slot.dataset.mood = next;
      scene?.set(next);
    },
  };
}
