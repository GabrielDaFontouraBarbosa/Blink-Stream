/* ═══════════════════════════════════════════════════════════
   Blink — movimento que precisa de JS (o resto é CSS, styles.css
   seção "Movimento"). Com "reduzir movimento" no sistema, nada liga.
   ═══════════════════════════════════════════════════════════ */

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Luz que segue o mouse dentro do painel. Só com mouse (no toque não há
// "passar por cima") e uma atualização por quadro.
export function spotlight(el) {
  if (REDUCED || !el || !matchMedia('(pointer: fine)').matches) return;
  let frame = 0;
  let x = 0;
  let y = 0;
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    x = e.clientX - r.left;
    y = e.clientY - r.top;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      el.style.setProperty('--mx', `${x}px`);
      el.style.setProperty('--my', `${y}px`);
    });
  });
  el.addEventListener('pointerenter', () => el.classList.add('lit'));
  el.addEventListener('pointerleave', () => el.classList.remove('lit'));
}

// Faz o elemento "pular" (contador que mudou). Reinicia a animação mesmo se
// chamar de novo no meio.
export function bump(el) {
  if (REDUCED || !el) return;
  el.classList.remove('bump');
  void el.offsetWidth;
  el.classList.add('bump');
}

/* ── Bibliotecas (public/vendor/, geradas por scripts/vendor/build.mjs) ──
   Motion: molas pela Web Animations API (a placa de vídeo anima, sem
   travar a página). AutoAnimate: lista que anima sozinha quando entra,
   sai ou muda de lugar um item. As duas respeitam "reduzir movimento". */

import { animate, spring } from './vendor/motion.js';
import { autoAnimate } from './vendor/auto-animate.js';

const SPRING = { type: spring, stiffness: 420, damping: 16 };

// Surge com mola (selo "ao vivo", botão de som).
export function pop(el) {
  if (REDUCED || !el) return;
  // `scale` (e não transform): não briga com o translate de quem centraliza.
  animate(el, { scale: [0.6, 1], opacity: [0, 1] }, SPRING);
}

// Pulinho curto em algo que mudou (ícone do volume).
export function nudge(el) {
  if (REDUCED || !el) return;
  animate(el, { scale: [1.22, 1] }, SPRING);
}

// Ícone de recarregar dando uma volta.
export function spin(el) {
  if (REDUCED || !el) return;
  animate(el, { rotate: ['0deg', '360deg'] }, { duration: 0.6, ease: [0.2, 0.7, 0.3, 1] });
}

// Lista viva: entra, sai e reorganiza com animação.
export function liveList(el) {
  if (!el) return;
  autoAnimate(el, { duration: 240, easing: 'cubic-bezier(.2,.7,.3,1)' });
}
