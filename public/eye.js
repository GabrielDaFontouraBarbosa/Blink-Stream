/* ═══════════════════════════════════════════════════════════
   Blink — o olho da página inicial

   Não é enfeite: ele conta o estado. Sonolento quando ninguém está ao vivo,
   arregalado e rosa quando um amigo entra no ar, fechado enquanto você
   digita a senha. Fora isso, segue o mouse e pisca.

   Só se move quando está na tela: numa sala ele some e nada disso roda (a
   placa de vídeo é da live).
   ═══════════════════════════════════════════════════════════ */

import { springValue } from './vendor/motion.js';

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

const SHUT = 0;
const MOODS = { sleepy: 0.36, open: 0.84, live: 1 };
const REACH = { x: 84, y: 20 }; // até onde a íris anda, em unidades do desenho

// Contorno das pálpebras: 0 fechado, 1 arregalado. Cantos fixos. Como num
// olho de verdade, quem fecha é a de cima: ela desce até a curva da de baixo.
export function lidPath(open) {
  const up = 178 - 210 * open;
  const down = 182 + 70 * open;
  return `M6 120C130 ${up} 350 ${up} 474 120C350 ${down} 130 ${down} 6 120Z`;
}

const clamp = (v) => Math.max(-1, Math.min(1, v));

export function createEye(svg) {
  const lids = svg.querySelectorAll('[data-lids]');
  const iris = svg.querySelector('[data-iris]');
  let mood = 'open';
  let shut = false;

  const drawLids = (v) => { for (const p of lids) p.setAttribute('d', lidPath(v)); };
  const drawIris = () => iris.setAttribute('transform', `translate(${x.get()} ${y.get()})`);
  const lid = springValue(SHUT, { stiffness: 420, damping: 24 });
  const x = springValue(0, { stiffness: 140, damping: 18 });
  const y = springValue(0, { stiffness: 140, damping: 18 });
  lid.on('change', drawLids);
  x.on('change', drawIris);
  y.on('change', drawIris);

  const settle = () => {
    const to = shut ? SHUT : MOODS[mood];
    if (REDUCED) drawLids(to); else lid.set(to);
  };
  const onScreen = () => !document.hidden && svg.getClientRects().length > 0;

  function blink() {
    if (REDUCED || shut || !onScreen()) return;
    lid.set(SHUT);
    setTimeout(settle, 110);
  }

  function lookAt(px, py) {
    if (REDUCED || !onScreen()) return;
    const r = svg.getBoundingClientRect();
    x.set(clamp((px - r.left - r.width / 2) / (innerWidth / 2)) * REACH.x);
    y.set(clamp((py - r.top - r.height / 2) / (innerHeight / 2)) * REACH.y);
  }

  let frame = 0;
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; lookAt(e.clientX, e.clientY); });
  }, { passive: true });

  // Campo em foco: olha pra ele. Senha: fecha.
  document.addEventListener('focusin', ({ target }) => {
    const was = shut;
    shut = target instanceof HTMLInputElement && target.type === 'password';
    if (shut !== was) settle();
    if (target instanceof HTMLInputElement) {
      const r = target.getBoundingClientRect();
      lookAt(r.left + r.width / 2, r.top + r.height / 2);
    }
  });
  document.addEventListener('focusout', () => { if (shut) { shut = false; settle(); } });

  if (!REDUCED) {
    (function idle() {
      setTimeout(() => { blink(); idle(); }, 3500 + Math.random() * 5000);
    })();
  }

  return {
    blink,
    set(next) {
      mood = next;
      svg.dataset.mood = next;
      settle();
    },
  };
}
