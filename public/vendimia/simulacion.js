// Vendimia: simulación guiada de un lote, paso a paso, con los endpoints REALES.
// La lógica de pasos es pura (sin DOM al importar) para poder correrla en los tests.
// El lote queda marcado como DEMOSTRACIÓN: sus OT no se imprimen. No se confirma la
// precarga (confirmar escribiría en Lotes): el lote de ejemplo queda como borrador.

export const VASIJA = 'T 12';
export const LITROS = 1150;
const uuid = () => globalThis.crypto.randomUUID();
const hace = min => new Date(Date.now() - min * 60000).toISOString();
const unaVez = (est, k) => (est.ops[k] ||= uuid());
const anio = () => new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/Argentina/Mendoza', year: 'numeric'}).format(new Date());

/** Permisos que la simulación necesita: técnico y operario (el admin tiene ambos) y admin para marcar la demostración. */
export function puedeSimular(permisos) { return !!(permisos && permisos.tecnico && permisos.operario && permisos.admin); }
export const MENSAJE_SIN_PERMISO = 'Para simular un lote hace falta un administrador: la simulación carga análisis como laboratorio, aprueba como técnico y ejecuta como operario, y marca el lote como demostración. Pedile a un administrador que lo haga o que te dé esos permisos.';

const RECETA_TH2 = {producto: 'Ácido tartárico (TH2) · ejemplo', dosis: '1', unidad_dosis: 'g/L', cantidad: '1150', unidad: 'g', instrucciones: 'Receta de EJEMPLO de la simulación. Disolver y homogeneizar.', responsable: 'Técnico (simulación)', base_calculo: 'Ensayo de laboratorio'};
const RECETA_SIEMBRA = {producto: 'Levadura de ejemplo', dosis: '20', unidad_dosis: 'g/hL', cantidad: '230', unidad: 'g', instrucciones: 'Receta de EJEMPLO de la simulación. Hidratar y agregar.', responsable: 'Técnico (simulación)'};
const RECETA_NUTRIENTES = {producto: 'Nutriente de ejemplo', dosis: '30', unidad_dosis: 'g/hL', cantidad: '345', unidad: 'g', instrucciones: 'Receta de EJEMPLO de la simulación.', responsable: 'Técnico (simulación)'};

const vas = est => est.vasija;
const lote = async (api, est) => api('/lote/' + est.pid);
const otDe = (L, tipo) => L.ots.find(o => o.tipo === tipo);
const falla = (msg) => { throw new Error(msg); };

/** Crea el lote simulado con el siguiente número y lo marca como demostración. Devuelve el estado de la simulación. */
export async function crearLoteSimulado(api) {
  const sig = await api('/siguiente?anio=' + anio());
  const campos = {variedad: 'Malbec', distrito: 'Simulación', proyecto: 'Simulación', vinedo: 'Viñedo de ejemplo', ct: 'CT-SIM', clon: 'Clon de ejemplo', id_texto: 'SIMULACIÓN', organico_convencional: 'Convencional', origen: 'Uva'};
  const r = await api('/precargas', {lote: sig.lote, campos, nuevo: true});
  await api('/lote/' + r.periodo_id + '/demo', {demo: true});
  return {pid: r.periodo_id, lote: sig.lote, vasija: VASIJA, ops: {}, hecho: {}};
}

/** Pasos de la simulación. accion(api, estado) hace la acción real y devuelve el texto del resultado. */
export const PASOS = [
  {
    id: 'precarga', titulo: 'La precarga ya está hecha', quien: 'Técnico', pestana: 'resumen',
    texto: 'Armamos un lote nuevo con el siguiente número correlativo (año + tres dígitos), variedad Malbec y el ID “SIMULACIÓN”, así no se confunde con uno real. En la precarga se completa el LOTE y la identificación: variedad, distrito, proyecto, viñedo, CT, clon, ID, orgánico o convencional, y origen. Este lote está marcado como DEMOSTRACIÓN: sus órdenes de trabajo no se imprimen.',
    accion: async (api, est) => `Lote ${est.lote} creado, vasija ${est.vasija}. Mirá arriba: dice DEMOSTRACIÓN.`,
  },
  {
    id: 'analisis', titulo: 'Análisis inicial del mosto', quien: 'Laboratorio', pestana: 'analisis',
    texto: 'El laboratorio carga lo que midió al recibir la uva: kilos recibidos y procesados, merma, Brix, pH, acidez y nitrógeno. Fijate que el pH 3,82 queda en ROJO: se pasa del límite máximo de 3,70 para Malbec.',
    accion: async (api, est) => {
      await api('/registros', {op: unaVez(est, 'inicial'), periodo_id: est.pid, vasija: vas(est), tipo: 'analisis_inicial', fecha_muestra: hace(180), responsable: 'Laboratorio (simulación)',
        datos: {kg_recibidos: 1200, kg_procesados: 1150, merma: 40, merma_unidad: 'kg', brix: 25, ph: 3.82, at: 5.2, nfa: 140, litros_estimados: LITROS}});
      return 'Análisis cargado. pH 3,82 en rojo: supera el límite de 3,70. La app marca como próxima acción la revisión técnica.';
    },
  },
  {
    id: 'th2', titulo: 'Aprobación técnica: corregir la acidez', quien: 'Técnico', pestana: 'aprobacion',
    texto: 'El técnico revisa kilos, merma y análisis, y aprueba una orden de corrección de acidez (TH2). La cantidad no sale del pH solo: sale de una base de cálculo aprobada, acá un “Ensayo de laboratorio”. La receta es de ejemplo.',
    accion: async (api, est) => {
      const r = await api('/tecnico/th2', {op: unaVez(est, 'th2'), periodo_id: est.pid, vasija: vas(est), revisado: true, datos: RECETA_TH2});
      est.th2 = r.id; est.th2num = r.numero;
      return `OT ${r.numero} de TH2 aprobada y emitida. Por ser demostración no se mandó a imprimir.`;
    },
  },
  {
    id: 'th2-ejecuta', titulo: 'El operario ejecuta la corrección', quien: 'Operario', pestana: 'ordenes',
    texto: 'El operario hace la corrección en la bodega y registra la fecha y hora REALES (hace 2 horas), el producto y la cantidad que usó. Una orden aprobada no es una orden ejecutada: hasta acá el técnico no puede liberar la siembra.',
    accion: async (api, est) => {
      if (!est.th2) falla('Falta la OT de TH2: volvé a ejecutar el paso anterior.');
      await api(`/ot/${est.th2}/ejecutar`, {op: unaVez(est, 'th2-ej'), completa: true, fecha_real: hace(120), producto: 'Ácido tartárico (TH2) · ejemplo', cantidad: 1150, unidad: 'g', lote_insumo: 'SIM-001', observaciones: 'Ejecución de ejemplo (simulación).'});
      return 'OT de TH2 ejecutada. Quedó registrada con su hora real.';
    },
  },
  {
    id: 'post', titulo: 'Análisis posterior a la corrección', quien: 'Laboratorio', pestana: 'correccion',
    texto: 'El laboratorio mide de nuevo, después de la corrección. Ahora el pH baja a 3,61 y queda en VERDE, dentro del límite de 3,70. Tiene que ser un análisis tomado después de ejecutar la corrección.',
    accion: async (api, est) => {
      await api('/registros', {op: unaVez(est, 'post'), periodo_id: est.pid, vasija: vas(est), tipo: 'post_correccion', fecha_muestra: hace(60), responsable: 'Laboratorio (simulación)', datos: {ph: 3.61}});
      return 'Análisis posterior cargado: pH 3,61 en verde.';
    },
  },
  {
    id: 'confirmar', titulo: 'Confirmar el pH y liberar la siembra', quien: 'Técnico', pestana: 'siembra',
    texto: 'Con el pH en verde, el técnico lo confirma y define la receta de siembra (levadura de ejemplo, 20 g/hL, 230 g) y la de nutrientes. La app emite sola la orden de siembra y deja los nutrientes preparados para después.',
    accion: async (api, est) => {
      const L = await lote(api, est);
      const post = L.registros.filter(x => x.tipo === 'post_correccion' && !x.anulado).pop();
      if (!post) falla('Falta el análisis posterior: volvé a ejecutar el paso anterior.');
      const r = await api('/tecnico/confirmar-ph', {op: unaVez(est, 'conf'), periodo_id: est.pid, vasija: vas(est), registro_id: post.id, receta: RECETA_SIEMBRA, receta_nutrientes: RECETA_NUTRIENTES});
      est.siembra = r.siembra_id;
      return `OT de siembra ${r.siembra} emitida. La de nutrientes (${r.nutrientes}) quedó aprobada, a la espera de que se ejecute la siembra.`;
    },
  },
  {
    id: 'siembra-ejecuta', titulo: 'El operario ejecuta la siembra', quien: 'Operario', pestana: 'nutrientes',
    texto: 'El operario siembra la levadura y registra la hora real (hace 30 minutos). La app SOLA programa la orden de nutrientes para 24 horas después, contadas desde esa hora real de la siembra, no desde que se imprimió ni se aprobó.',
    accion: async (api, est) => {
      if (!est.siembra) falla('Falta la OT de siembra: volvé a ejecutar el paso anterior.');
      await api(`/ot/${est.siembra}/ejecutar`, {op: unaVez(est, 'sie-ej'), completa: true, fecha_real: hace(30), producto: 'Levadura de ejemplo', cantidad: 230, unidad: 'g', lote_insumo: 'SIM-002', observaciones: 'Siembra de ejemplo (simulación).'});
      const nut = otDe(await lote(api, est), 'nutrientes');
      const falta = nut?.programada_para ? Math.round((Date.parse(nut.programada_para) - Date.now()) / 360000) / 10 : null;
      return nut?.estado === 'programada' ? `Siembra ejecutada. Nutrientes PROGRAMADOS para dentro de unas ${String(falta).replace('.', ',')} horas.` : `Siembra ejecutada. Estado de nutrientes: ${nut?.estado ?? 'sin OT'}.`;
    },
  },
  {
    id: 'control', titulo: 'Control diario de la fermentación', quien: 'Laboratorio', pestana: 'resumen',
    texto: 'Cada día se mide Brix y temperatura. Con cada dato nuevo la app va armando solita la curva de fermentación en el Resumen: acá el Brix bajó a 18 y el tanque está a 26 °C.',
    accion: async (api, est) => {
      await api('/registros', {op: unaVez(est, 'control'), periodo_id: est.pid, vasija: vas(est), tipo: 'control', fecha_muestra: hace(20), responsable: 'Laboratorio (simulación)', datos: {brix: 18, temperatura: 26}});
      return 'Control cargado: Brix 18, 26 °C. Bajá en el Resumen para ver el gráfico.';
    },
  },
  {
    id: 'finfa-rechazo', titulo: 'Fin de fermentación: todavía no cumple', quien: 'La app', pestana: 'finfa',
    texto: 'El laboratorio mide los azúcares reductores y da 1,64. La regla pide MENOS de 1,64 (estricto): 1,64 justo no alcanza. Mirá cómo la app no deja confirmar el fin de la fermentación.',
    accion: async (api, est) => {
      const g = await api('/registros', {op: unaVez(est, 'az164'), periodo_id: est.pid, vasija: vas(est), tipo: 'fin_fa', fecha_muestra: hace(15), responsable: 'Laboratorio (simulación)', datos: {az_red: 1.64}});
      let msg = '';
      try { await api('/tecnico/fin-fa', {op: uuid(), periodo_id: est.pid, vasija: vas(est), registro_id: g.id}); } catch (e) { msg = e.message; }
      if (!msg) falla('La app aceptó el fin de FA con 1,64 y no debería. Avisá a soporte.');
      return 'La app lo rechazó: ' + msg;
    },
  },
  {
    id: 'finfa-ok', titulo: 'Fin de fermentación: ahora sí', quien: 'Técnico', pestana: 'finfa',
    texto: 'Pasa un tiempo y el laboratorio mide de nuevo: 1,58, que ya es menor que 1,64. Ahora la regla se cumple y el técnico confirma el fin de la fermentación alcohólica.',
    accion: async (api, est) => {
      const g = await api('/registros', {op: unaVez(est, 'az158'), periodo_id: est.pid, vasija: vas(est), tipo: 'fin_fa', fecha_muestra: hace(5), responsable: 'Laboratorio (simulación)', datos: {az_red: 1.58}});
      await api('/tecnico/fin-fa', {op: unaVez(est, 'finfa'), periodo_id: est.pid, vasija: vas(est), registro_id: g.id, motivo: 'Confirmado en la simulación.'});
      return 'Az. red. 1,58 cumple. Fin de FA confirmado: el lote queda listo para el descube.';
    },
  },
  {
    id: 'cierre', titulo: 'Listo: esto hizo la app sola', quien: 'La app', pestana: 'resumen',
    texto: 'Recorriste el circuito completo. La app: numeró el lote y lo marcó como demostración; pintó el pH en rojo o verde contra el criterio aprobado; no dejó liberar la siembra hasta que la corrección estuviera ejecutada y el pH en verde; calculó la hora de los nutrientes desde la siembra real; armó la curva; y frenó el fin de FA mientras no se cumplía la regla. Todo quedó guardado como un lote real, pero marcado DEMOSTRACIÓN.',
    accion: async () => 'Fin de la simulación.',
    ultimo: true,
  },
];

// ---------------------------------------------------------------- interfaz
const CSS = `.sim-panel{position:fixed;right:16px;bottom:16px;z-index:9999;width:min(400px,calc(100vw - 32px));max-height:70vh;overflow:auto;background:var(--bg,#fff);color:var(--txt,#1b1b1b);border:2px solid var(--accent,#7a1f3d);border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.35);padding:14px 16px;font:14px/1.45 system-ui,sans-serif}
.sim-panel h3{margin:4px 0 6px;font-size:17px}.sim-panel p{margin:6px 0}.sim-meta{display:flex;justify-content:space-between;gap:8px;font-size:12px;opacity:.85;flex-wrap:wrap}
.sim-quien{display:inline-block;padding:1px 8px;border-radius:99px;background:var(--accent,#7a1f3d);color:#fff;font-weight:600}
.sim-res{background:rgba(40,150,70,.14);border-left:4px solid #2a9645;padding:6px 8px;border-radius:4px}.sim-err{background:rgba(190,30,30,.14);border-left:4px solid #be1e1e;padding:6px 8px;border-radius:4px}
.sim-bot{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}.sim-bot button{min-height:40px}.sim-bot .sim-sig{margin-left:auto}
@media(max-width:700px){.sim-panel{right:8px;left:8px;bottom:8px;width:auto}}`;

/** Arranca la simulación. ctx: {api, panel, abrirLote, avisar}. abrirLote(pid) abre el lote en la pantalla. */
export async function iniciarSimulacion({api, panel, abrirLote, avisar = () => {}, documento = globalThis.document}) {
  const permisos = (await api('/criterios')).permisos;
  if (!puedeSimular(permisos)) { avisar(MENSAJE_SIN_PERMISO, true); return null; }
  if (documento.getElementById('sim-panel')) return null;
  const est = await crearLoteSimulado(api);
  await abrirLote(est.pid);
  return montarPanel({api, panel, est, documento, avisar});
}

export function montarPanel({api, panel, est, documento, avisar = () => {}, pasos = PASOS}) {
  if (!documento.getElementById('sim-estilo')) { const s = documento.createElement('style'); s.id = 'sim-estilo'; s.textContent = CSS; documento.head.append(s); }
  const el = documento.createElement('aside'); el.id = 'sim-panel'; el.className = 'sim-panel'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Simulación guiada');
  documento.body.append(el);
  let i = 0, resultado = '', error = '', ocupado = false, hechos = -1;
  const mostrarTab = async t => { try { await panel.abrir(est.pid, t); } catch (e) { avisar(e.message, true); } };
  const tx = (tag, cls, txt) => { const e = documento.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
  const btn = (txt, fn, cls = 'ci-btn', off = false) => { const b = tx('button', cls, txt); b.type = 'button'; b.disabled = off; b.onclick = fn; return b; };
  function render() {
    const p = pasos[i];
    el.replaceChildren(
      (() => { const m = tx('div', 'sim-meta'); m.append(tx('span', null, `Paso ${i + 1} de ${pasos.length}`), (() => { const q = tx('span', 'sim-quien', p.quien); return q; })()); return m; })(),
      tx('h3', null, p.titulo), tx('p', null, p.texto),
      ...(error ? [tx('p', 'sim-err', error)] : resultado ? [tx('p', 'sim-res', resultado)] : []),
      (() => {
        const b = tx('div', 'sim-bot');
        b.append(btn('Anterior', () => { if (ocupado || i === 0) return; ir(i - 1, true); }, 'ci-btn', ocupado || i === 0));
        b.append(btn('Salir', salir, 'ci-btn', ocupado));
        const ult = !!p.ultimo;
        b.append(btn(ocupado ? 'Haciendo…' : error ? 'Reintentar' : ult ? 'Ir al lote simulado' : 'Siguiente', ult ? salir : siguiente, 'ci-btn primario sim-sig', ocupado));
        return b;
      })());
  }
  function ir(n, verTab) { i = n; error = ''; resultado = n <= hechos ? 'Este paso ya se hizo: mirá la pestaña.' : ''; render(); if (verTab || n <= hechos) mostrarTab(pasos[n].pestana); }
  async function siguiente() {
    if (ocupado) return;
    if (i <= hechos) { if (i < pasos.length - 1) ir(i + 1); return; }
    const p = pasos[i];
    ocupado = true; error = ''; render();
    try { resultado = await p.accion(api, est); hechos = Math.max(hechos, i); await mostrarTab(p.pestana); }
    catch (e) { error = e.message || 'No se pudo completar. Reintentá.'; resultado = ''; }
    finally { ocupado = false; render(); }
  }
  function salir() { el.remove(); }
  render();
  return {el, salir, estado: est};
}
