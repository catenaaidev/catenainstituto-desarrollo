/* ===== Órdenes de trabajo — reordenar la Guía arrastrando =====
 * Funciona con mouse y con el dedo (Pointer Events, no el drag nativo de HTML5,
 * que en el celular no existe) y con teclado (↑ / ↓ sobre el agarre; los
 * botones ▲ ▼ siguen). El orden se guarda como siempre: la operación
 * `mover-a` de guia.js, relativa a otro renglón, vía guia-sync (con versión
 * del servidor: si otro movió antes, se re-aplica sobre lo suyo). */
'use strict';

/** Dónde cae un renglón soltado a la altura `y`. `filas`: [{id, top, height}] en
 * el orden en que se ven. Devuelve {destino, posicion:'antes'|'despues'} o null
 * si no hay otro renglón. Puro: lo prueba test/ordenes-guia-arrastre. */
export function destinoDeSoltado(filas, y, idOrigen){
  const otras = (filas || []).filter(f => f.id !== idOrigen);
  if (!otras.length) return null;
  for (const f of otras) if (y < f.top + f.height / 2) return { destino: f.id, posicion: 'antes' };
  return { destino: otras[otras.length - 1].id, posicion: 'despues' };
}

const BORDE_SCROLL = 70, PASO_SCROLL = 14;

/** Cuelga el arrastre de `vista`. `hoja`: el contenedor de los renglones (.gt-r[data-id]).
 * alSoltar(id, destino, posicion); alEstado(id|null) avisa si hay un arrastre en curso
 * (la vista no repinta mientras tanto); puedeEditar() se consulta en cada gesto. */
export function cablearArrastre(vista, hoja, { alSoltar, alEstado = () => {}, puedeEditar, alMoverConTeclado }){
  let id = null, fila = null, ultimo = null, scroll = 0;
  const filas = () => [...hoja.querySelectorAll('.gt-r[data-id]')];
  const limpiar = () => hoja.querySelectorAll('.gt-antes,.gt-despues,.gt-arrastrando').forEach(r => r.classList.remove('gt-antes', 'gt-despues', 'gt-arrastrando'));
  const rects = () => filas().map(r => { const b = r.getBoundingClientRect(); return { id: r.dataset.id, top: b.top, height: b.height }; });

  function marcar(y){
    hoja.querySelectorAll('.gt-antes,.gt-despues').forEach(r => r.classList.remove('gt-antes', 'gt-despues'));
    ultimo = destinoDeSoltado(rects(), y, id);
    if (!ultimo) return;
    hoja.querySelector(`.gt-r[data-id="${CSS.escape(ultimo.destino)}"]`)?.classList.add('gt-' + ultimo.posicion);
  }
  function autoscroll(y){
    cancelAnimationFrame(scroll);
    const alto = window.innerHeight;
    const dy = y < BORDE_SCROLL ? -PASO_SCROLL : y > alto - BORDE_SCROLL ? PASO_SCROLL : 0;
    if (!dy) return;
    const paso = () => { window.scrollBy(0, dy); marcar(y); scroll = requestAnimationFrame(paso); };
    scroll = requestAnimationFrame(paso);
  }
  function terminar(soltar){
    cancelAnimationFrame(scroll);
    const destino = ultimo;
    const quien = id;
    id = null; fila = null; ultimo = null;
    limpiar();
    alEstado(null);
    if (soltar && destino && quien) alSoltar(quien, destino.destino, destino.posicion);
  }

  vista.addEventListener('pointerdown', e => {
    const g = e.target.closest?.('.gt-agarre');
    if (!g || !hoja.contains(g) || !puedeEditar() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    fila = g.closest('.gt-r[data-id]');
    if (!fila) return;
    e.preventDefault();                      // sin selección de texto ni scroll táctil
    id = fila.dataset.id;
    if (document.activeElement?.isContentEditable) document.activeElement.blur();
    g.setPointerCapture?.(e.pointerId);
    fila.classList.add('gt-arrastrando');
    alEstado(id);
  });
  vista.addEventListener('pointermove', e => {
    if (!id) return;
    e.preventDefault();
    marcar(e.clientY);
    autoscroll(e.clientY);
  });
  vista.addEventListener('pointerup', () => { if (id) terminar(true); });
  vista.addEventListener('pointercancel', () => { if (id) terminar(false); });
  vista.addEventListener('keydown', e => {
    if (e.key === 'Escape' && id){ terminar(false); return; }
    const g = e.target.closest?.('.gt-agarre');
    if (!g || !puedeEditar() || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    alMoverConTeclado?.(g.dataset.id, e.key === 'ArrowUp' ? -1 : 1);
  });
}
