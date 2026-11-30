/**
 * Generador DPL puro para Datamax O'Neil E-Class Mark.
 *
 * Referencia: "Datamax-O'Neil Programmer's Manual for DPL" (Class Series /
 * E-Class Mark III). Un trabajo = secuencia de comandos terminados en CR
 * (0x0D); los comandos de sistema empiezan con STX (0x02).
 *
 *   STX m      modo METRICO: filas/columnas/largos en decimas de mm.  (STX n = pulgadas)
 *   STX L      inicia el formato de etiqueta (hasta el comando E)
 *   D11        tamano de punto: multiplicador 1x1 (valido para el cabezal de 203 dpi)
 *   Hnn        calor (00-30)
 *   Pc         velocidad de impresion (letra A.. ; PE por defecto)
 *   <registro> un elemento: ver abajo
 *   Qnnnn      cantidad de copias (4 digitos)
 *   E          termina el formato e imprime
 *
 * Registro de texto/codigo: [rot 1][fuente/tipo 1][mult. ancho 1][mult. alto 1][tamano 3][fila 4][columna 4][datos]
 *   rot: 1=0, 2=90, 3=180, 4=270 grados
 *
 * [SUPUESTO] Todo lo siguiente sigue el manual pero NO se pudo verificar sin la
 * impresora real; la prueba de campo esta listada en el informe:
 *  - 203 dpi por defecto; fuentes 1-8 son de mapa de bits, 9 = escalable
 *    (tamano "Axx" con xx = puntos).
 *  - Code 128: tipo 'E' (autoseleccion de subconjunto). El tipo 'e' del manual
 *    es GS1-128 (UCC/EAN-128), por eso NO se usa.
 *  - QR: registro "W1c" = [rot]W1c[mult ancho][mult alto]000[fila][col] seguido de
 *    "[ECC]A,[datos]" (A = entrada automatica).
 *  - Linea: "X11000[fila][col]L[ancho 4][alto 4]". Caja: "...B[ancho][alto][grosor sup/inf][grosor lados]".
 *  - Fila/columna se toman como el punto de partida del elemento ANTES de rotar.
 *  - Los caracteres se pasan a ASCII (sin acentos): evita depender del juego de
 *    caracteres de la impresora. "^" se reemplaza (en DPL puede ser prefijo de
 *    codigo embebido).
 */

import type { Plantilla, Elemento, Rot } from './plantilla';

export const STX = '\x02';
export const CR = '\r';

export interface Opciones {
  copias?: number; // 1..9999
  calor?: number; // 0..30
  velocidad?: string; // letra A-Z
}
export interface Resultado { dpl: string; faltantes: string[]; advertencias: string[] }

const AVISO_CARACTERES = 'Se reemplazaron caracteres no soportados (control, no ASCII o "^").';

/** ASCII imprimible; reemplaza lo que pondria en riesgo el comando. */
export function limpiar(valor: unknown, avisos?: string[]): string {
  const s = String(valor ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');
  let cambiado = false;
  const out = s.replace(/[^\x20-\x7e]|\^/g, () => { cambiado = true; return ' '; });
  if (cambiado && avisos && !avisos.includes(AVISO_CARACTERES)) avisos.push(AVISO_CARACTERES);
  return out.slice(0, 200);
}

/** Reemplaza {{campo}} con datos; campo sin dato queda vacio y se informa. */
export function sustituir(texto: string, datos: Record<string, unknown>, faltantes: Set<string>): string {
  return texto.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, nombre: string) => {
    const k = nombre.toLowerCase();
    const v = datos[k];
    if (v === undefined || v === null || v === '') { faltantes.add(k); return ''; }
    return String(v);
  });
}

const pad = (n: number, w: number) => String(Math.max(0, Math.min(10 ** w - 1, Math.round(n)))).padStart(w, '0');
const dm = (mm: number, w = 4) => pad(mm * 10, w); // mm -> decimas de mm
const ROT: Record<Rot, string> = { 0: '1', 90: '2', 180: '3', 270: '4' };
const MULT = '123456789';
const mult = (n: number) => MULT[Math.max(1, Math.min(9, Math.round(n))) - 1];

function registro(e: Elemento, datos: Record<string, unknown>, faltantes: Set<string>, av: string[]): string[] {
  const r = ROT[e.rot ?? 0];
  const pos = `${dm(e.y)}${dm(e.x)}`;
  const dato = (t: string) => limpiar(sustituir(t, datos, faltantes), av);
  switch (e.tipo) {
    case 'texto': {
      const d = dato(e.texto);
      if (!d.trim()) return [];
      return e.fuente === 9
        ? [`${r}911A${pad(e.pt, 2)}${pos}${d}`]
        : [`${r}${Math.max(1, Math.min(8, e.fuente))}${mult(e.escala)}${mult(e.escala)}000${pos}${d}`];
    }
    case 'code128': {
      const d = dato(e.texto);
      if (!d.trim()) { av.push('Código de barras vacío: se omitió.'); return []; }
      const out = [`${r}E${mult(e.modulo)}${mult(e.modulo)}${dm(e.alto, 3)}${pos}${d}`];
      if (e.legible) {
        if ((e.rot ?? 0) === 0) out.push(`1211000${dm(e.y + e.alto + 1)}${dm(e.x)}${d}`);
        else av.push('Texto legible del código solo con rotación 0°: se omitió.');
      }
      return out;
    }
    case 'qr': {
      const d = dato(e.texto);
      if (!d.trim()) { av.push('QR vacío: se omitió.'); return []; }
      return [`${r}W1c${mult(e.modulo)}${mult(e.modulo)}000${pos}${e.ecc}A,${d}`];
    }
    case 'linea':
      return [`1X11000${pos}L${dm(e.ancho)}${dm(e.alto)}`];
    case 'caja':
      return [`1X11000${pos}B${dm(e.ancho)}${dm(e.alto)}${dm(e.grosor)}${dm(e.grosor)}`];
  }
}

export function generarDpl(p: Plantilla, datos: Record<string, unknown> = {}, o: Opciones = {}): Resultado {
  const faltantes = new Set<string>();
  const advertencias: string[] = [];
  const d: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(datos)) d[k.toLowerCase()] = v;
  const copias = Math.max(1, Math.min(9999, Math.round(Number(o.copias) || 1)));
  const calor = Math.max(0, Math.min(30, Math.round(o.calor ?? 10)));
  const vel = /^[A-Z]$/.test(o.velocidad ?? '') ? o.velocidad : 'E';
  const lineas = [`${STX}m`, `${STX}L`, 'D11', `H${pad(calor, 2)}`, `P${vel}`];
  for (const e of p.elementos) lineas.push(...registro(e, d, faltantes, advertencias));
  lineas.push(`Q${pad(copias, 4)}`, 'E');
  return { dpl: lineas.join(CR) + CR, faltantes: [...faltantes], advertencias };
}
