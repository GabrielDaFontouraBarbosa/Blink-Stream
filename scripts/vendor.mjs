// Empacota as bibliotecas do front em public/vendor/ (o site não tem build e
// a CSP só aceita script do próprio domínio, então nada de CDN).
//
//   npm run vendor          gera os arquivos
//   npm run vendor -- --check   falha se public/vendor/ estiver desatualizado (CI)
//
// Versões: as do package.json da raiz (fixas, sem ^).

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'vendor');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const check = process.argv.includes('--check');

// Só o que o app usa: tree-shaking deixa cada arquivo com poucos KB.
const BUNDLES = {
  // Motion (motion.dev): animação com mola pela Web Animations API.
  'motion.js': { lib: 'motion', code: "export { animate } from 'motion/mini'; export { spring, stagger } from 'motion';" },
  // AutoAnimate (formkit): lista que anima sozinha quando entra/sai item.
  'auto-animate.js': { lib: '@formkit/auto-animate', code: "export { default as autoAnimate } from '@formkit/auto-animate';" },
};

let stale = false;
for (const [file, { lib, code }] of Object.entries(BUNDLES)) {
  const r = await build({
    stdin: { contents: code, resolveDir: root, loader: 'js' },
    bundle: true, format: 'esm', minify: true, write: false, legalComments: 'none',
    target: ['chrome111', 'firefox115', 'safari16'],
  });
  const banner = `/* ${lib}@${pkg.devDependencies[lib]} (MIT) — gerado por scripts/vendor.mjs, não edite */\n`;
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
