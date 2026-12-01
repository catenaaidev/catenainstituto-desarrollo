import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {OTRA,opcionesVasija,resolverVasija,ordenPestanas,PESTANAS,leerRecibio,recordarRecibio,armarCorreccion,datosCorregibles,aDatetimeLocal,armarCorreccionHora,resultadoFinFA,contarPendientes,motivoPhVerde} from '../public/vendimia/clics.js';
import {crearPanel} from '../public/vendimia/lote.js';

test('vasijas: las del lote primero, padrón sin repetir (T 12 = t12) y excluye el origen', () => {
  const o = opcionesVasija(['T 12', 'T13'], ['t12', 'Huevo 1', ' ', 'T13'], {excluir: ['T13']});
  assert.deepEqual(o.lote, ['T 12']); assert.deepEqual(o.padron, ['Huevo 1']); assert.equal(o.hay, true);
  assert.equal(opcionesVasija([], []).hay, false);
});
test('vasija: "Otra" exige nombre; sin elegir no pasa; nunca texto libre directo', () => {
  assert.equal(resolverVasija({v: 'T 12'}, 'v'), 'T 12');
  assert.equal(resolverVasija({v: OTRA, v__otra: ' Tinaja 3 '}, 'v'), 'Tinaja 3');
  assert.throws(() => resolverVasija({v: OTRA, v__otra: ' '}, 'v'), /vasija nueva/);
  assert.throws(() => resolverVasija({v: ''}, 'v'), /Elegí la vasija/);
});
test('pestañas: la próxima acción va junto al Resumen, la abierta nunca se esconde y no se pierde ninguna', () => {
  const r = ordenPestanas({proxima: 'confirmacion', actual: 'resumen'});
  assert.deepEqual(r.visibles.slice(0, 2).map(x => x[0]), ['resumen', 'confirmacion']);
  assert.ok(r.visibles.length < PESTANAS.length && r.mas.length > 0);
  assert.equal([...r.visibles, ...r.mas].length, PESTANAS.length);
  assert.ok(ordenPestanas({proxima: 'analisis', actual: 'descube'}).visibles.some(x => x[0] === 'descube'));
});
test('Recibió: se recuerda por usuario y sin almacenamiento no rompe', () => {
  const m = new Map(), al = {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v)};
  recordarRecibio('Ana@x.com', ' Luis ', al); assert.equal(leerRecibio('ana@x.com', al), 'Luis'); assert.equal(leerRecibio('otro@x.com', al), '');
  const roto = {getItem() { throw Error('x'); }, setItem() { throw Error('x'); }};
  assert.equal(leerRecibio('a', roto), ''); recordarRecibio('a', 'b', roto);
});
test('corrección en un solo diálogo: dato de la lista, número válido y motivo obligatorio', () => {
  const d = {ph: 3.5, brix: 22, obs: 'ok', anidado: {a: 1}};
  assert.deepEqual(datosCorregibles(d).map(x => x.clave), ['ph', 'brix', 'obs']);
  assert.deepEqual(armarCorreccion(d, {clave: 'ph', valor: '3,6', motivo: ' error de tipeo '}), {datos: {ph: 3.6}, motivo: 'error de tipeo'});
  assert.throws(() => armarCorreccion(d, {clave: 'ph', valor: 'x', motivo: 'm'}), /número/);
  assert.throws(() => armarCorreccion(d, {clave: 'ph', valor: '3.7', motivo: ' '}), /motivo/);
  assert.throws(() => armarCorreccion(d, {clave: 'ph', valor: '3.5', motivo: 'm'}), /igual/);
  assert.throws(() => armarCorreccion(d, {clave: 'zzz', valor: '1', motivo: 'm'}), /Elegí/);
});
test('hora real: datetime-local en Mendoza y motivo obligatorio; fin FA solo avanza con botón explícito', () => {
  assert.equal(aDatetimeLocal('2026-11-30T15:00:00Z'), '2026-11-30T12:00');
  assert.equal(aDatetimeLocal('2026-11-30 15:00:00'), '2026-11-30T12:00');
  assert.throws(() => armarCorreccionHora({fecha: '', motivo: 'm'}), /fecha/);
  assert.throws(() => armarCorreccionHora({fecha: '2026-11-30T12:00', motivo: ''}), /motivo/);
  assert.equal(resultadoFinFA('termina'), 'termina'); assert.equal(resultadoFinFA('no_termina'), 'no_termina'); assert.equal(resultadoFinFA(null), null); assert.equal(resultadoFinFA(false), null);
  assert.equal(contarPendientes([{estado: 'emitida'}, {estado: 'programada'}, {estado: 'parcial'}]), 2);
  assert.match(motivoPhVerde('pH 3.5 · máximo 3.7'), /no requiere corrección/);
});

class Nodo {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.hidden = false; this.disabled = false; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'hidden') this.hidden = true; if (k === 'disabled') this.disabled = true; }
  addEventListener(k, fn) { this.listeners[k] = fn; }
  append(...xs) { for (const x of xs) { this.children.push(x); if (x instanceof Nodo) x.parent = this; } }
  replaceChildren(...xs) { this.children = []; this.append(...xs); }
  querySelectorAll() { return this.all(n => n.attrs['data-calculo'] !== undefined).map(n => Object.assign(n, {dataset: {calculo: n.attrs['data-calculo']}})); }
  get text() { return this.children.map(x => x instanceof Nodo ? x.text : String(x)).join(' '); }
  find(fn) { if (fn(this)) return this; for (const x of this.children) if (x instanceof Nodo) { const v = x.find(fn); if (v) return v; } return null; }
  all(fn, o = []) { if (fn(this)) o.push(this); for (const x of this.children) if (x instanceof Nodo) x.all(fn, o); return o; }
}
const raiz = new Nodo('div'); globalThis.Node = Nodo; globalThis.document = {getElementById: () => raiz, createElement: t => new Nodo(t)}; globalThis.addEventListener = () => {};
globalThis.FormData = class { constructor() { return [['calculo_litros', ''], ['s_dosis', ''], ['s_unidad_dosis', 'g/hL'], ['n_dosis', ''], ['n_unidad_dosis', 'g/hL']]; } };
const base = (tec = true) => ({ing: {periodo_id: 'p1', lote: '27001', variedad: 'Malbec', estado: 'en_proceso'}, info: {variedad: 'Malbec'}, faltan: [], padron_vasijas: ['Huevo 9'], vasijas: [{vasija: '177', proxima: {clave: 'revision_tecnica', texto: 'Revisión', quien: 'técnico'}, ph: {estado: 'verde', texto: 'pH 3.5 · máximo 3.7'}, fin_fa: {estado: 'gris', texto: '—'}}], registros: [{id: 'r1', vasija: '177', tipo: 'analisis_inicial', fecha_muestra: '2026-11-30T10:00:00Z', datos: {kg_recibidos: 900, merma: 5, ph: 3.5}, version: 1}], ots: [], decisiones: [], movs: [], trabajos: [], permisos: {escribir: true, tecnico: tec, operario: true, admin: tec}});
async function panel(d) { const p = crearPanel({api: async () => d, ciw: {}, avisar: () => {}, abrirDocumentos: () => {}, ocultarDocumentos: () => {}}); await p.abrir('p1'); return p; }

test('pantalla: solo las pestañas de uso diario a la vista y "Más etapas" con el resto', async () => {
  await panel(base());
  const mas = raiz.find(n => n.tag === 'details' && n.className === 'v7-mas');
  assert.ok(mas); assert.match(mas.text, /Más etapas \(\d+\)/);
  const nav = raiz.find(n => n.className === 'v7-tabs');
  const fuera = nav.children.filter(n => n.tag === 'button').map(b => b.text);
  assert.ok(fuera.includes('Resumen') && fuera.includes('3 · Aprobación técnica') && fuera.length < PESTANAS.length);
});
test('V6: el gráfico de fermentación va arriba del resumen, con selector de vasija', async () => {
  await panel(base());
  const t = raiz.text; assert.ok(t.indexOf('Evolución de fermentación') < t.indexOf('Estado general del lote'));
  assert.ok(raiz.find(n => n.tag === 'select' && n.attrs['aria-label'] === 'Vasija del gráfico'));
});
test('V3: pH verde → decisión técnica y confirmación en un solo formulario de la misma pestaña', async () => {
  const p = await panel(base()); p.irA('aprobacion');
  assert.ok(raiz.find(n => n.tag === 'button' && /Registrar decisión, confirmar pH/.test(n.text)));
  assert.ok(raiz.find(n => n.attrs.name === 'motivo' && n.tag === 'textarea').text.includes('no requiere corrección'));
  p.irA('confirmacion'); assert.equal(raiz.find(n => n.tag === 'button' && /^Confirmar pH y emitir/.test(n.text)), null);
  assert.match(raiz.text, /Ir a decisión técnica y confirmación/);
});
test('vasija: análisis inicial usa selector con "Otra" explícita, nunca un input libre', async () => {
  const d = base(); d.registros = []; const p = await panel(d); p.irA('analisis');
  const sel = raiz.find(n => n.tag === 'select' && n.attrs.name === 'vasija');
  assert.ok(sel); assert.equal(raiz.find(n => n.tag === 'input' && n.attrs.name === 'vasija'), null);
  const ops = sel.all(n => n.tag === 'option').map(o => o.text);
  assert.ok(ops.includes('177') && ops.includes('Huevo 9') && ops.some(t => /Otra vasija/.test(t)));
  assert.equal(raiz.find(n => n.attrs.name === 'vasija__otra').hidden, true);
});
test('V7: el formulario de movimiento va antes que el plan RCI 08, plegado', async () => {
  const p = await panel(base()); p.irA('movimientos');
  const t = raiz.text; assert.ok(t.indexOf('Solicitar movimiento') < t.indexOf('Plan de remontajes (RCI 08)'));
  assert.ok(raiz.find(n => n.tag === 'details' && /Plan de remontajes/.test(n.text)));
  assert.ok(raiz.find(n => n.tag === 'select' && n.attrs.name === 'destino'));
});
test('fuentes: sin prompt()/confirm() nativos propios y sin el botón muerto de seguimiento', () => {
  for (const f of ['lote.js', 'libros-app.js', 'formularios-flujo.js']) { const s = readFileSync('public/vendimia/' + f, 'utf8'); assert.doesNotMatch(s.replace(/window\.confirm\('El libro requiere/, ''), /(?<![\w.])(prompt|confirm)\(/, f); }
  assert.doesNotMatch(readFileSync('public/vendimia/index.html', 'utf8'), /ver-seguimiento/);
  assert.match(readFileSync('public/vendimia/index.html', 'utf8'), /shared\/dialogo\.js/);
});
