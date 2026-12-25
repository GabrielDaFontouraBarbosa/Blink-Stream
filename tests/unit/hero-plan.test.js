// Contas da cena 3D da capa (public/hero-plan.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frameWatch, isSoftwareGpu, particleCount, restAngle, spring, wants3d } from '../../public/hero-plan.js';

const TURN = Math.PI * 2;

test('quem pediu menos movimento ou economia de dados não baixa o 3D', () => {
  assert.equal(wants3d({ reducedMotion: false, saveData: false }), true);
  assert.equal(wants3d({ reducedMotion: true, saveData: false }), false);
  assert.equal(wants3d({ reducedMotion: false, saveData: true }), false);
});

test('celular tem menos partículas que computador, sempre dentro do limite', () => {
  assert.ok(particleCount(390) < particleCount(1366));
  assert.equal(particleCount(200), 180);
  assert.equal(particleCount(5000), 760);
});

test('a logo para sempre de frente', () => {
  assert.equal(restAngle(0.4), 0);
  assert.equal(restAngle(TURN - 0.4), TURN);
  assert.equal(restAngle(-TURN * 2 + 1), -TURN * 2);
});

test('mola chega no alvo e não explode depois de uma pausa longa', () => {
  const s = spring(-1.9, { stiffness: 34, damping: 7.5 });
  for (let i = 0; i < 300; i++) s.step(TURN, 1 / 60);
  assert.ok(Math.abs(s.value - TURN) < 0.01, `parou em ${s.value}`);
  s.step(0, 40);
  assert.ok(Math.abs(s.value) < TURN * 1.5);
});

test('só reclama da placa quando os quadros são lentos de verdade', () => {
  const run = (ms, n = 200) => { const slow = frameWatch(80); return Array.from({ length: n }, () => slow(ms)).some(Boolean); };
  assert.equal(run(16.7), false);
  assert.equal(run(40), true);
  assert.equal(run(900, 12), true, 'PC muito travado passou batido');
  // uma pausa isolada (aba voltou, outra coisa travou) não conta
  const slow = frameWatch(80);
  assert.equal(Array.from({ length: 200 }, (_, i) => slow(i === 50 ? 5000 : 16.7)).some(Boolean), false);
});

test('placa simulada pelo processador não conta como placa', () => {
  for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)))', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)', 'softpipe', '']) assert.equal(isSoftwareGpu(n), true, n);
  for (const n of ['ANGLE (Intel, Intel(R) HD Graphics 4600 Direct3D11)', 'Apple GPU', 'Adreno (TM) 640', 'Mali-G78']) assert.equal(isSoftwareGpu(n), false, n);
});
