// Quanto mandar pra cada espectador (public/send-plan.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_KBPS, sendPlan, UPLOAD_BUDGET_KBPS } from '../../public/send-plan.js';

const MOTION = { fps: 60, degrade: 'maintain-framerate', maxKbps: 6000 };
const DETAIL = { fps: 30, degrade: 'maintain-resolution', maxKbps: 4000 };

test('um espectador recebe tudo', () => {
  assert.deepEqual(sendPlan({ viewers: 1, quality: MOTION, height: 1080 }),
    { maxBitrate: 6_000_000, maxFramerate: 60, scaleResolutionDownBy: 1 });
});

test('mais gente nunca pesa mais: quadros, tamanho e upload só caem', () => {
  let prev = sendPlan({ viewers: 1, quality: MOTION, height: 1080 });
  for (let viewers = 2; viewers <= 30; viewers++) {
    const p = sendPlan({ viewers, quality: MOTION, height: 1080 });
    assert.ok(p.maxFramerate <= prev.maxFramerate, `quadros com ${viewers}`);
    assert.ok(p.scaleResolutionDownBy >= prev.scaleResolutionDownBy, `tamanho com ${viewers}`);
    assert.ok(p.maxBitrate <= prev.maxBitrate && p.maxBitrate >= MIN_KBPS * 1000, `upload com ${viewers}`);
    if (p.maxBitrate > MIN_KBPS * 1000) assert.ok(p.maxBitrate * viewers <= UPLOAD_BUDGET_KBPS * 1000);
    prev = p;
  }
});

test('texto e código nunca perdem resolução; tela pequena não é esticada', () => {
  assert.equal(sendPlan({ viewers: 8, quality: DETAIL, height: 1080 }).scaleResolutionDownBy, 1);
  assert.equal(sendPlan({ viewers: 8, quality: MOTION, height: 480 }).scaleResolutionDownBy, 1);
  assert.equal(sendPlan({ viewers: 8, quality: MOTION, height: undefined }).scaleResolutionDownBy, 1);
});
