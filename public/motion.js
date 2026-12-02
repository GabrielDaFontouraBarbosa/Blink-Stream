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
