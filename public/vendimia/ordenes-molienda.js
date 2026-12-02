// Orden de molienda: precarga por número de orden. Cada DESTINO (tacho) es una
// tarjeta con los camiones que descargaron ahí; cada tarjeta es un lote para el
// seguimiento de análisis. Un destino nuevo = un lote nuevo.
const e = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = text; if (cls) n.className = cls; return n; };
const boton = (text, fn, cls = 'ci-btn') => { const b = e('button', text, cls); b.type = 'button'; b.onclick = fn; return b; };
function campo(titulo, name, valor = '', extra = {}) {
  const l = e('label', null, 'v7-campo'); l.append(e('span', titulo));
  const i = e('input'); i.name = name; i.value = valor ?? ''; Object.assign(i, extra); l.append(i); return l;
}

/** Lo mismo que el servidor: destino vacío hereda el de arriba; mismo tacho = mismo lote. */
export function agrupar(descargas) {
  const grupos = []; let anterior = '';
  for (const [i, d] of descargas.entries()) {
    const destino = String(d.destino || '').trim() || anterior;
    if (!destino) return { grupos: [], error: `La descarga ${i + 1} no tiene destino.` };
    anterior = destino;
    const clave = destino.toLowerCase().replace(/\s+/g, '');
    let g = grupos.find(x => x.clave === clave);
    if (!g) grupos.push(g = { destino, clave, descargas: [] });
    g.descargas.push(d);
  }
  return { grupos };
}

export function iniciarOrdenesMolienda({ api, escribe, aviso, hoy, confirmar, abrirLote }) {
  const $ = id => document.getElementById(id);
  const lista = $('ordenes-molienda-lista'), dialog = $('orden-molienda-dialog'), form = $('orden-molienda-form');
  const destinos = $('orden-molienda-destinos'), resumen = $('orden-molienda-previa'), error = $('orden-molienda-error');
  const guardar = $('orden-molienda-guardar'), generar = $('orden-molienda-generar'), resultados = $('orden-molienda-resultados');
  let actual = null, guardando = false, sucia = false;
  const editable = () => escribe && !(actual?.lotes?.length);

  // ---------- un camión dentro de un destino ----------
  function camion(cont, d = {}) {
    const c = e('div', null, 'om-camion'); c.dataset.id = d.id || crypto.randomUUID();
    const principales = e('div', null, 'om-camion-fila');
    const estr = e('div', null, 'om-estrujado'); estr.append(e('span', 'Estrujado'));
    const seg = e('div', null, 'v7-seg'); const oculto = e('input'); oculto.type = 'hidden'; oculto.name = 'estrujado'; oculto.value = d.estrujado || '';
    for (const v of ['SI', 'NO']) { const b = boton(v === 'SI' ? 'Sí' : 'No', () => { oculto.value = oculto.value === v ? '' : v; pintarSeg(); cambio(); }, ''); b.dataset.v = v; seg.append(b); }
    const pintarSeg = () => seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === oculto.value)));
    pintarSeg(); estr.append(seg, oculto);
    principales.append(
      campo('Camión / patente', 'camion', d.camion, { maxLength: 50, placeholder: 'AB 123 CD' }),
      campo('Parcela', 'parcela', d.parcela, { maxLength: 80 }),
      campo('Bins descobajado / transporte', 'bins_descobajado', d.bins_descobajado, { maxLength: 80, placeholder: '1 chasis, 1 tina…' }),
      estr,
      campo('SO₂ 1030 (mL)', 'so2', d.so2, { inputMode: 'decimal', maxLength: 24 }));
    const ok = e('label', null, 'om-ok'); const okc = e('input'); okc.type = 'checkbox'; okc.name = 'ok'; okc.checked = !!d.ok; ok.append(okc, e('span', 'OK'));
    principales.append(ok);
    const mas = e('details', null, 'om-mas'); mas.append(e('summary', 'Más datos'));
    const grid = e('div', null, 'v7-campos');
    const adic = e('label', null, 'om-check'); const adc = e('input'); adc.type = 'checkbox'; adc.name = 'so2_adicional'; adc.checked = !!d.so2_adicional; adic.append(adc, e('span', 'SO₂ adicional'));
    grid.append(campo('N.º de pesada', 'pesada', d.pesada, { maxLength: 50 }), campo('Kg', 'kg', d.kg, { inputMode: 'decimal', maxLength: 24 }),
      campo('Bins racimo entero', 'bins_racimo', d.bins_racimo, { maxLength: 80 }), campo('Observaciones / merma', 'observaciones', d.observaciones, { maxLength: 500 }), adic);
    mas.append(grid);
    if ([d.pesada, d.kg, d.bins_racimo, d.observaciones, d.so2_adicional].some(Boolean)) mas.open = true;
    c.append(principales, mas);
    if (editable()) c.append(boton('✕', () => { c.remove(); numerar(); cambio(); }, 'om-quitar'));
    else c.querySelectorAll('input,button').forEach(x => { if (!x.classList.contains('om-quitar')) x.disabled = true; });
    c.querySelector('.om-quitar')?.setAttribute('aria-label', 'Quitar este camión');
    cont.append(c); return c;
  }

  // ---------- un destino (tacho) = un lote ----------
  function destino(nombre = '', camiones = [{}]) {
    const card = e('section', null, 'v7-card om-tacho');
    const cab = e('header', null, 'om-tacho-cab');
    const etiqueta = e('span', '', 'om-lote-n');
    const loteIni = camiones.map(d => d.lote).find(Boolean) || '';
    const lote = campo('N.º de lote (AANNN)', 'lote_destino', loteIni, { maxLength: 5, inputMode: 'numeric', pattern: '\\d{5}', title: 'Año (2) + correlativo (3). Ej.: 26001' });
    lote.classList.add('om-lote-campo');
    const dest = campo('Destino (tacho / vasija)', 'destino', nombre, { maxLength: 80, placeholder: 'T 205', required: true });
    dest.classList.add('om-destino');
    const cuenta = e('span', '', 'om-cuenta');
    cab.append(etiqueta, lote, dest, cuenta);
    const cont = e('div', null, 'om-camiones');
    card.append(cab, cont);
    for (const d of camiones) camion(cont, d);
    if (editable()) {
      const pie = e('div', null, 'om-tacho-pie');
      pie.append(boton('+ Agregar camión a este destino', () => {
        const ult = cont.lastElementChild;   // la parcela suele repetirse: se copia
        const c = camion(cont, { parcela: ult?.querySelector('[name=parcela]')?.value || '' });
        c.querySelector('[name=camion]').focus(); numerar(); cambio();
      }), boton('Quitar destino', async () => {
        if (cont.children.length > 1 && !await confirmar({ titulo: 'Quitar destino', texto: 'Se quitan también sus ' + cont.children.length + ' camiones.', si: 'Quitar', no: 'Volver', peligro: true })) return;
        card.remove(); numerar(); cambio();
      }, 'ci-btn chico om-quitar-dest'));
      card.append(pie);
    } else { dest.querySelector('input').disabled = true; lote.querySelector('input').disabled = true; }
    destinos.append(card); numerar(); return card;
  }

  // Las mismas sugerencias del maestro de Lotes que usa la precarga.
  let maestroCargado = false;
  async function cargarMaestro() {
    if (maestroCargado) return;
    try {
      const m = await api('/identificacion');
      for (const [k, vals] of Object.entries(m.catalogos || {})) {
        const d = document.getElementById('maestro-' + k);
        if (d && !d.children.length) d.replaceChildren(...vals.map(v => { const o = e('option'); o.value = v; return o; }));
      }
      maestroCargado = true;
    } catch {}
  }
  // Sugerencia: el próximo correlativo libre del año, para los destinos sin lote escrito.
  let sugerido = null;
  async function sugerir() {
    if (!editable()) return;
    try {
      const anio = Number(form.elements.campania.value) || Number(hoy().slice(0, 4));
      const { lote } = await api('/siguiente?anio=' + anio);
      sugerido = /^\d{5}$/.test(lote) ? lote : null; numerar();
    } catch { sugerido = null; }
  }
  function numerar() {
    const cards = [...destinos.children];
    let prox = sugerido ? Number(sugerido.slice(2)) : null;
    const usados = new Set(cards.map(c => c.querySelector('[name=lote_destino]').value.trim()).filter(Boolean));
    for (const c of cards) {
      const i = c.querySelector('[name=lote_destino]');
      if (i.value.trim() || prox === null) { i.placeholder = ''; continue; }
      while (usados.has(sugerido.slice(0, 2) + String(prox).padStart(3, '0'))) prox++;
      i.placeholder = sugerido.slice(0, 2) + String(prox).padStart(3, '0'); prox++;
    }
    cards.forEach((c, i) => {
      const n = c.querySelector('.om-camiones').children.length;
      c.querySelector('.om-lote-n').textContent = 'Destino ' + (i + 1);
      c.querySelector('.om-cuenta').textContent = n + (n === 1 ? ' camión' : ' camiones');
    });
    const camiones = cards.reduce((s, c) => s + c.querySelector('.om-camiones').children.length, 0);
    resumen.textContent = cards.length ? `${cards.length} ${cards.length === 1 ? 'destino' : 'destinos'} → ${cards.length} ${cards.length === 1 ? 'lote' : 'lotes'} · ${camiones} ${camiones === 1 ? 'camión' : 'camiones'}` : 'Agregá un destino para empezar.';
  }
  function cambio() { sucia = true; generar.disabled = true; }

  const leer = () => [...destinos.children].flatMap(card => {
    const dest = card.querySelector('[name=destino]').value.trim(), lote = card.querySelector('[name=lote_destino]').value.trim();
    return [...card.querySelectorAll('.om-camion')].map(c => ({ id: c.dataset.id, destino: dest, lote,
      ...Object.fromEntries([...c.querySelectorAll('[name]')].map(x => [x.name, x.type === 'checkbox' ? x.checked : x.value.trim()])) }));
  }).filter(d => ['camion', 'parcela', 'bins_descobajado', 'so2', 'pesada', 'kg', 'bins_racimo', 'observaciones', 'estrujado'].some(k => d[k]));

  function abrir(x, yaAbierta = false) {
    actual = x; sucia = false; form.reset(); error.textContent = '';
    const f = form.elements;
    f.numero.value = x?.numero ?? ''; f.campania.value = x?.campania ?? hoy().slice(0, 4);
    for (const k of ['variedad','distrito','proyecto','vinedo','ct','clon','id_texto','organico_convencional','origen']) f[k].value = x?.[k] ?? '';
    cargarMaestro();
    form.querySelectorAll('.om-cab input, .om-cab select').forEach(i => { i.disabled = !editable(); });
    destinos.replaceChildren();
    const { grupos } = agrupar(x?.descargas ?? []);
    for (const g of grupos) destino(g.destino, g.descargas);
    if (!grupos.length && editable()) destino();
    numerar(); sugerir();
    resultados.replaceChildren();
    if (x?.lotes?.length) {
      resultados.append(e('p', 'Lotes generados:', 'om-res-tit'));
      for (const l of x.lotes) resultados.append(boton(`Lote ${l.lote} · ${l.destino}`, async () => {
        dialog.close(); try { await abrirLote(l.periodo_id); } catch (err) { aviso(err.message, true); } }, 'ci-btn om-lote-btn'));
    }
    guardar.hidden = $('orden-molienda-agregar').hidden = !editable();
    generar.hidden = !editable() || !x?.id || !(x.descargas || []).length;
    generar.disabled = false;
    if (!yaAbierta) dialog.showModal();
    if (editable() && !x) f.numero.focus();
  }

  async function cargar() {
    try {
      const { ordenes } = await api('/ordenes-molienda');
      lista.replaceChildren();
      if (!ordenes.length) { lista.append(e('p', 'Todavía no hay órdenes de molienda. Tocá “+ Orden de molienda” para cargar la primera.', 'muted')); return; }
      for (const o of ordenes) {
        const n = (o.descargas || []).length, l = (o.lotes || []).length, dest = agrupar(o.descargas || []).grupos.length;
        const card = boton('', async () => { try { abrir(await api('/ordenes-molienda/' + o.id)); } catch (err) { aviso(err.message, true); } }, 'om-orden');
        card.append(e('strong', 'OM ' + o.numero), e('span', [o.variedad, o.vinedo, o.id_texto].filter(Boolean).join(' · ') || String(o.campania), 'muted'),
          e('span', `${n} ${n === 1 ? 'camión' : 'camiones'} · ${dest} ${dest === 1 ? 'destino' : 'destinos'}`),
          e('span', l ? `✓ ${l} ${l === 1 ? 'lote generado' : 'lotes generados'}` : 'Falta confirmar la distribución', l ? 'om-estado ok' : 'om-estado pend'));
        lista.append(card);
      }
    } catch (err) { lista.replaceChildren(e('p', err.message, 'muted')); }
  }

  form.onsubmit = async ev => {
    ev.preventDefault();
    if (!editable() || guardando) return;
    const sinDestino = [...destinos.querySelectorAll('[name=destino]')].find(i => !i.value.trim());
    if (sinDestino) { error.textContent = 'Falta el destino de un lote.'; sinDestino.focus(); return; }
    guardando = guardar.disabled = true; error.textContent = '';
    try {
      const f = form.elements;
      const g = await api('/ordenes-molienda' + (actual?.id ? '/' + actual.id : ''), {
        numero: f.numero.value.trim(), campania: Number(f.campania.value),
        ...Object.fromEntries(['variedad','distrito','proyecto','vinedo','ct','clon','id_texto','organico_convencional','origen'].map(k => [k, f[k].value.trim()])), descargas: leer(), ...(actual?.id ? { version: actual.version } : {}) });
      abrir(await api('/ordenes-molienda/' + g.id), true);
      aviso('Orden guardada. Cuando esté completa, tocá “Confirmar y generar lotes”.');
      await cargar();
    } catch (err) { error.textContent = err.message; }
    finally { guardando = guardar.disabled = false; }
  };
  form.addEventListener('input', ev => { cambio(); if (ev.target.name === 'lote_destino' || ev.target.name === 'campania') { if (ev.target.name === 'campania') sugerir(); else numerar(); } });
  generar.onclick = async () => {
    if (guardando || !editable() || !actual?.id) return;
    if (sucia) { error.textContent = 'Guardá los cambios antes de generar los lotes.'; return; }
    const { grupos } = agrupar(actual.descargas || []);
    if (!await confirmar({ titulo: 'Confirmar distribución', texto: `Se generan ${grupos.length} ${grupos.length === 1 ? 'lote' : 'lotes'}: ${grupos.map(g => (g.descargas.find(d => d.lote)?.lote || 'próximo libre') + ' → ' + g.destino).join(', ')}. Después la orden queda cerrada.`, si: 'Generar lotes', no: 'Volver' })) return;
    guardando = generar.disabled = guardar.disabled = true;
    try {
      const res = await api('/ordenes-molienda/' + actual.id + '/generar-lotes', { version: actual.version });
      abrir(res, true);
      await cargar();
      aviso(res.avisos?.length ? res.avisos.join(' ') : 'Lotes generados y dados de alta en Lotes: el seguimiento de análisis sigue lote por lote.', !!res.avisos?.length);
    } catch (err) { error.textContent = err.message; }
    finally { guardando = generar.disabled = guardar.disabled = false; }
  };
  dialog.addEventListener('cancel', ev => { if (guardando) ev.preventDefault(); });
  $('orden-molienda-cerrar').onclick = () => { if (!guardando) dialog.close(); };
  $('orden-molienda-agregar').onclick = () => { destino().querySelector('[name=destino]').focus(); cambio(); };
  $('nueva-orden-molienda').onclick = () => { if (!escribe) { aviso('Tu perfil permite consultar, no cargar órdenes.', true); return; } abrir(null); };
  cargar();
  return { cargar };
}
