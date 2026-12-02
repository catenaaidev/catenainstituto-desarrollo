// Orden de molienda: el formulario oficial (Tinto o Blanco) con los mismos
// campos de siempre. En la distribución por vasija se agrega el N.º de lote al
// lado del destino: lo que va a un recipiente es un lote, y otro destino es otro
// lote. Un destino se llena con varios camiones: destino vacío = el mismo de la
// fila de arriba (como en el Excel), y el mismo destino más abajo es el mismo lote.
import { grupos } from './formularios-flujo.js?v=10';

const e = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = text; if (cls) n.className = cls; return n; };
const boton = (text, fn, cls = 'ci-btn') => { const b = e('button', text, cls); b.type = 'button'; b.onclick = fn; return b; };
export const FORMULARIOS = [['flujo-tinto-v1', 'Tinto'], ['flujo-blanco-v1', 'Blanco']];
// Orden de los campos de cada fila de distribución en el formulario oficial.
const CLAVES_FILA = ['destino', 'parcela', 'bins_racimo', 'bins_descobajado', 'estrujado', 'so2', 'so2_adicional', 'observaciones', 'ok'];
const esDistribucion = g => /^Distribución por vasija/.test(g.title);

/** Lo mismo que el servidor: destino vacío hereda el de arriba; mismo recipiente = mismo lote. */
export function agrupar(descargas) {
  const gs = []; let anterior = '';
  for (const [i, d] of descargas.entries()) {
    const destino = String(d.destino || '').trim() || anterior;
    if (!destino) return { grupos: [], error: `La fila ${i + 1} de la distribución no tiene destino.` };
    anterior = destino;
    const clave = destino.toLowerCase().replace(/\s+/g, '');
    let g = gs.find(x => x.clave === clave);
    if (!g) gs.push(g = { destino, clave, descargas: [] });
    g.descargas.push(d);
  }
  return { grupos: gs };
}

/** Las filas de distribución del formulario como descargas {destino, lote, parcela, …}. */
export function descargasDe(tipo, formulario, lotesFila) {
  const out = [];
  grupos(tipo).filter(esDistribucion).forEach((g, i) => {
    const d = { lote: String((lotesFila || [])[i] || '').trim() };
    g.fields.forEach((f, k) => { const v = (formulario || {})[f.ref]; d[CLAVES_FILA[k]] = f.type === 'check' ? !!v : String(v ?? '').trim(); });
    if (CLAVES_FILA.some(k => typeof d[k] === 'string' && d[k]) || d.lote) out.push(d);
  });
  return out;
}

export function iniciarOrdenesMolienda({ api, escribe, aviso, confirmar, abrirLote }) {
  const $ = id => document.getElementById(id);
  const lista = $('ordenes-molienda-lista'), dialog = $('orden-molienda-dialog'), form = $('orden-molienda-form');
  const cuerpo = $('orden-molienda-cuerpo'), resumen = $('orden-molienda-previa'), error = $('orden-molienda-error');
  const guardar = $('orden-molienda-guardar'), generar = $('orden-molienda-generar'), resultados = $('orden-molienda-resultados');
  let actual = null, guardando = false, sucia = false, tipo = FORMULARIOS[0][0];
  const editable = () => escribe && !(actual?.lotes?.length);

  function pintar() {
    const valores = actual?.formulario || {}, lotesFila = actual?.lotes_fila || [];
    const body = e('div', null, 'v8-form');
    let fila = 0;
    for (const g of grupos(tipo)) {
      const sec = e('section', null, 'v8-seccion'); sec.append(e('h3', g.title));
      const grid = e('div', null, 'v7-campos');
      const dist = esDistribucion(g), n = fila;
      for (const f of g.fields) {
        const lab = e('label', f.label, 'v7-campo');
        const input = e(f.type === 'select' ? 'select' : f.type === 'textarea' ? 'textarea' : 'input');
        if (f.type === 'select') for (const v of ['', ...f.options]) { const o = e('option', v || 'Seleccionar'); o.value = v; input.append(o); }
        else if (f.type !== 'textarea') input.type = ({ check: 'checkbox', number: 'number', date: 'date' })[f.type] || 'text';
        input.dataset.ref = f.ref;
        const v = valores[f.ref];
        if (f.type === 'check') input.checked = v === true; else input.value = v ?? '';
        if (dist && f.label === 'Destino' && n > 0) input.placeholder = '↑ mismo destino';
        input.disabled = !editable() || !!f.locked;
        lab.append(input); grid.append(lab);
        // N.º de lote al lado del destino: lo que va a un recipiente es un lote.
        if (dist && f.label === 'Destino') {
          const ll = e('label', 'N.º de lote', 'v7-campo om-lote-campo');
          const li = e('input'); li.dataset.loteFila = String(n); li.value = lotesFila[n] ?? ''; li.maxLength = 5; li.inputMode = 'numeric';
          li.placeholder = 'AANNN'; li.title = 'Año (2) + correlativo (3). Ej.: 26001. Mismo destino = mismo lote.';
          li.disabled = !editable(); ll.append(li); grid.append(ll);
        }
      }
      if (dist) fila++;
      sec.append(grid); body.append(sec);
    }
    cuerpo.replaceChildren(body);
    pintarResumen();
  }
  function leer() {
    const formulario = {}, lotesFila = [];
    cuerpo.querySelectorAll('[data-ref]').forEach(i => { formulario[i.dataset.ref] = i.type === 'checkbox' ? i.checked : i.value.trim(); });
    cuerpo.querySelectorAll('[data-lote-fila]').forEach(i => { lotesFila[Number(i.dataset.loteFila)] = i.value.trim(); });
    return { formulario, lotes_fila: lotesFila };
  }
  function pintarResumen() {
    const { formulario, lotes_fila } = leer();
    const { grupos: gs, error: err } = agrupar(descargasDe(tipo, formulario, lotes_fila));
    resumen.textContent = err ? err : gs.length
      ? 'Lotes: ' + gs.map(g => (g.descargas.find(d => d.lote)?.lote || 'sin número') + ' → ' + g.destino + ' (' + g.descargas.length + (g.descargas.length === 1 ? ' fila)' : ' filas)')).join(' · ')
      : 'Completá la distribución por vasija: cada destino es un lote.';
    resumen.dataset.error = err ? 'true' : '';
  }
  function cambio() { sucia = true; generar.disabled = true; pintarResumen(); }

  function abrir(x, yaAbierta = false) {
    actual = x; sucia = false; error.textContent = '';
    tipo = FORMULARIOS.some(([id]) => id === x?.tipo) ? x.tipo : FORMULARIOS[0][0];
    $('orden-molienda-titulo').textContent = 'Orden de molienda N.º ' + (x?.numero ?? '');
    $('orden-molienda-id').textContent = [x?.variedad, x?.distrito, x?.proyecto, x?.vinedo, x?.ct, x?.clon, x?.id_texto, x?.organico_convencional, x?.origen].filter(Boolean).join(' · ') || 'Sin Información ID';
    const sel = $('orden-molienda-tipo'); sel.value = tipo; sel.disabled = !editable();
    pintar();
    resultados.replaceChildren();
    if (x?.lotes?.length) {
      resultados.append(e('p', 'Lotes generados:', 'om-res-tit'));
      for (const l of x.lotes) resultados.append(boton(`Lote ${l.lote} · ${l.destino}`, async () => {
        dialog.close(); try { await abrirLote(l.periodo_id); } catch (err) { aviso(err.message, true); } }, 'ci-btn om-lote-btn'));
    }
    guardar.hidden = !editable();
    generar.hidden = !editable() || !(x?.descargas || []).length;
    generar.disabled = false;
    if (!yaAbierta) dialog.showModal();
  }
  async function abrirId(id) { abrir(await api('/ordenes-molienda/' + id)); }

  async function cargar() {
    try {
      const { ordenes } = await api('/ordenes-molienda');
      lista.replaceChildren();
      if (!ordenes.length) { lista.append(e('p', 'Todavía no hay órdenes. Tocá “+ Precargar” para empezar por el N.º de orden.', 'muted')); return; }
      for (const o of ordenes) {
        const l = (o.lotes || []).length, dest = agrupar(o.descargas || []).grupos.length;
        const card = boton('', () => abrirId(o.id).catch(err => aviso(err.message, true)), 'om-orden');
        card.append(e('strong', 'Orden ' + o.numero), e('span', [o.variedad, o.vinedo, o.id_texto].filter(Boolean).join(' · ') || String(o.campania), 'muted'),
          e('span', dest ? `${dest} ${dest === 1 ? 'destino' : 'destinos'} en la distribución` : 'Falta la distribución por vasija'),
          e('span', l ? `✓ ${l} ${l === 1 ? 'lote generado' : 'lotes generados'}` : 'Falta confirmar la distribución', l ? 'om-estado ok' : 'om-estado pend'));
        lista.append(card);
      }
    } catch (err) { lista.replaceChildren(e('p', err.message, 'muted')); }
  }

  form.onsubmit = async ev => {
    ev.preventDefault();
    if (!editable() || guardando || !actual) return;
    guardando = guardar.disabled = true; error.textContent = '';
    try {
      const { formulario, lotes_fila } = leer();
      const idCampos = Object.fromEntries(['variedad', 'distrito', 'proyecto', 'vinedo', 'ct', 'clon', 'id_texto', 'organico_convencional', 'origen'].map(k => [k, actual[k] ?? '']));
      await api('/ordenes-molienda/' + actual.id, { numero: actual.numero, campania: actual.campania, ...idCampos, tipo, formulario, lotes_fila,
        descargas: descargasDe(tipo, formulario, lotes_fila), version: actual.version });
      abrir(await api('/ordenes-molienda/' + actual.id), true);
      aviso('Orden de molienda guardada.');
      await cargar();
    } catch (err) { error.textContent = err.message; }
    finally { guardando = guardar.disabled = false; }
  };
  cuerpo.addEventListener('input', cambio);
  cuerpo.addEventListener('change', cambio);
  $('orden-molienda-tipo').onchange = ev => { actual = { ...actual, ...leer() }; tipo = ev.target.value; pintar(); cambio(); };
  generar.onclick = async () => {
    if (guardando || !editable() || !actual?.id) return;
    if (sucia) { error.textContent = 'Guardá los cambios antes de generar los lotes.'; return; }
    const { grupos: gs } = agrupar(actual.descargas || []);
    if (!await confirmar({ titulo: 'Confirmar distribución', texto: `Se generan ${gs.length} ${gs.length === 1 ? 'lote' : 'lotes'}: ${gs.map(g => (g.descargas.find(d => d.lote)?.lote || 'próximo libre') + ' → ' + g.destino).join(', ')}. Cada uno hereda la Información ID de la precarga.`, si: 'Generar lotes', no: 'Volver' })) return;
    guardando = generar.disabled = guardar.disabled = true;
    try {
      const res = await api('/ordenes-molienda/' + actual.id + '/generar-lotes', { version: actual.version });
      abrir(res, true);
      await cargar();
      aviso(res.avisos?.length ? res.avisos.join(' ') : 'Lotes generados: el seguimiento de análisis sigue lote por lote.', !!res.avisos?.length);
    } catch (err) { error.textContent = err.message; }
    finally { guardando = generar.disabled = guardar.disabled = false; }
  };
  dialog.addEventListener('cancel', ev => { if (guardando) ev.preventDefault(); });
  $('orden-molienda-cerrar').onclick = () => { if (!guardando) dialog.close(); };
  cargar();
  return { cargar, abrirId };
}
