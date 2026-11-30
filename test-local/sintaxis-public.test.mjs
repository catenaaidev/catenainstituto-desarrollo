// Todos los .js de public/ tienen que compilar. Los tests de vitest importan
// funciones sueltas y no cargan cada vista: un string roto en una vista
// (pasó en vista-ot-lista.js) tumbaba Lotes entero sin que ningún test fallara.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

function archivos(dir) {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === 'vendor' ? [] : archivos(p);
    return /\.m?js$/.test(n) && !n.endsWith('.min.js') ? [p] : [];
  });
}

test('public/: todos los .js compilan (node --check)', () => {
  const malos = [];
  for (const f of archivos('public')) {
    try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
    catch (e) { malos.push(f + ': ' + String(e.stderr).split('\n').slice(0, 3).join(' ')); }
  }
  assert.deepEqual(malos, []);
});
