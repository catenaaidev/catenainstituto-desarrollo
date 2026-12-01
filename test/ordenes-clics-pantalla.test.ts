import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';

describe('clics de Órdenes: cableado de las pantallas', () => {
  const js = (n: string) => env.ORDENES_JS['js/' + n];
  it('Anular y Eliminar van separados, en rojo y diciendo lo que hacen', () => {
    const f = js('otras-vista.js');
    expect(f).toContain('class="oo-peligro"');
    expect(f).toContain('Anular (no se hizo)');
    expect(f).toContain('Eliminar para siempre');
    expect(f).toMatch(/ci-btn ok" data-acc="ejecutada"/);
  });
  it('la guía avisa con Deshacer al quitar', () => {
    expect(js('guia-vista.js')).toMatch(/avisar\?\.\(avisoQuitar\(r\), \{ deshacer:/);
  });
  it('Pendientes tiene Hoy / Esta semana / Todas, orden por urgencia y ✓ Ejecutada en la fila', () => {
    const a = js('app.js');
    expect(a).toContain('data-cuando=');
    expect(a).toContain('ordenarUrgencia(sel, h)');
    expect(a).toContain('data-ejecutar=');
    expect(a).toContain("accionEnter({ total: tipos.length, confirmado: _enterOk })");
  });
  it('el portal tiene los accesos rápidos y la acción en cada alerta', () => {
    const h = env.PORTAL_HTML;
    expect(h).toContain('id="rapidas"');
    expect(h).toContain('class="acc"');
    expect(h).toContain('/ordenes/js/portal-accesos.js');
  });
});
