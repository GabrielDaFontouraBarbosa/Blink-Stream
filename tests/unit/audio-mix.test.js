import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downmixToStereo } from '../../public/audio-mix.js';

const plane = (...v) => Float32Array.from(v);
const silent = (n) => new Float32Array(n);
const close = (a, b) => Math.abs(a - b) < 1e-6;

test('5.1 com voz só no centro: a voz sai igual nos dois lados, a 0,7071', () => {
  const voice = plane(0.5, -0.25, 0.1);
  const [L, R] = downmixToStereo([silent(3), silent(3), voice, silent(3), silent(3), silent(3)]);
  for (let i = 0; i < 3; i++) {
    assert.ok(close(L[i], voice[i] * Math.SQRT1_2), `L[${i}] = ${L[i]}`);
    assert.ok(close(R[i], voice[i] * Math.SQRT1_2), `R[${i}] = ${R[i]}`);
  }
});

test('5.1 com L e R diferentes: cada lado fica no seu canal', () => {
  const [L, R] = downmixToStereo([plane(0.3), plane(-0.6), silent(1), silent(1), silent(1), silent(1)]);
  assert.ok(close(L[0], 0.3));
  assert.ok(close(R[0], -0.6));
});

test('5.1: surround entra no lado dele e o subwoofer fica de fora', () => {
  const [L, R] = downmixToStereo([silent(1), silent(1), silent(1), plane(0.9), plane(0.4), silent(1)]);
  assert.ok(close(L[0], 0.4 * Math.SQRT1_2));
  assert.equal(R[0], 0);
});

test('5.1 com tudo no máximo: não passa de 1 (sem estourar)', () => {
  const full = () => plane(1, -1);
  const [L, R] = downmixToStereo([full(), full(), full(), full(), full(), full()]);
  assert.deepEqual([...L], [1, -1]);
  assert.deepEqual([...R], [1, -1]);
});

test('quadrifônico e layout desconhecido', () => {
  const [qL, qR] = downmixToStereo([plane(0.4), plane(0.2), plane(0.2), plane(0.6)]);
  assert.ok(close(qL[0], 0.3));
  assert.ok(close(qR[0], 0.4));
  const [dL, dR] = downmixToStereo([plane(0.1), plane(0.2), plane(0.3)]);
  assert.ok(close(dL[0], 0.1));
  assert.ok(close(dR[0], 0.2));
});
