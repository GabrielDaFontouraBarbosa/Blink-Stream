// Contraste (WCAG 2.2, 1.4.3 e 1.4.11) das cores do player da Activity, lidas
// do próprio HTML: trocar a cor sem olhar o contraste quebra este teste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../../public/discord/index.html', import.meta.url), 'utf8');
const cssVar = (name) => html.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1];

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('controle: a fórmula reproduz o 3,91:1 que reprovou a cor antiga', () => {
  assert.equal(contrast('#ffffff', '#e5484d').toFixed(2), '3.91');
  assert.equal(contrast('#ffffff', '#000000').toFixed(0), '21');
});

test('botões e selo "AO VIVO" da Activity: texto branco com 4,5:1 ou mais', () => {
  const live = cssVar('live');
  assert.ok(live, 'achou --live no HTML');
  assert.ok(contrast('#ffffff', live) >= 4.5, `branco sobre ${live}: ${contrast('#ffffff', live).toFixed(2)}:1`);
});

test('botão vermelho se destaca do fundo: 3:1 ou mais', () => {
  const live = cssVar('live');
  const bg = cssVar('bg');
  assert.ok(contrast(live, bg) >= 3, `${live} sobre ${bg}: ${contrast(live, bg).toFixed(2)}:1`);
});
