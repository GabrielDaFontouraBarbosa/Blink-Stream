import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampVolume, needsGraph, volumeIcon, volumePlan } from '../../public/volume-plan.js';

test('até 100%: o <video> toca, sem depender do Web Audio', () => {
  assert.deepEqual(volumePlan(70, { graphRunning: true }), { elementMuted: false, elementVolume: 0.7, gain: 0, path: 'element' });
  assert.deepEqual(volumePlan(100), { elementMuted: false, elementVolume: 1, gain: 0, path: 'element' });
});

test('reforço acima de 100%: <video> mudo e o ganho leva o som', () => {
  assert.deepEqual(volumePlan(150, { graphRunning: true }), { elementMuted: true, elementVolume: 1, gain: 1.5, path: 'graph' });
});

test('reforço com o AudioContext parado: cai pro <video> a 100% em vez de silêncio', () => {
  const p = volumePlan(180, { graphRunning: false });
  assert.equal(p.elementMuted, false, 'não pode ficar calado');
  assert.equal(p.elementVolume, 1);
  assert.equal(p.path, 'element');
});

test('iPhone (video.volume só leitura): todo volume vai pelo ganho quando ele roda', () => {
  assert.deepEqual(volumePlan(40, { graphRunning: true, volumeWritable: false }), { elementMuted: true, elementVolume: 1, gain: 0.4, path: 'graph' });
  // ganho parado: o <video> toca no volume do aparelho, mas toca.
  assert.equal(volumePlan(40, { graphRunning: false, volumeWritable: false }).elementMuted, false);
  assert.equal(needsGraph(40, { volumeWritable: false }), true);
  assert.equal(needsGraph(40), false);
});

test('0 é mudo nos dois caminhos; valores fora da faixa são cortados', () => {
  assert.deepEqual(volumePlan(0, { graphRunning: true }), { elementMuted: true, elementVolume: 0, gain: 0, path: 'mute' });
  assert.equal(clampVolume(999), 200);
  assert.equal(clampVolume(-5), 0);
  assert.equal(clampVolume('abc'), 0);
  assert.equal(clampVolume('55.4'), 55);
});

test('ícone por nível', () => {
  assert.equal(volumeIcon(0), 'i-vol-off');
  assert.equal(volumeIcon(30), 'i-vol-low');
  assert.equal(volumeIcon(160), 'i-vol');
});
