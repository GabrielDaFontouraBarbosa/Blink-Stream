// Contorno do olho (public/eye.js). O módulo lê matchMedia ao carregar.

import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.matchMedia = () => ({ matches: true });
const { lidPath } = await import('../../public/eye.js');

// "M6 120C130 CIMA 350 CIMA 474 120C350 BAIXO 130 BAIXO 6 120Z"
function height(open) {
  const n = lidPath(open).match(/-?[\d.]+/g).map(Number);
  return n[9] - n[3];
}

test('quanto mais aberto, mais alto; os cantos nunca saem do lugar', () => {
  assert.ok(height(1) > height(0.5));
  assert.ok(height(0.5) > height(0));
  assert.ok(height(0) >= 0 && height(0) < 10, 'fechado é só um risco');
  for (const o of [0, 0.5, 1]) assert.match(lidPath(o), /^M6 120C.* 474 120C.* 6 120Z$/);
});
