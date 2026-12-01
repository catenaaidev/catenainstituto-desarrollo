// Vendimia: diálogos con varios campos o varios botones, en lugar de prompt()/confirm().
// Los simples usan CI.confirmar (public/shared/dialogo.js, que no se toca). Acá solo
// lo que CI.pedir (un campo) no cubre. Mismo aspecto: clases ci-dialogo / ci-pie.

const CSS = '.vd-dialogo{border:1px solid #1C1B19;border-top:3px solid #1C1B19;border-radius:2px;padding:0;width:min(480px,calc(100% - 32px));background:#F4F1EB;color:#1C1B19;font:14px/1.45 system-ui,sans-serif}.vd-dialogo::backdrop{background:rgba(28,27,25,.38)}.vd-dialogo form{padding:20px 22px 18px;margin:0}.vd-dialogo h2{margin:0 0 10px;font:500 22px/1.15 Georgia,serif}.vd-dialogo p{margin:0 0 14px;color:#68625A;white-space:pre-line}.vd-dialogo select,.vd-dialogo input{width:100%;box-sizing:border-box;background:#fff;color:#1C1B19;border:1px solid #D6D0C5;border-radius:2px;padding:9px 10px;font:14px system-ui,sans-serif}.vd-dialogo .ci-err{color:#8E2330;font-size:12.5px;margin:6px 0 0;min-height:1em}.vd-dialogo .ci-pie{display:flex;justify-content:flex-end;gap:8px;margin-top:18px;flex-wrap:wrap}.vd-dialogo .ci-pie button{background:transparent;color:#1C1B19;border:1px solid #1C1B19;border-radius:2px;padding:10px 15px;min-height:44px;font:500 13px system-ui,sans-serif;cursor:pointer}.vd-dialogo .ci-pie button.si{background:#5A1724;border-color:#5A1724;color:#F3EEE6}.vd-dialogo .ci-pie button.si.peligro{background:#8E2330;border-color:#8E2330}.vd-dialogo label{font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#68625A}.vd-dialogo label{display:block;margin:0 0 12px}.vd-dialogo textarea{width:100%;box-sizing:border-box;background:#fff;color:#1C1B19;border:1px solid #D6D0C5;border-radius:2px;padding:9px 10px;font:14px "IBM Plex Sans",sans-serif;min-height:70px}.vd-dialogo input[type=datetime-local]{width:100%}.vd-dialogo .ci-pie button.opcion{flex:1 1 100%;text-align:left}.vd-dialogo .vd-ayuda{margin:-6px 0 12px;font-size:12.5px}';
function estilo() {
  if (document.getElementById('vd-dialogo-css')) return;
  const s = document.createElement('style'); s.id = 'vd-dialogo-css'; s.textContent = CSS; document.head.appendChild(s);
}
const el = (tag, cls, texto) => { const e = document.createElement(tag); if (cls) e.className = cls; if (texto != null) e.textContent = texto; return e; };

/** Confirmación simple. Sin CI no hay nada que decida por el usuario: devuelve false. */
export function confirmar(op) { return globalThis.CI?.confirmar ? globalThis.CI.confirmar(op) : Promise.resolve(false); }

function abrir(armar) {
  estilo();
  return new Promise(resolver => {
    const previo = document.activeElement, dlg = el('dialog', 'ci-dialogo vd-dialogo'), form = el('form');
    form.method = 'dialog'; dlg.appendChild(form);
    let hecho = false;
    const terminar = valor => { if (hecho) return; hecho = true; if (dlg.open) dlg.close(); dlg.remove(); if (previo?.isConnected) previo.focus?.(); resolver(valor); };
    const foco = armar(form, terminar);
    dlg.addEventListener('cancel', e => { e.preventDefault(); terminar(null); });
    document.body.appendChild(dlg); dlg.showModal(); foco?.focus?.();
  });
}

/**
 * Formulario de un solo diálogo. campos: {name,label,tipo:'text'|'textarea'|'select'|'datetime-local',valor,opciones:[{valor,texto}],
 * requerido,ayuda,alCambiar(valor,{ayuda,campos})}. Devuelve {name:valor} o null si cancela. No cierra con un campo requerido vacío.
 */
export function pedirDatos({titulo, texto, campos = [], si = 'Aceptar', no = 'Cancelar', peligro = false, validar}) {
  return abrir((form, terminar) => {
    form.appendChild(el('h2', '', titulo)); if (texto) form.appendChild(el('p', '', texto));
    const ctl = {}, ayudas = {};
    for (const c of campos) {
      const lab = el('label', '', c.label + (c.requerido ? ' *' : '')); let campo;
      if (c.tipo === 'select') { campo = el('select'); for (const o of c.opciones || []) { const op = el('option', '', o.texto); op.value = o.valor; campo.appendChild(op); } }
      else if (c.tipo === 'textarea') campo = el('textarea');
      else { campo = el('input'); campo.type = c.tipo || 'text'; campo.autocomplete = 'off'; }
      campo.name = c.name; if (c.valor != null) campo.value = c.valor; if (c.requerido) campo.required = true;
      lab.appendChild(campo); form.appendChild(lab); ctl[c.name] = campo;
      if (c.ayuda !== undefined) { const a = el('p', 'muted vd-ayuda', c.ayuda); form.appendChild(a); ayudas[c.name] = a; }
      if (c.alCambiar) { const f = () => c.alCambiar(campo.value, {ayuda: ayudas[c.name]}); campo.addEventListener('change', f); f(); }
    }
    const err = el('p', 'ci-err'); err.setAttribute('aria-live', 'polite'); form.appendChild(err);
    const pie = el('div', 'ci-pie'), cancelar = el('button', 'no', no), ok = el('button', 'si' + (peligro ? ' peligro' : ''), si);
    cancelar.type = 'button'; cancelar.addEventListener('click', () => terminar(null)); ok.type = 'submit'; pie.append(cancelar, ok); form.appendChild(pie);
    form.addEventListener('submit', e => {
      e.preventDefault();
      const v = Object.fromEntries(campos.map(c => [c.name, String(ctl[c.name].value ?? '').trim()]));
      const falta = campos.find(c => c.requerido && !v[c.name]);
      if (falta) { err.textContent = 'Completá: ' + falta.label + '.'; ctl[falta.name].focus(); return; }
      try { validar?.(v); } catch (x) { err.textContent = x.message; return; }
      terminar(v);
    });
    return peligro ? cancelar : ctl[campos[0]?.name] || ok;
  });
}

/** Elegir entre varias acciones explícitas (ninguna es "Cancelar" disfrazada). Devuelve el id tocado o null. */
export function elegir({titulo, texto, opciones, cancelar = 'Cancelar'}) {
  return abrir((form, terminar) => {
    form.appendChild(el('h2', '', titulo)); if (texto) form.appendChild(el('p', '', texto));
    const pie = el('div', 'ci-pie'); let primero = null;
    for (const o of opciones) { const b = el('button', 'opcion' + (o.primario ? ' si' : ''), o.texto); b.type = 'button'; b.addEventListener('click', () => terminar(o.id)); pie.appendChild(b); primero ||= b; }
    const no = el('button', 'no', cancelar); no.type = 'button'; no.addEventListener('click', () => terminar(null)); pie.appendChild(no); form.appendChild(pie);
    return no;
  });
}
