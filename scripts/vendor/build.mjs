// Empacota as bibliotecas do front em public/vendor/ (o site não tem build e
// a CSP só aceita script do próprio domínio, então nada de CDN).
//
//   npm run vendor              gera os arquivos (instala scripts/vendor/ antes)
//   npm run vendor -- --check   falha se public/vendor/ estiver desatualizado (CI)
//
// Versões: as de scripts/vendor/package.json (fixas, sem ^). Pasta própria
// porque um esbuild na raiz quebra o `npm ci --omit=dev` do servidor (o
// install do esbuild de lá acha o binário da raiz e recusa a versão).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'public', 'vendor');
const pkg = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));
const check = process.argv.includes('--check');

const THREE = [
  'AdditiveBlending', 'BackSide', 'BufferAttribute', 'BufferGeometry', 'Color', 'CylinderGeometry', 'DirectionalLight',
  'DoubleSide', 'ExtrudeGeometry', 'Float32BufferAttribute', 'Group', 'InstancedMesh', 'LatheGeometry', 'Mesh', 'MeshBasicMaterial',
  'MeshStandardMaterial', 'NeutralToneMapping', 'Object3D', 'OctahedronGeometry', 'Path', 'PerspectiveCamera',
  'PlaneGeometry', 'PMREMGenerator', 'Points', 'Scene', 'ShaderMaterial', 'Shape', 'SphereGeometry', 'Vector2',
  'Vector3', 'WebGLRenderer',
];

// Só o que o app usa: o resto da biblioteca não entra no arquivo.
const BUNDLES = {
  // Motion (motion.dev): mola pela Web Animations API.
  'motion.js': { lib: 'motion', code: "export { animate } from 'motion/mini'; export { spring } from 'motion';" },
  // AutoAnimate (formkit): lista que anima sozinha quando entra/sai item.
  'auto-animate.js': { lib: '@formkit/auto-animate', code: "export { default as autoAnimate } from '@formkit/auto-animate';" },
  // three.js: a logo 3D da capa (hero-scene.js). Baixado só depois da página abrir.
  'three.js': { lib: 'three', code: `export { ${THREE.join(', ')} } from 'three';` },
};

let stale = false;
for (const [file, { lib, code }] of Object.entries(BUNDLES)) {
  const r = await build({
    stdin: { contents: code, resolveDir: here, loader: 'js' },
    bundle: true, format: 'esm', minify: true, write: false, legalComments: 'none',
    target: ['chrome111', 'firefox115', 'safari16'],
  });
  const banner = `/* ${lib}@${pkg.devDependencies[lib]} (MIT) — gerado por scripts/vendor/build.mjs, não edite */\n`;
  const text = banner + r.outputFiles[0].text;
  const dest = path.join(out, file);
  const current = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : '';
  if (current === text) continue;
  if (check) { console.error(`desatualizado: public/vendor/${file}`); stale = true; continue; }
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(dest, text);
  console.log(`public/vendor/${file}: ${(text.length / 1024).toFixed(1)} KB`);
}
if (stale) { console.error('Rode: npm run vendor'); process.exit(1); }
