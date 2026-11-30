/* ===== Lotes CIW — Trazabilidad / linaje por lote (puro, solo lectura) =====
 *
 * Arma el mismo grafo que src/lotes/motores/linaje.ts (grafo()): una arista
 * lote -> lote por cada traspaso o renombre EJECUTADO; las salidas a destinos
 * externos; los pendientes no cuentan. La paridad con el motor del servidor
 * la cubre test/lotes-linaje-vista.test.mjs.
 *
 * Encima suma lo que la pantalla necesita para recorrerlo: los trasiegos de
 * cada lote (de que vasija a cual, cuantos litros, con que OT), y el nombre
 * de cada tramo (corte = el lote recibe de 2 o mas padres; division = da a 2
 * o mas hijos). */
'use strict';

import { esEjecutado } from './ot-movimientos.js';

export const TIPOS_A_LOTE = ['traspaso', 'renombre'];
const _txt = v => (v === null || v === undefined) ? '' : String(v).trim();

/** Map lote -> { padres:[{lote,tipo,fecha,litros,ot}], hijos:[...], salidas:[{destino,tipo,fecha,litros,ot}],
 *  trasiegos:[{fecha,litros,desde,hasta,ot}] }. */
export function grafoLinaje(datos){
  const d = datos || {};
  const g = new Map();
  const nodo = l => {
    let n = g.get(l);
    if (!n){ n = { padres: [], hijos: [], salidas: [], trasiegos: [] }; g.set(l, n); }
    return n;
  };
  for (const l of (d.lotes || [])) nodo(_txt((l || {}).lote));
  for (const m of (d.movimientos || [])){
    if (!m || !esEjecutado(m)) continue;
    const origen = _txt(m.lote);
    if (!origen) continue;
    const ot = _txt(m.ot);
    if (TIPOS_A_LOTE.includes(String(m.tipo))){
      const destino = _txt(m.lote_destino);
      if (!destino) continue;
      const base = { tipo: m.tipo, fecha: m.fecha, litros: m.litros, ot };
      nodo(origen).hijos.push({ ...base, lote: destino });
      nodo(destino).padres.push({ ...base, lote: origen });
    } else if (m.tipo === 'salida'){
      nodo(origen).salidas.push({ destino: _txt(m.destino_externo), tipo: m.tipo, fecha: m.fecha, litros: m.litros, ot });
    } else {
      nodo(origen).trasiegos.push({ fecha: m.fecha, litros: m.litros, desde: _txt(m.vasija_origen),
        hasta: _txt(m.vasija_destino), ot, tipo: _txt(m.tipo) });
    }
  }
  return g;
}

/** Lotes que contienen `texto` (sin mayusculas), numericos primero por numero. */
export function buscarLotes(g, texto){
  const t = _txt(texto).toLowerCase();
  if (!t) return [];
  return [...g.keys()].filter(l => l && l.toLowerCase().includes(t))
    .sort((a, b) => (parseFloat(a) - parseFloat(b)) || a.localeCompare(b));
}

const _porFecha = (a, b) => _txt(a.fecha).localeCompare(_txt(b.fecha));

/** La ficha de linaje de un lote, o null si no esta en el grafo. */
export function linajeDe(g, lote){
  const L = _txt(lote), n = g.get(L);
  if (!n) return null;
  return {
    lote: L,
    padres: [...n.padres].sort(_porFecha),
    hijos: [...n.hijos].sort(_porFecha),
    salidas: [...n.salidas].sort(_porFecha),
    trasiegos: [...n.trasiegos].sort(_porFecha),
    // Fusion y division no son tipos de movimiento: se deducen del grafo.
    esCorte: n.padres.length >= 2,
    esDivision: n.hijos.length >= 2,
  };
}

/** Arbol hacia atras ('ancestros') o hacia adelante ('descendientes'):
 *  { lote, arista, hijos:[...], repetido?, truncado? }. Corta ciclos (un lote
 *  ya visto en esa rama sale como `repetido`) y la profundidad. */
export function arbolLinaje(g, lote, sentido = 'descendientes', maxProf = 12){
  const clave = sentido === 'ancestros' ? 'padres' : 'hijos';
  const rec = (l, arista, rama, prof) => {
    const nodoL = { lote: l, arista, hijos: [] };
    const n = g.get(l);
    if (!n) return nodoL;
    if (rama.has(l)){ nodoL.repetido = true; return nodoL; }
    if (prof >= maxProf){ if (n[clave].length) nodoL.truncado = true; return nodoL; }
    const rama2 = new Set(rama).add(l);
    const vistos = [...n[clave]].sort(_porFecha);
    nodoL.hijos = vistos.map(a => rec(a.lote, a, rama2, prof + 1));
    return nodoL;
  };
  return rec(_txt(lote), null, new Set(), 0);
}

/** Cuantos lotes distintos tiene un arbol (sin contar la raiz). */
export function contarArbol(arbol){
  const s = new Set();
  const v = n => { for (const h of n.hijos){ s.add(h.lote); v(h); } };
  v(arbol);
  return s.size;
}
