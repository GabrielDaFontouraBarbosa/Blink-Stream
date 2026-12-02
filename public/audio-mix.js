/* ═══════════════════════════════════════════════════════════
   Blink — downmix de áudio multicanal para estéreo (relay do Discord)
   (sem DOM: testado em tests/unit/audio-mix.test.js)

   O Opus do relay vai em até 2 canais. Uma fonte 5.1 ou quadrifônica é
   misturada com as fórmulas da especificação Web Audio ("speakers"), as
   mesmas que o navegador usa para tocar 5.1 em duas caixas:
   https://www.w3.org/TR/webaudio/#ChannelLayouts
   ═══════════════════════════════════════════════════════════ */

const C = Math.SQRT1_2; // 0,7071

const clamp = (x) => (x > 1 ? 1 : x < -1 ? -1 : x);

// `planes`: um Float32Array por canal, na ordem padrão (L, R, C, LFE, SL, SR
// no 5.1; L, R, SL, SR no quadrifônico). Devolve [L, R].
export function downmixToStereo(planes) {
  const n = planes[0]?.length ?? 0;
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  if (planes.length === 6) {
    // 5.1: o centro entra nos dois lados; o LFE (subwoofer) fica de fora.
    const [l, r, c, , sl, sr] = planes;
    for (let i = 0; i < n; i++) {
      L[i] = clamp(l[i] + C * (c[i] + sl[i]));
      R[i] = clamp(r[i] + C * (c[i] + sr[i]));
    }
  } else if (planes.length === 4) {
    const [l, r, sl, sr] = planes;
    for (let i = 0; i < n; i++) {
      L[i] = 0.5 * (l[i] + sl[i]);
      R[i] = 0.5 * (r[i] + sr[i]);
    }
  } else {
    // Sem layout conhecido (3, 5, 8… canais): a regra "discrete" da
    // especificação, os dois primeiros canais.
    L.set(planes[0]);
    R.set(planes[1] ?? planes[0]);
  }
  return [L, R];
}
