/** OT "otras": definiciones (campos de los Excel originales), hoja A4 y catálogo de Nueva orden. */
import { describe, it, expect } from 'vitest';
import { DEFINICIONES, defDeTipo, datosNuevos, completarDatos, limpiarTablas, filaVacia, numeroValido, IDS_OTRAS } from '../public/ordenes/js/otras-def.js';
import { hojaOtra, documentoOtra, documentoGuia, documentoResumen } from '../public/ordenes/js/otras-hoja.js';
import { buscarTipos, modulosEditablesDe, puedeEmitirOtras, nombreDeTipo, TIPOS } from '../public/ordenes/js/catalogo.js';
import { urlAbrir, urlNueva, conEtiquetaModulo, estadoDeURL, hayFiltros } from '../public/ordenes/js/lista.js';
import { TIPOS_OTRAS } from '../src/ordenes/otras.ts';

describe('definiciones', () => {
  it('los tipos coinciden con el servidor', () => {
    expect([...IDS_OTRAS].sort()).toEqual([...TIPOS_OTRAS].sort());
    expect(IDS_OTRAS).toEqual(['fraccionamiento', 'fraccionamiento-ensayos', 'fraccionamiento-muestras', 'filtrado', 'traslado-recepcion']);
  });
  it('Filtrado es provisorio y sin Excel; los otros tres citan su planilla', () => {
    expect(defDeTipo('filtrado').provisorio).toBe(true);
    expect(defDeTipo('filtrado').excel).toBe('');
    for (const id of ['fraccionamiento', 'fraccionamiento-ensayos', 'fraccionamiento-muestras']) {
      expect(defDeTipo(id).provisorio).toBeFalsy();
      expect(defDeTipo(id).excel).toMatch(/^0\d{3} /);
    }
  });
  it('filtrado trae lote, vasijas origen/destino, tipo de filtro, litros, responsable e instrucciones', () => {
    expect(defDeTipo('filtrado').campos.map(c => c.k)).toEqual(['lote', 'vasija_origen', 'vasija_destino', 'tipo_filtro', 'litros', 'responsable', 'instrucciones']);
  });
  it('claves de campos, tablas y columnas válidas para el servidor', () => {
    const ok = k => /^[a-z][a-z0-9_]{0,39}$/.test(k);
    for (const d of DEFINICIONES) {
      expect(d.campos.every(c => ok(c.k))).toBe(true);
      for (const t of d.tablas) { expect(ok(t.k)).toBe(true); expect(t.cols.every(c => ok(c.k))).toBe(true); expect(t.cols.length).toBeLessThanOrEqual(20); }
    }
  });
  it('datos nuevos con los valores por defecto; completar no pierde lo guardado y rellena lo que falta', () => {
    const d = defDeTipo('fraccionamiento');
    const n = datosNuevos(d);
    expect(n.campos.linea).toBe('Della Toffola CIW');
    expect(n.tablas.lotes).toEqual([]);
    const c = completarDatos(d, { campos: { linea: 'Otra' }, tablas: { lotes: [{ lote: '1' }] } });
    expect(c.campos.linea).toBe('Otra');
    expect(c.campos.cartucho).toBe('0,45 um');
    expect(c.tablas.lotes[0]).toEqual({ ...filaVacia(d.tablas[0]), lote: '1' });
  });
  it('limpiarTablas saca las filas vacías (el check solo no cuenta)', () => {
    const d = defDeTipo('fraccionamiento');
    const r = limpiarTablas(d, { campos: {}, tablas: { lotes: [{ ...filaVacia(d.tablas[0]), check: '1' }, { ...filaVacia(d.tablas[0]), lote: '26116' }] } });
    expect(r.tablas.lotes).toHaveLength(1);
  });
  it('numeroValido: 4 dígitos', () => { expect(numeroValido('0873')).toBe(true); expect(numeroValido('873')).toBe(false); expect(numeroValido('')).toBe(false); });
});

describe('hoja A4', () => {
  const ot = { numero: '0873', fecha: '2026-11-30', emitio: 'Oriana', estado: 'pendiente',
    datos: { campos: { titulo: 'FRACCIONAMIENTO', linea: 'Della Toffola CIW', recibio: 'Enzo', instrucciones: 'Ojo\ncon el filtro' },
      tablas: { lotes: [{ lote: '26116', vasija: 'T50', botellas: '3', ml: '750', check: '' }] } } };
  it('lleva N°, fecha, título, pasos, tabla, instrucciones y firmas', () => {
    const h = hojaOtra(ot, defDeTipo('fraccionamiento'));
    expect(h).toContain('0873'); expect(h).toContain('30/11/2026'); expect(h).toContain('26116');
    expect(h).toContain('Della Toffola CIW'); expect(h).toContain('Ojo\ncon el filtro');
    expect(h).toContain('Oriana'); expect(h).toContain('Enzo');
    expect(h).toContain('Sanitizar el tren de filtrado');
    expect(h).not.toContain('PROVISORIO');
  });
  it('filtrado se imprime marcado como provisorio', () => {
    const h = hojaOtra({ ...ot, datos: { campos: { lote: '26001', tipo_filtro: 'Placas' }, tablas: {} } }, defDeTipo('filtrado'));
    expect(h).toContain('FORMULARIO PROVISORIO');
    expect(h).toContain('26001');
  });
  it('escapa todo dato de usuario (también en el documento completo)', () => {
    const mal = { ...ot, emitio: '<img src=x onerror=alert(1)>', datos: { campos: { titulo: '<b>x</b>', recibio: '"><script>1</script>' },
      tablas: { lotes: [{ lote: '<script>alert(1)</script>' }] } } };
    for (const html of [hojaOtra(mal, defDeTipo('fraccionamiento')), documentoOtra(mal, defDeTipo('fraccionamiento'))]) {
      expect(html).not.toMatch(/<img src=x|<script>|<b>x/);
      expect(html).toContain('&lt;script&gt;');
    }
  });
  it('el documento completo no trae scripts ni recursos externos (lo exige el servidor)', () => {
    const docs = [documentoOtra(ot, defDeTipo('filtrado')), documentoGuia({ renglones: [{ n: 1, tipo: 'tarea', texto: 'Lavar' }], emitio: 'A', recibio: 'B' }, { numero: '0001', fecha: '2026-11-30' }),
      documentoResumen({ modulo: 'lotes', tipo: 'traslado', numero: '0870', fecha: '2026-11-30', lotes: ['1'], emitio: 'x' }, 'Traslado')];
    for (const d of docs) expect(d).not.toMatch(/<script|<iframe|<object|<embed|<link|<base|javascript:/i);
  });
});

describe('Nueva orden y listas', () => {
  it('el catálogo ofrece las 5 OT como módulo "otras"; se buscan por palabra', () => {
    expect(TIPOS.filter(t => t.modulo === 'otras').map(t => t.id)).toEqual(IDS_OTRAS);
    expect(buscarTipos('filtrar', ['otras']).map(t => t.id)).toEqual(['filtrado']);
    expect(buscarTipos('fraccionamiento', ['otras']).length).toBe(3);
    expect(nombreDeTipo('filtrado')).toBe('Filtrado');
  });
  it('se emite con rol editor/admin en Lotes o Prensas; sin ser un módulo con rol propio', () => {
    expect(puedeEmitirOtras({ lotes: 'editor' })).toBe(true);
    expect(puedeEmitirOtras({ prensas: 'admin' })).toBe(true);
    expect(puedeEmitirOtras({ lotes: 'lector', prensas: 'lector' })).toBe(false);
    expect(modulosEditablesDe({ lotes: 'editor' })).toEqual(['lotes']);
  });
  it('enlaces: abrir una OT otras y crear una nueva van a la vista "otra" de Órdenes', () => {
    expect(urlAbrir({ modulo: 'otras', id: 'u-1' }, '/x')).toBe('/ordenes/?v=otra&otra=u-1');
    expect(urlNueva({ modulo: 'otras', id: 'filtrado' }, '/x')).toBe('/ordenes/?v=otra&nt=filtrado');
    expect(estadoDeURL('?v=otra&otra=u-1').v).toBe('otra');
    expect(estadoDeURL('?v=otra&otra=u-1').otra).toBe('u-1');
    expect(hayFiltros(estadoDeURL('?v=otra&otra=u-1&nt=filtrado'))).toBe(false);
  });
  it('las filas "otras" no hacen aparecer la etiqueta de módulo por sí solas', () => {
    expect(conEtiquetaModulo([{ modulo: 'lotes' }, { modulo: 'otras' }], ['lotes'])).toBe(false);
  });
});
