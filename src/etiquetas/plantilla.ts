/**
 * Modelo de la plantilla de etiqueta y su validación.
 * Unidades: milímetros. Origen (0,0) = esquina superior izquierda.
 */

export const CAMPOS = ['lote', 'variedad', 'vasija', 'fecha', 'litros', 'barrica'] as const;
export type Campo = (typeof CAMPOS)[number];

export type Rot = 0 | 90 | 180 | 270;
export interface Base { x: number; y: number; rot?: Rot }
export interface Texto extends Base { tipo: 'texto'; texto: string; fuente: number; escala: number; pt: number }
export interface Code128 extends Base { tipo: 'code128'; texto: string; alto: number; modulo: number; legible: boolean }
export interface QR extends Base { tipo: 'qr'; texto: string; modulo: number; ecc: 'L' | 'M' | 'Q' | 'H' }
export interface Linea extends Base { tipo: 'linea'; ancho: number; alto: number }
export interface Caja extends Base { tipo: 'caja'; ancho: number; alto: number; grosor: number }
export type Elemento = Texto | Code128 | QR | Linea | Caja;
export interface Plantilla { ancho: number; alto: number; elementos: Elemento[] }

export const MAX_ELEMENTOS = 100;
const num = (v: unknown, min: number, max: number, def: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n * 10) / 10));
};
const ent = (v: unknown, min: number, max: number, def: number): number => Math.round(num(v, min, max, def));
const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v : '').slice(0, max);
const rotDe = (v: unknown): Rot => ([90, 180, 270].includes(Number(v)) ? (Number(v) as Rot) : 0);

/** Normaliza (acota y completa) una plantilla; devuelve errores si no es utilizable. */
export function normalizarPlantilla(x: unknown): { ok: true; plantilla: Plantilla } | { ok: false; errores: string[] } {
  if (!x || typeof x !== 'object') return { ok: false, errores: ['La plantilla debe ser un objeto.'] };
  const o = x as Record<string, unknown>;
  if (!Array.isArray(o.elementos)) return { ok: false, errores: ['Falta la lista de elementos.'] };
  if (o.elementos.length > MAX_ELEMENTOS) return { ok: false, errores: [`Máximo ${MAX_ELEMENTOS} elementos por etiqueta.`] };
  const elementos: Elemento[] = [];
  const errores: string[] = [];
  o.elementos.forEach((e, i) => {
    if (!e || typeof e !== 'object') { errores.push(`Elemento ${i + 1}: inválido.`); return; }
    const q = e as Record<string, unknown>;
    const b = { x: num(q.x, 0, 999, 0), y: num(q.y, 0, 999, 0), rot: rotDe(q.rot) };
    switch (q.tipo) {
      case 'texto':
        elementos.push({ tipo: 'texto', ...b, texto: str(q.texto), fuente: ent(q.fuente, 1, 9, 2), escala: ent(q.escala, 1, 9, 2), pt: ent(q.pt, 4, 72, 10) });
        break;
      case 'code128':
        elementos.push({ tipo: 'code128', ...b, texto: str(q.texto), alto: num(q.alto, 3, 100, 12), modulo: ent(q.modulo, 1, 6, 2), legible: q.legible !== false });
        break;
      case 'qr':
        elementos.push({ tipo: 'qr', ...b, texto: str(q.texto), modulo: ent(q.modulo, 1, 9, 4), ecc: ['L', 'M', 'Q', 'H'].includes(String(q.ecc)) ? (q.ecc as 'L') : 'M' });
        break;
      case 'linea':
        elementos.push({ tipo: 'linea', ...b, ancho: num(q.ancho, 0.1, 999, 20), alto: num(q.alto, 0.1, 999, 0.3) });
        break;
      case 'caja':
        elementos.push({ tipo: 'caja', ...b, ancho: num(q.ancho, 0.5, 999, 30), alto: num(q.alto, 0.5, 999, 15), grosor: num(q.grosor, 0.1, 10, 0.4) });
        break;
      default:
        errores.push(`Elemento ${i + 1}: tipo desconocido.`);
    }
  });
  if (errores.length) return { ok: false, errores };
  return { ok: true, plantilla: { ancho: num(o.ancho, 10, 300, 100), alto: num(o.alto, 10, 300, 50), elementos } };
}

/** Campos {{variable}} que usa la plantilla (para pedir datos al imprimir). */
export function camposUsados(p: Plantilla): string[] {
  const set = new Set<string>();
  for (const e of p.elementos) {
    const t = (e as { texto?: string }).texto;
    if (t) for (const m of t.matchAll(/\{\{\s*(\w+)\s*\}\}/g)) set.add(m[1].toLowerCase());
  }
  return [...set];
}
