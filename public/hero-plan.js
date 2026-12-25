/* ═══════════════════════════════════════════════════════════
   Blink — contas da cena 3D da capa
   (sem DOM nem WebGL: testado em tests/unit/hero-plan.test.js)
   ═══════════════════════════════════════════════════════════ */

const TURN = Math.PI * 2;

// Quem pediu menos movimento ou economia de dados fica com a logo em SVG e
// nem baixa o three.js.
export function wants3d({ reducedMotion, saveData }) {
  return !reducedMotion && !saveData;
}

// Sem placa, o navegador simula uma pelo processador (e não se declara lento,
// mesmo com failIfMajorPerformanceCaveat): só o nome entrega.
export function isSoftwareGpu(name) {
  return !name || /swiftshader|llvmpipe|softpipe|basic render|software/i.test(name);
}

export function particleCount(width) {
  return Math.round(Math.max(180, Math.min(760, width * 0.5)));
}

// Volta inteira mais próxima: a logo sempre para de frente.
export function restAngle(angle) {
  return Math.round(angle / TURN) * TURN;
}

// Mola com passo fixo pequeno: não explode quando a aba volta do segundo plano.
export function spring(value = 0, { stiffness = 60, damping = 11 } = {}) {
  let v = 0;
  let x = value;
  return {
    get value() { return x; },
    get speed() { return v; },
    push(speed) { v += speed; },
    jump(to) { x = to; v = 0; },
    step(target, dt) {
      for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120);
        v += (stiffness * (target - x) - damping * v) * h;
        x += v * h;
      }
      return x;
    },
  };
}

// Mede quadros em blocos e diz quando a placa não está dando conta. O bloco
// fecha antes se os quadros forem muito lentos: 80 deles levariam 20 s.
export const SLOW_MS = 24;
const PAUSE_MS = 250; // uma travada isolada pesa no máximo isto na média
export function frameWatch(size = 80) {
  let sum = 0;
  let n = 0;
  return (ms) => {
    sum += Math.min(ms, PAUSE_MS);
    n++;
    if (n < size && !(n >= 10 && sum / n >= 100)) return false;
    const slow = sum / n > SLOW_MS;
    sum = n = 0;
    return slow;
  };
}
