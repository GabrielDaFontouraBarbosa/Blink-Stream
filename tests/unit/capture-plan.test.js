// Que som vai junto com a tela (public/capture-plan.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayOptions, leaksCallAudio, readSound } from '../../public/capture-plan.js';

test('padrão é só a aba; a caixinha antiga desligada vira sem som', () => {
  assert.equal(readSound(null, null), 'tab');
  assert.equal(readSound(null, true), 'tab');
  assert.equal(readSound(null, false), 'off');
  assert.equal(readSound('system', false), 'system');
  assert.equal(readSound('qualquer', null), 'tab');
});

test('só a aba: não oferece o som do PC nem na tela nem na janela', () => {
  const o = displayOptions({ sound: 'tab', fps: 60 });
  assert.equal(o.systemAudio, 'exclude');
  assert.equal(o.windowAudio, 'exclude');
  assert.equal(o.audio.echoCancellation, false);
});

test('PC inteiro oferece os dois; sem som não pede áudio', () => {
  const o = displayOptions({ sound: 'system', fps: 60 });
  assert.equal(o.systemAudio, 'include');
  assert.equal(o.windowAudio, 'system');
  assert.equal(displayOptions({ sound: 'off', fps: 30 }).audio, false);
});

test('navegador que ignora o pedido: som de janela ou tela é descartado', () => {
  assert.equal(leaksCallAudio('tab', 'window'), true);
  assert.equal(leaksCallAudio('tab', 'monitor'), true);
  assert.equal(leaksCallAudio('tab', 'browser'), false);
  assert.equal(leaksCallAudio('system', 'monitor'), false);
});
