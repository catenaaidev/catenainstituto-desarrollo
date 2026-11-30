/* ===== Recorridos guiados ("¿Cómo se usa?") =====
 * Motor de tour sin dependencias. Resalta un elemento, muestra una burbuja con
 * título y texto y deja ir Anterior / Siguiente / Salir (también con Esc y las
 * flechas). NO modifica datos: una capa transparente tapa la pantalla y nadie
 * hace clic por vos. Lo único que se mueve solo es la navegación pura:
 *   ir:   '#analisis'            cambia de pantalla por el hash (sin entradas
 *                                nuevas en el historial) y al salir vuelve a
 *                                la pantalla en la que estabas.
 *   clic: '#tabs button[...]'    clic en una pestaña (solo navegación).
 * Un paso cuyo elemento no existe o está oculto se salta solo.
 *
 * Los pasos de cada pantalla están en shared/demos.js (window.CIWDemosDef).
 * Este archivo trae la lógica pura (testeada en test/demo.test.mjs) y, si hay
 * document, el botón flotante y el dibujo. El estilo está en shared/demo.css,
 * que este script engancha solo (no todas las pantallas cargan ciw.css). */
(function (root) {
  'use strict';

  /* ---------- Lógica pura ---------- */

  /** Pantalla (clave de CIWDemosDef) que corresponde a una ruta. */
  function pantallaDeRuta(ruta) {
    var p = String(ruta || '/').split('?')[0].split('#')[0];
    var m = /^\/(prensas|lotes|barriles|vendimia|inventario|insumos|etiquetas|ordenes)(\/|$)/.exec(p);
    if (m) return m[1];
    return p === '/' || p === '/index.html' ? 'menu' : null;
  }

  /** Pasos que se pueden mostrar: los que no apuntan a nada (intro) o cuyo
   *  elemento existe según `existe(paso)`. */
  function filtrarPasos(pasos, existe) {
    return (pasos || []).filter(function (p) { return !p.el || existe(p); });
  }

  /** Índice al que lleva moverse `dir` (+1 / -1) desde `actual`; -1 si no hay. */
  function indiceVecino(actual, dir, total) {
    var n = actual + (dir < 0 ? -1 : 1);
    return n >= 0 && n < total ? n : -1;
  }

  /** El primero de `candidatos` que `esVisible` acepta (o null). */
  function elegirVisible(candidatos, esVisible) {
    for (var i = 0; i < candidatos.length; i++) if (esVisible(candidatos[i])) return candidatos[i];
    return null;
  }

  /** Un recorrido es válido si tiene id, título y al menos un paso con título y texto. */
  function recorridoValido(r) {
    return !!(r && r.id && r.titulo && Array.isArray(r.pasos) && r.pasos.length &&
      r.pasos.every(function (p) { return p && p.titulo && p.texto; }));
  }

  var PREFIJO = 'ciw_demo_visto:';
  function claveVisto(pantalla, id) { return PREFIJO + pantalla + ':' + id; }
  function leerVisto(storage, pantalla, id) {
    try { return !!(storage && storage.getItem(claveVisto(pantalla, id))); } catch (e) { return false; }
  }
  function marcarVisto(storage, pantalla, id) {
    try { storage.setItem(claveVisto(pantalla, id), '1'); return true; } catch (e) { return false; }
  }
  /** ¿Queda algún recorrido de esta pantalla sin ver? */
  function hayPendientes(storage, pantalla, recorridos) {
    return (recorridos || []).some(function (r) { return !leerVisto(storage, pantalla, r.id); });
  }

  var api = {
    pantallaDeRuta: pantallaDeRuta, filtrarPasos: filtrarPasos, indiceVecino: indiceVecino,
    elegirVisible: elegirVisible, recorridoValido: recorridoValido, claveVisto: claveVisto,
    leerVisto: leerVisto, marcarVisto: marcarVisto, hayPendientes: hayPendientes,
  };
  root.CIWDemo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  var d = root.document;
  if (!d || !d.createElement || !root.location) return;

  /* ---------- Navegador ---------- */

  var Z = 2147483000;
  var storage = null;
  try { storage = root.localStorage; } catch (e) { storage = null; }

  function engancharCss() {
    if (d.getElementById('ciw-demo-css')) return;
    var l = d.createElement('link');
    l.id = 'ciw-demo-css'; l.rel = 'stylesheet'; l.href = '/shared/demo.css?v=1';
    d.head.appendChild(l);
  }

  function visible(el) {
    if (!el || !el.getClientRects || !el.getClientRects().length) return false;
    var r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    var cs = root.getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }

  /** El primer elemento visible que cumple el selector (puede ser una lista con comas). */
  function buscar(sel) {
    if (!sel) return null;
    var lista;
    try { lista = Array.prototype.slice.call(d.querySelectorAll(sel)); } catch (e) { return null; }
    return elegirVisible(lista, visible);
  }

  var estado = null; // recorrido en curso

  function esperar(ms) { return new Promise(function (ok) { root.setTimeout(ok, ms); }); }

  /** Navegación pura entre pantallas: por hash, sin ensuciar el historial. */
  function irAHash(h) {
    var url = root.location.pathname + root.location.search + (h || '');
    try { root.history.replaceState(null, '', url); } catch (e) { return; }
    try { root.dispatchEvent(new root.PopStateEvent('popstate')); } catch (e) { /* sin popstate: nada */ }
  }

  async function prepararPaso(p) {
    if (p.ir && root.location.hash !== p.ir) { irAHash(p.ir); estado.navego = true; }
    else if (p.clic) {
      var b = null;
      try { b = d.querySelector(p.clic); } catch (e) { b = null; }
      if (b && !b.disabled) b.click();
    }
    if (!p.el) return null;
    // La pantalla nueva se dibuja con los datos: se espera un rato a que aparezca.
    for (var i = 0; i < 12; i++) {
      var el = buscar(p.el);
      if (el) return el;
      await esperar(p.ir || p.clic ? 150 : 40);
    }
    return null;
  }

  function dibujar() {
    var v = d.createElement('div'); v.className = 'ciw-demo-velo'; v.style.zIndex = Z;
    var f = d.createElement('div'); f.className = 'ciw-demo-foco'; f.style.zIndex = Z + 1; f.hidden = true;
    var b = d.createElement('div'); b.className = 'ciw-demo-burbuja'; b.style.zIndex = Z + 2;
    b.setAttribute('role', 'dialog'); b.setAttribute('aria-modal', 'true');
    b.setAttribute('aria-labelledby', 'ciw-demo-tit'); b.setAttribute('aria-describedby', 'ciw-demo-txt');
    b.tabIndex = -1;
    b.innerHTML =
      '<div class="ciw-demo-prog" id="ciw-demo-prog"></div>' +
      '<h2 class="ciw-demo-tit" id="ciw-demo-tit"></h2>' +
      '<p class="ciw-demo-txt" id="ciw-demo-txt"></p>' +
      '<div class="ciw-demo-acc">' +
      '<button type="button" class="ciw-demo-btn ciw-demo-salir" data-a="salir">Salir</button>' +
      '<span class="ciw-demo-esp"></span>' +
      '<button type="button" class="ciw-demo-btn" data-a="ant">Anterior</button>' +
      '<button type="button" class="ciw-demo-btn ciw-demo-prim" data-a="sig">Siguiente</button>' +
      '</div>';
    d.body.appendChild(v); d.body.appendChild(f); d.body.appendChild(b);
    return { velo: v, foco: f, burbuja: b };
  }

  function posicionar() {
    if (!estado) return;
    var b = estado.nodos.burbuja, f = estado.nodos.foco, el = estado.elActual;
    var vw = root.innerWidth, vh = root.innerHeight;
    if (!el || !visible(el)) { f.hidden = true; b.classList.add('centrada'); b.style.left = b.style.top = ''; return; }
    var r = el.getBoundingClientRect(), pad = 6;
    f.hidden = false;
    f.style.left = (r.left - pad) + 'px'; f.style.top = (r.top - pad) + 'px';
    f.style.width = (r.width + pad * 2) + 'px'; f.style.height = (r.height + pad * 2) + 'px';
    if (vw <= 640) { b.classList.remove('centrada'); b.style.left = b.style.top = ''; return; } // en el celular va abajo, fija
    b.classList.remove('centrada');
    var bw = Math.min(b.offsetWidth || 340, vw - 16), bh = b.offsetHeight || 180;
    var x = Math.max(8, Math.min(r.left, vw - bw - 8));
    var y;
    if (r.bottom + pad + 12 + bh <= vh - 8) y = r.bottom + pad + 12;
    else if (r.top - pad - 12 - bh >= 8) y = r.top - pad - 12 - bh;
    else y = Math.max(8, vh - bh - 12); // el elemento es muy alto: la burbuja queda abajo
    b.style.left = x + 'px'; b.style.top = y + 'px';
  }

  var raf = 0;
  function pedirPosicion() {
    if (raf) return;
    raf = root.requestAnimationFrame(function () { raf = 0; posicionar(); });
  }

  function llevarAVista(el) {
    try { el.scrollIntoView({ block: root.innerWidth <= 640 ? 'start' : 'center', inline: 'nearest', behavior: 'instant' }); }
    catch (e) { try { el.scrollIntoView(); } catch (e2) { /* sin scroll */ } }
    if (root.innerWidth <= 640) { try { root.scrollBy({ top: -90, behavior: 'instant' }); } catch (e) { /* sin scroll */ } }
  }

  /** Muestra el paso `i`; si no se puede, sigue hacia `dir`. Devuelve false si no quedó ninguno. */
  async function mostrar(i, dir) {
    var e = estado; if (!e) return false;
    var pasos = e.rec.pasos;
    while (i >= 0 && i < pasos.length) {
      var token = ++e.token;
      var p = pasos[i];
      var el = await prepararPaso(p);
      if (!estado || estado !== e || token !== e.token) return true; // cerraron o pidieron otro mientras tanto
      if (p.el && !el) { e.saltados[i] = true; i += dir; continue; }
      e.saltados[i] = false;
      e.i = i; e.elActual = el;
      pintar(p, i);
      if (el) llevarAVista(el);
      posicionar();
      root.setTimeout(posicionar, 120);
      return true;
    }
    return false;
  }

  function pintar(p, i) {
    var n = estado.nodos.burbuja;
    var total = estado.rec.pasos.length - estado.saltados.filter(Boolean).length;
    var k = 0; for (var j = 0; j <= i; j++) if (!estado.saltados[j]) k++;
    n.querySelector('#ciw-demo-prog').textContent = (estado.rec.titulo || '') + ' · paso ' + k + ' de ' + total;
    n.querySelector('#ciw-demo-tit').textContent = p.titulo;
    n.querySelector('#ciw-demo-txt').textContent = p.texto;
    var ant = n.querySelector('[data-a="ant"]'), sig = n.querySelector('[data-a="sig"]');
    ant.disabled = !estado.pila.length;
    sig.textContent = i >= estado.rec.pasos.length - 1 ? 'Listo' : 'Siguiente';
    sig.focus();
  }

  async function mover(dir) {
    var e = estado; if (!e) return;
    if (dir > 0) {
      var prox = indiceVecino(e.i, 1, e.rec.pasos.length);
      if (prox < 0) return cerrar(true);
      e.pila.push(e.i);
      if (!(await mostrar(prox, 1))) { e.pila.pop(); if (estado === e) cerrar(true); }
    } else if (e.pila.length) {
      var antes = e.pila.pop();
      if (!(await mostrar(antes, -1))) e.pila.push(antes);
    }
  }

  function teclado(ev) {
    if (!estado) return;
    var k = ev.key;
    if (k === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); cerrar(false); }
    else if (k === 'ArrowRight' || k === 'ArrowDown') { ev.preventDefault(); ev.stopImmediatePropagation(); mover(1); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp') { ev.preventDefault(); ev.stopImmediatePropagation(); mover(-1); }
    else if (k === 'Tab') { // el foco no se escapa de la burbuja
      var bs = Array.prototype.filter.call(estado.nodos.burbuja.querySelectorAll('button'), function (x) { return !x.disabled; });
      if (!bs.length) return;
      var a = bs.indexOf(d.activeElement), n = ev.shiftKey ? a - 1 : a + 1;
      ev.preventDefault();
      bs[(n + bs.length) % bs.length].focus();
    }
  }

  function cerrar(completo) {
    var e = estado; if (!e) return;
    estado = null;
    d.removeEventListener('keydown', teclado, true);
    root.removeEventListener('resize', pedirPosicion);
    root.removeEventListener('scroll', pedirPosicion, true);
    ['velo', 'foco', 'burbuja'].forEach(function (k) { if (e.nodos[k].parentNode) e.nodos[k].parentNode.removeChild(e.nodos[k]); });
    // Vuelve a la pantalla en la que estaba (solo si el recorrido la movió).
    if (e.navego) irAHash(e.hashInicial);
    if (completo !== undefined) marcarVisto(storage, e.pantalla, e.rec.id); // salir o terminar: ya lo conoce
    if (e.foco && e.foco.focus) { try { e.foco.focus(); } catch (x) { /* sin foco */ } }
    actualizarBoton();
  }

  function iniciar(pantalla, rec) {
    if (estado) cerrar(undefined);
    cerrarMenu();
    var nodos = dibujar();
    estado = {
      pantalla: pantalla, rec: rec, i: -1, pila: [], saltados: [], token: 0, elActual: null,
      nodos: nodos, navego: false, hashInicial: root.location.hash, foco: d.activeElement,
    };
    nodos.burbuja.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('button[data-a]'); if (!b) return;
      var a = b.getAttribute('data-a');
      if (a === 'salir') cerrar(false); else if (a === 'sig') mover(1); else mover(-1);
    });
    d.addEventListener('keydown', teclado, true);
    root.addEventListener('resize', pedirPosicion);
    root.addEventListener('scroll', pedirPosicion, true);
    mostrar(0, 1).then(function (ok) { if (!ok && estado) cerrar(true); });
  }

  /* ---------- Botón flotante y menú de recorridos ---------- */

  var boton = null, menu = null, pantallaActual = null, recorridos = [];

  function cerrarMenu() {
    if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
    menu = null;
    if (boton) boton.setAttribute('aria-expanded', 'false');
  }

  function abrirMenu() {
    if (menu) { cerrarMenu(); return; }
    menu = d.createElement('div'); menu.className = 'ciw-demo-menu'; menu.style.zIndex = Z - 1;
    menu.setAttribute('role', 'menu');
    var h = '<div class="ciw-demo-menu-tit">¿Qué querés aprender?</div>';
    recorridos.forEach(function (r, n) {
      var visto = leerVisto(storage, pantallaActual, r.id);
      h += '<button type="button" role="menuitem" class="ciw-demo-op" data-n="' + n + '">' +
        '<b></b><span></span>' + (visto ? '<i>Visto</i>' : '') + '</button>';
    });
    menu.innerHTML = h;
    // Los textos se ponen como texto (no como HTML).
    Array.prototype.forEach.call(menu.querySelectorAll('.ciw-demo-op'), function (op) {
      var r = recorridos[Number(op.getAttribute('data-n'))];
      op.querySelector('b').textContent = r.titulo;
      op.querySelector('span').textContent = r.descripcion || '';
    });
    menu.addEventListener('click', function (ev) {
      var op = ev.target.closest && ev.target.closest('.ciw-demo-op'); if (!op) return;
      iniciar(pantallaActual, recorridos[Number(op.getAttribute('data-n'))]);
    });
    menu.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { ev.stopPropagation(); cerrarMenu(); boton.focus(); }
    });
    d.body.appendChild(menu);
    boton.setAttribute('aria-expanded', 'true');
    var primero = menu.querySelector('.ciw-demo-op'); if (primero) primero.focus();
  }

  function actualizarBoton() {
    if (!boton) return;
    boton.classList.toggle('nuevo', hayPendientes(storage, pantallaActual, recorridos));
  }

  function montarBoton() {
    boton = d.createElement('button');
    boton.type = 'button'; boton.className = 'ciw-demo-fab'; boton.style.zIndex = Z - 2;
    boton.setAttribute('aria-haspopup', 'true'); boton.setAttribute('aria-expanded', 'false');
    boton.setAttribute('data-no-exportar', ''); // que no salga en las copias a Excel/HTML
    boton.innerHTML = '<span aria-hidden="true">?</span><span class="ciw-demo-fab-txt">¿Cómo se usa?</span>';
    boton.title = 'Recorridos guiados de esta pantalla';
    boton.addEventListener('click', abrirMenu);
    d.body.appendChild(boton);
    d.addEventListener('click', function (ev) {
      if (menu && !menu.contains(ev.target) && !boton.contains(ev.target)) cerrarMenu();
    });
    actualizarBoton();
  }

  function arrancar() {
    pantallaActual = pantallaDeRuta(root.location.pathname);
    var def = root.CIWDemosDef;
    if (!pantallaActual || !def || !def[pantallaActual]) return;
    recorridos = def[pantallaActual].filter(recorridoValido);
    if (!recorridos.length) return;
    engancharCss();
    montarBoton();
  }

  api.iniciar = function (id) {
    var r = recorridos.filter(function (x) { return x.id === id; })[0];
    if (r) iniciar(pantallaActual, r);
  };
  api.cerrar = function () { cerrar(false); };

  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', arrancar); else arrancar();
})(typeof globalThis !== 'undefined' ? globalThis : window);
