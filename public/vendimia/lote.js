// Vendimia V7: panel de trabajo por lote y vasija (formularios web para tablet).
// Todas las reglas las valida el servidor; acá se muestran y se cargan.
import {graficoSVG,normVasija,CAMPOS_ID} from './v6.js?v=10';
import {fichaVasija,datosRegistro,presente,curvaResumen} from './resumen.js?v=1';
import {OTRA,opcionesVasija,resolverVasija,contarPendientes,ordenPestanas,leerRecibio,recordarRecibio,datosCorregibles,armarCorreccion,aDatetimeLocal,armarCorreccionHora,motivoObligatorio,motivoPhVerde} from './clics.js?v=1';
import {pedirDatos} from './dialogos-v.js?v=1';

const $ = id => document.getElementById(id);
function h(tag, attrs = {}, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of hijos.flat()) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}
const fechaHora = s => s ? new Date(/^\d{4}-\d{2}-\d{2} \d/.test(s) ? s.replace(' ', 'T') + 'Z' : s).toLocaleString('es-AR', {timeZone: 'America/Argentina/Mendoza', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'}) : '—';
const ahoraLocal = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 16); // Mendoza (UTC-3)
const uuid = () => crypto.randomUUID();
const ESTADO_OT = {borrador: 'Borrador · falta aprobar', aprobada: 'Aprobada', programada: 'Programada', emitida: 'Emitida · pendiente', en_ejecucion: 'En ejecución', ejecutada: 'Ejecutada', parcial: 'Ejecución parcial', cancelada: 'Cancelada'};
const ESTADO_IMP = {en_cola: 'En cola de impresión', tomado: 'Enviando a la impresora', enviado: 'Enviado a la impresora (no confirmado en papel)', confirmado: 'Impresión confirmada', error: 'Error de impresión', cancelado: 'Impresión cancelada'};
const TIPO_OT = {th2: 'Corrección de acidez (TH2)', siembra: 'Siembra', nutrientes: 'Nutrientes', movimiento: 'Movimiento', descube: 'Descube', desvinado: 'Desvinado', agregado: 'Agregado'};
const OPERACIONES = ['P · Punch-down energético', 'PS · Punch-down suave', 'J · Mojar el sombrero', 'C · CO₂ y cerrar', 'DE · Delestage', 'RC · Remontaje cerrado', 'RA · Remontaje abierto', 'Rcm · Remontaje cerrado manual', 'C-C · Clapé a clapé'];
const restante = iso => { const ms = Date.parse(iso) - Date.now(); if (ms <= 0) return 'vencida'; const hh = Math.floor(ms / 3600000), mm = Math.round(ms % 3600000 / 60000); return `faltan ${hh} h ${mm} min`; };
const chip = (estado, texto) => h('span', {class: 'v7-chip', 'data-c': estado}, texto);

// ---------- cola local de acciones pendientes (tablet sin señal) ----------
const COLA = 'ciw-v7-pendientes';
const leerCola = () => { try { return JSON.parse(localStorage.getItem(COLA) || '[]'); } catch { return []; } };
const guardarCola = q => { try { localStorage.setItem(COLA, JSON.stringify(q)); } catch {} };

export function crearPanel({api, ciw, abrirDocumentos, ocultarDocumentos, avisar, editarId, abrirOficial, documentosNativos}) {
  let L = null, vasija = '', pestana = 'resumen', P = {}, desdeResumen = '', hastaResumen = '';
  const raiz = $('dashboard');

  async function enviar(path, body, {encolable = false} = {}) {
    try { return await api(path, body); }
    catch (e) {
      if (encolable && !navigator.onLine) { guardarCola([...leerCola(), {path, body}]); avisar('Sin conexión: quedó PENDIENTE de sincronizar en esta tablet. No está confirmado todavía.', true); render(); return {pendiente: true}; }
      if (e.data?.falta) throw new Error(e.message + ' ' + e.data.falta.join(' '));
      throw e;
    }
  }
  async function sincronizar() {
    const q = leerCola(); if (!q.length || !navigator.onLine) return;
    const resto = [];
    for (const x of q) { try { await api(x.path, x.body); } catch (e) { if (!navigator.onLine) resto.push(x); else avisar('Una acción pendiente no se pudo aplicar: ' + e.message, true); } }
    guardarCola(resto); if (L) await abrir(L.ing.periodo_id);
  }
  addEventListener('online', sincronizar);

  async function abrir(pid, tab, prefetched) {
    const d = prefetched || await api('/lote/' + pid);
    if(L?.ing.periodo_id!==pid){pestana='resumen';vasija='';desdeResumen='';hastaResumen='';}
    L = d; P = d.permisos;
    if (!d.vasijas.some(v => v.vasija === vasija)) vasija = d.vasijas[0]?.vasija || '';
    if (tab) pestana = tab;
    raiz.hidden = false; render(); globalThis.vendimiaContador?.();
  }
  const V = () => L.vasijas.find(v => v.vasija === vasija);
  const phLocal=(valor,natural)=>{const n=String(valor??'').trim(), v=Number(n.replace(',','.')); const norm=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();const g=(L.criterio?.grupos||[]).filter(x=>!!x.natural===natural&&x.variedades.some(y=>norm(y)===norm(L.info.variedad||L.ing.variedad)));if(!n||!Number.isFinite(v)||v<2||v>5)return ['gris','Ingresá un pH válido'];if(g.length!==1)return ['gris','Sin criterio aprobado para esta variedad'];const [max,esp]=g[0].mosto;return [v<=max?'verde':'rojo',`pH ${v} · máximo ${max} · esperado ${esp}`];};
  const deV = arr => arr.filter(x => normVasija(x.vasija) === normVasija(vasija));
  const recargar = async () => { await abrir(L.ing.periodo_id); };
  const accion = (fn, ok) => async e => { e?.preventDefault?.(); const b = e?.submitter || e?.target; if (b) b.disabled = true; try { await fn(); if (ok) avisar(ok); await recargar(); } catch (err) { avisar(err.message, true); } finally { if (b) b.disabled = false; } };
  const valores = form => Object.fromEntries(new FormData(form));
  const campo = (label, name, attrs = {}) => h('label', {class: 'v7-campo'}, label, attrs.tipo === 'select' ? h('select', {name,required:attrs.required}, ...attrs.opciones.map(o => h('option', {value: o,selected:attrs.value===o}, o))) : attrs.tipo === 'textarea' ? h('textarea', {name, rows: 2}) : h('input', {name, type: attrs.type || 'text', inputmode: attrs.num ? 'decimal' : null, step: attrs.num ? 'any' : null, value: attrs.value ?? (/^(?:.*_)?(?:responsable|emitio|emitió)$/.test(name) ? (ciw.nombre || ciw.email || '') : ''), required: attrs.required, placeholder: attrs.ph}));

  // Vasija: siempre una lista (las del lote, el padrón conocido) y "Otra" explícita. Nunca texto libre directo.
  function campoVasija(name, {value = '', etiqueta = 'Vasija', excluir = [], base = [], otra = true} = {}) {
    const op = opcionesVasija([...base, ...(L?.vasijas || []).map(x => x.vasija)], L?.padron_vasijas || [], {excluir});
    const grupo = (t, xs) => xs.length ? h('optgroup', {label: t}, ...xs.map(v => h('option', {value: v}, v))) : null;
    const nuevo = h('input', {name: name + '__otra', placeholder: 'Nombre de la vasija nueva', maxlength: 80, hidden: true, autocomplete: 'off'});
    const mostrar = o => { nuevo.hidden = !o; nuevo.required = o; };
    const sel = h('select', {name, required: true, onchange: e => { const o = e.target.value === OTRA; mostrar(o); if (o) nuevo.focus?.(); }},
      h('option', {value: ''}, 'Elegí la vasija…'), grupo('En este lote', op.lote), grupo('Otras vasijas conocidas', op.padron), otra ? h('option', {value: OTRA}, 'Otra vasija (escribir el nombre)…') : null);
    const n = normVasija(value), hallada = [...op.lote, ...op.padron].find(v => normVasija(v) === n);
    sel.value = hallada ?? (!op.hay && otra ? OTRA : '');
    if (sel.value === OTRA) mostrar(true);
    return h('label', {class: 'v7-campo'}, etiqueta, sel, nuevo);
  }

  function render() {
    if (!L) return;
    const info = L.info, v = V(), pend = leerCola().filter(x => x.body?.periodo_id === L.ing.periodo_id || x.path.includes('/ot/'));
    const proxTab = v ? etapaSiguiente(v.proxima.clave) : null, tabs = ordenPestanas({proxima: proxTab, actual: pestana});
    const botonTab = ([k, t]) => h('button', {type: 'button', 'aria-pressed': String(pestana === k), 'data-proxima': k === proxTab ? '1' : null, onclick: () => { pestana = k; render(); }}, t);
    const nav = h('nav', {class: 'v7-tabs'}, ...tabs.visibles.map(botonTab), tabs.mas.length ? h('details', {class: 'v7-mas'}, h('summary', {}, 'Más etapas (' + tabs.mas.length + ')'), h('div', {class: 'v7-tabs-mas'}, ...tabs.mas.map(botonTab))) : null);
    raiz.replaceChildren(...[
      h('div', {class: 'v7-cab'},
        h('div', {}, h('div', {class: 'v7-lote'}, 'Lote ', h('b', {}, L.ing.lote), info.demo ? chip('rojo', 'DEMOSTRACIÓN') : null),
          h('div', {class: 'v7-vino'}, [info.variedad || L.ing.variedad || 'Variedad sin indicar', info.id_texto].filter(Boolean).join(' · ')),
          h('a', {class:'ci-btn chico',href:'/integracion/?lote='+encodeURIComponent(L.ing.lote)}, 'Ficha integral'),
          h('div', {class: 'muted'}, `Recepción ${L.ing.recepcion ? L.ing.recepcion.split('-').reverse().join('/') : 'sin fecha'} · Estado: ${({borrador: 'Borrador', en_proceso: 'En proceso', finalizado: 'Finalizado'})[L.ing.estado]}`)),
        v ? h('div', {class: 'v7-proxima', 'data-bloq': v.proxima.bloqueo ? '1' : ''}, h('small', {}, `Próxima acción · vasija ${vasija} · ${v.proxima.quien}`), h('strong', {}, v.proxima.texto), v.proxima.bloqueo ? h('span', {}, '⚠ ' + v.proxima.bloqueo) : null)
          : h('div', {class: 'v7-proxima'}, h('small', {}, 'Próxima acción'), h('strong', {}, 'Cargar el análisis inicial e indicar la vasija'))),
      L.faltan.length ? h('div', {class: 'v7-falta'}, `Faltan datos de identificación: ${L.faltan.join(', ').replace(/_/g, ' ')}. `, editarId ? h('button', {class: 'ci-btn chico', type: 'button', onclick: editarId}, 'Completar') : null) : null,
      pend.length ? h('div', {class: 'v7-falta'}, `${pend.length} acción(es) PENDIENTE(S) de sincronizar en esta tablet: todavía no están confirmadas.`) : null,
      h('div', {class: 'v7-vasijas'}, h('span', {class: 'muted'}, 'Vasija:'), ...L.vasijas.map(x => h('button', {type: 'button', class: 'v7-vas', 'aria-pressed': String(x.vasija === vasija), onclick: () => { vasija = x.vasija; render(); }}, x.vasija)), !L.vasijas.length ? h('span', {class: 'muted'}, 'todavía no hay vasijas: cargala en el análisis inicial') : null),
      nav,
      h('section', {class: 'v7-cuerpo'}, ...vista())].filter(Boolean));
    if (pestana === 'documentos') abrirDocumentos(); else ocultarDocumentos();
  }

  function vista() {
    switch (pestana) {
      case 'ingreso': return vistaIngreso();
      case 'analisis': return [...vistaAnalisis(), bloqueLab()];
      case 'aprobacion': return vistaAprobacion();
      case 'correccion': return vistaCorreccion();
      case 'confirmacion': return vistaConfirmacion();
      case 'siembra': return vistaOrdenTipo('siembra', '6 · OT Siembra', 'La orden se emite al confirmar el pH y aprobar la receta.');
      case 'nutrientes': return vistaOrdenTipo('nutrientes', '7 · OT Nutrientes', 'Las nuevas OT se emiten al confirmar la ejecución completa de la siembra; las programaciones históricas se conservan.');
      case 'descube': return vistaDescube();
      case 'ordenes': return [listaOT(deV(L.ots))];
      case 'control': return vistaControl();
      case 'movimientos': return vistaMovs();
      case 'finfa': return vistaFinFA();
      case 'documentos': return [h('p', {class: 'muted'}, 'Documentos originales y revisiones guardadas. El trabajo diario se carga en los formularios del circuito.'), documentosNativos?.()];
      default: return vistaResumen();
    }
  }

  function vistaIngreso(){return [h('article',{class:'v7-card'},h('h3',{},'1 · Orden de ingreso y molienda'),h('p',{class:'muted'},'Elegí el modelo de vinificación. Los formularios respetan las plantillas oficiales; no se copian datos de ejemplo.'),h('div',{class:'v7-acc'},h('button',{class:'ci-btn primario grande',type:'button',onclick:()=>abrirOficial('flujo-blanco-v1',L,'ingreso')},'Blanco'),h('button',{class:'ci-btn primario grande',type:'button',onclick:()=>abrirOficial('flujo-tinto-v1',L,'ingreso')},'Tinto')))];}
  function vistaResumen() {
    const f=fichaVasija(L,vasija), v=V(), fmt=x=>presente(x)?String(x):'—';
    const cab=(t,sub,btn)=>h('div',{class:'rs-cab'},h('div',{},h('h3',{},t),sub?h('p',{class:'muted'},sub):null),btn);
    const card=(t,sub,btn,...contenido)=>h('article',{class:'v7-card rs-card'},cab(t,sub,btn),...contenido);
    const met=(t,val,unidad,detalle,estado='gris')=>h('div',{class:'rs-met','data-estado':estado},h('span',{},t),h('strong',{},fmt(val),presente(val)&&unidad?h('small',{},' '+unidad):null),h('small',{},detalle||'Pendiente de carga'));
    const metDatos=(k,t,u)=>met(t,f.datos[k],u,presente(f.datos[k])?'Análisis inicial':'Pendiente de carga');
    const fila=(cols)=>h('tr',{},...cols.map(x=>h('td',{},x??'—')));
    const tabla=(cols,rows,vacio)=>rows.length?h('div',{class:'v6-tabla-w'},h('table',{class:'v6-tabla rs-tabla'},h('thead',{},h('tr',{},...cols.map(c=>h('th',{scope:'col'},c)))),h('tbody',{},...rows.map(fila)))):h('p',{class:'rs-vacio'},vacio);
    const detalle=(t,val)=>h('div',{class:'rs-id'},h('dt',{},t),h('dd',{},fmt(val)));
    const totales=L.ots||[], movTotal=L.movs||[];
    const ident=card('Identificación del lote','Datos de la precarga · no se duplican entre vasijas',editarId?h('button',{class:'ci-btn',type:'button',onclick:editarId},'Editar identificación'):null,
      h('dl',{class:'rs-ident'},...CAMPOS_ID.map(([k,t])=>detalle(t,L.info[k]??(k==='variedad'?L.ing.variedad:null))),detalle('Nombre del lote',L.ing.nombre_lote),detalle('Recepción',L.ing.recepcion),detalle('Registrado por',L.ing.autor)));
    const overview=card('Estado general del lote','Totales de registros del lote, no de volumen',null,
      h('div',{class:'rs-metricas'},met('Vasijas',L.vasijas.length,'','Identificadas'),met('Órdenes ejecutadas',totales.filter(o=>o.estado==='ejecutada').length,'',`${totales.length} OT registradas`),met('Órdenes abiertas',totales.filter(o=>!['ejecutada','cancelada'].includes(o.estado)).length,'','Incluye parciales y programadas'),met('Movimientos ejecutados',movTotal.filter(m=>m.estado==='ejecutado').length,'',`${movTotal.length} movimientos registrados`)),
      h('div',{class:'rs-vasijas'},...L.vasijas.map(x=>h('button',{type:'button',class:'rs-vasija','aria-pressed':String(x.vasija===vasija),onclick:()=>{vasija=x.vasija;render();}},h('strong',{},'Vasija '+x.vasija),h('small',{},x.proxima.texto),chip(x.ph.estado,x.ph.texto),chip(x.fin_fa.regla==='provisoria'?'gris':x.fin_fa.estado,'Fin FA: '+x.fin_fa.texto)))));
    if(!v)return [h('header',{class:'rs-titulo'},h('h2',{},'Ficha técnica del lote'),h('p',{class:'muted'},'Todavía no hay una vasija identificada.')),overview,ident,h('article',{class:'v7-card'},h('p',{},'Cargá el análisis inicial para comenzar el seguimiento.'),ir('analisis','Ir a análisis iniciales'))];
    const parametros=[['brix','Brix','°Bx'],['temperatura','Temperatura','°C'],['ph','pH',''],['at','Acidez total','g/L'],['npa','NPA',''],['nfa','NFA','mg/L'],['so2t','SO₂ total','mg/L'],['av','Acidez volátil',''],['az_gl','Azúcar','g/L'],['az_red','Azúcares reductores',v.fin_fa?.regla==='provisoria'?'':v.fin_fa?.unidad||''],['acido_malico','Ácido málico','g/L']];
    const mediciones=parametros.map(([k,t,u])=>{const x=f.ultima(k);const ev=k==='ph'&&x?.r.id===v.ph_registro?v.ph:k==='az_red'&&x?.r.id===v.fin_fa_registro?v.fin_fa:null;const provisional=ev?.regla==='provisoria'||ev?.regla==='sin_regla';return met(t,x?.valor,u,x?[fechaHora(x.r.fecha_muestra),ev?(provisional?'Regla provisional / no habilitada · ':'')+ev.texto: 'Dato registrado · sin evaluación específica',ev?.criterio_version?'Criterio '+ev.criterio_version:null].filter(Boolean).join(' · '):'Pendiente de medición',provisional?'gris':ev?.estado||'gris');});
    const enRango=t=>{const dia=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Mendoza',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));return (!desdeResumen||dia>=desdeResumen)&&(!hastaResumen||dia<=hastaResumen);};
    const rango=h('div',{class:'rs-rango'},h('label',{class:'v7-campo'},'Desde',h('input',{type:'date',value:desdeResumen,onchange:e=>{desdeResumen=e.target.value;render();}})),h('label',{class:'v7-campo'},'Hasta',h('input',{type:'date',value:hastaResumen,onchange:e=>{hastaResumen=e.target.value;render();}})),h('button',{type:'button',class:'ci-btn',onclick:()=>{desdeResumen='';hastaResumen='';render();}},'Ver todas las fechas'));
    const graficos=[['brix','Brix','°Bx'],['temperatura','Temperatura','°C'],['ph','pH',''],['az_red','Azúcares reductores','']].map(([k,t,u])=>{const serie=f.serie(k).filter(x=>enRango(x.t)),graf=h('div',{class:'rs-grafico'});if(serie.length)graf.innerHTML=curvaResumen(serie,k);else graf.append(h('p',{class:'rs-vacio'},'Sin mediciones registradas.'));return h('section',{class:'rs-chart'},h('h4',{},t+(u?' · '+u:'')),h('p',{class:'muted'},serie.length===1?'Una sola medición · todavía sin tendencia':`${serie.length} mediciones`),graf);});
    const ag=f.ots.filter(o=>['th2','siembra','nutrientes','agregado'].includes(o.tipo));
    const etiquetaTipo=t=>({analisis_inicial:'Inicial',post_correccion:'Poscorrección',control:'Control',fin_fa:'Fin FA'})[t]||t;
    const estadoOT=o=>ESTADO_OT[o.estado]||o.estado;
    const estadoImp=o=>{const t=(L.trabajos||[]).filter(t=>t.ot_id===o.id).at(-1);return t?ESTADO_IMP[t.estado]||t.estado:'Sin envío registrado';};
    const merma=presente(f.datos.merma)?fmt(f.datos.merma)+' '+fmt(f.datos.merma_unidad):null;
    const selVas=h('label',{class:'v7-campo'},'Vasija',h('select',{'aria-label':'Vasija del gráfico',onchange:e=>{vasija=e.target.value;render();}},...L.vasijas.map(x=>h('option',{value:x.vasija,selected:x.vasija===vasija},x.vasija))));
    const evolucion=card('Evolución de fermentación','Mediciones de la vasija seleccionada por fecha y hora real. No se inventan puntos ni se completan faltantes.',ir('control','Cargar / consultar control'),selVas,rango,desdeResumen&&hastaResumen&&desdeResumen>hastaResumen?h('p',{class:'rs-vacio'},'La fecha desde es posterior a la fecha hasta.'):null,h('div',{class:'rs-charts'},...graficos));
    return [h('header',{class:'rs-titulo'},h('div',{},h('h2',{},'Ficha técnica del lote'),h('p',{class:'muted'},'Información consolidada del lote · detalle de vasija '+vasija)),ir(etapaSiguiente(v.proxima.clave),'Continuar: próxima acción')),
      evolucion,overview,
      card('Recepción y rendimiento · vasija '+vasija,f.inicial?'Muestra '+fechaHora(f.inicial.fecha_muestra)+' · '+(f.inicial.responsable||f.inicial.autor||''):'Sin análisis inicial',ir('analisis','Ver análisis inicial'),h('div',{class:'rs-metricas'},metDatos('kg_recibidos','Kg recibidos','kg'),met('Merma de llenado',merma,'',merma?'Análisis inicial':presente(f.datos.merma_unidad)?'Unidad registrada: '+f.datos.merma_unidad+' · falta valor numérico':'Pendiente de carga'),metDatos('litros_estimados','Litros estimados','L'),metDatos('numero_pesada','Número de pesada',''),metDatos('bins','Bins',''))),
      card('Últimos datos de laboratorio','Último valor disponible de cada parámetro, con su propia fecha de muestra. No implica aprobación técnica.',ir('control','Ver control'),h('div',{class:'rs-metricas'},...mediciones)),
      card('Estado técnico y decisiones','Criterios y decisiones guardados por el servidor',ir('aprobacion','Ver aprobación'),h('div',{class:'rs-estados'},chip(v.ph.estado,v.ph.texto),chip(v.fin_fa.regla==='provisoria'?'gris':v.fin_fa.estado,'Fin FA: '+v.fin_fa.texto),v.fin_fa.regla==='provisoria'?h('small',{},'Fin FA: regla provisional, no equivale a confirmación técnica.'):null),tabla(['Fecha','Decisión','Autor','Motivo'],[...f.decisiones].reverse().map(d=>[fechaHora(d.fecha),({no_requiere_th2:'No requiere TH2',confirmar_ph:'Confirmación de pH',fin_fa:'Fin FA confirmado'})[d.tipo]||d.tipo,d.autor,d.motivo||'—']),'Sin decisiones registradas.')),
      card('Órdenes de trabajo','Estado de ejecución e impresión · vasija '+vasija,ir('ordenes','Ver todas las OT'),tabla(['Número','Tipo','Estado','Programación','Impresión'],[...f.ots].reverse().map(o=>[h('button',{class:'ci-btn chico',type:'button',onclick:()=>abrirOT(o.id)},o.numero),TIPO_OT[o.tipo]||o.tipo,estadoOT(o),fechaHora(o.programada_para),estadoImp(o)]),'Sin órdenes de trabajo para esta vasija.')),
      card('Agregados realizados y planificados','Las cantidades ejecutadas no se confunden con las recetas aprobadas.',ir('control','Ver agregados'),h('h4',{},'Ejecutados'),tabla(['Fecha real','Producto','Cantidad real','OT'],ag.filter(o=>o.estado==='ejecutada').map(o=>[fechaHora(o.ejecucion?.fecha_real),o.ejecucion?.producto,`${fmt(o.ejecucion?.cantidad)} ${o.ejecucion?.unidad||''}`,o.numero]),'Sin agregados ejecutados.'),h('h4',{},'Pendientes / parciales'),tabla(['Producto','Cantidad prevista','Estado','OT'],ag.filter(o=>!['ejecutada','cancelada'].includes(o.estado)).map(o=>[o.datos?.producto||TIPO_OT[o.tipo],`${fmt(o.datos?.cantidad)} ${o.datos?.unidad||''}`,estadoOT(o),o.numero]),'Sin agregados pendientes.')),
      card('Últimas mediciones','Hasta 8 registros recientes · el historial completo permanece en Control.',ir('control','Historial completo'),tabla(['Fecha de muestra','Tipo','Brix','pH','Temperatura','Responsable','Versión'],[...f.registros].reverse().slice(0,8).map(r=>{const d=datosRegistro(r);return [fechaHora(r.fecha_muestra),etiquetaTipo(r.tipo),fmt(d.brix),fmt(d.ph),fmt(d.temperatura),r.responsable||r.autor||'—','v'+r.version];}),'Sin mediciones registradas.')),
      card('Movimientos de esta vasija','Origen o destino de esta vasija. Solo los ejecutados modifican la ubicación.',ir('movimientos','Ver movimientos'),tabla(['Fecha','Tipo','Origen','Destino','Cantidad','Estado'],[...f.movimientos].reverse().map(m=>[fechaHora(m.estado==='ejecutado'?m.ejecutado_en:m.fecha),m.tipo,m.origen,m.destino,`${fmt(m.estado==='ejecutado'?m.cantidad_real:m.cantidad)} ${m.unidad||''}`,m.estado]),'Sin movimientos registrados para esta vasija.')),
      ident,card('Documentos e historial','Planillas y versiones originales del lote',ir('documentos','Abrir documentos'))];
  }

  // ---------- circuito operativo de Marcelo: cada paso tiene su propia vista ----------
  const etapaSiguiente = clave => ({analisis_inicial:'analisis', revision_tecnica:'aprobacion', ejecutar_th2:'correccion', analisis_post:'correccion', confirmar_ph:'confirmacion', ejecutar_siembra:'siembra', aprobar_nutrientes:'nutrientes', esperar_nutrientes:'nutrientes', ejecutar_nutrientes:'nutrientes', seguimiento_fa:'control', descube:'descube', ejecutar_descube:'descube', crianza:'descube'})[clave] || 'analisis';
  const ir = (tab, texto) => h('button', {type:'button', class:'ci-btn grande', onclick:()=>{pestana=tab;render();}}, texto);
  const cabPaso = (n,t,desc) => h('header',{class:'v9-paso'},h('span',{class:'v9-num'},n),h('div',{},h('h2',{},t),h('p',{},desc)));
  const bloque = (titulo,...campos) => h('section',{class:'v9-bloque'},h('h4',{},titulo),h('div',{class:'v7-campos'},...campos));
  const registrosV = () => deV(L.registros).filter(x=>!x.anulado);
  const inicialV = () => registrosV().find(x=>x.tipo==='analisis_inicial');
  const lectura = x => typeof x.datos==='string'?JSON.parse(x.datos):x.datos;
  const puedeCargar = () => (P.escribir||P.operario) && (L.ing.estado!=='finalizado'||P.admin);
  const etiquetas = {numero_pesada:'Número de pesada',kg_recibidos:'Kg recibidos',bins:'Bins',merma:'Merma de llenado',merma_unidad:'Unidad de merma',tipo_vasija:'Tipo de vasija',brix:'Brix inicial',ph:'pH inicial',at:'AcT inicial',oenofoss:'OenoFOSS',tipo_vino:'Grupo de criterios',npa:'NPA',nfa:'NFA',litros_estimados:'Litros estimados',so2t:'SO₂ total',acido_malico:'Ácido málico',temperatura:'Temperatura'};
  const unidades = {kg_recibidos:'kg',at:'g/L',nfa:'mg/L',so2t:'mg/L',acido_malico:'g/L',temperatura:'°C',litros_estimados:'L'};
  const grupos = [['Recepción y vasija',['numero_pesada','kg_recibidos','merma','merma_unidad','bins','tipo_vasija']],['Análisis de laboratorio',['brix','ph','at','oenofoss','tipo_vino','npa','nfa','so2t','acido_malico','temperatura']],['Rendimiento',['litros_estimados']]];
  function valorFicha(k,d,x) {
    const val=d[k], falta=val===null||val===undefined||String(val).trim()==='';
    const ev=k==='ph'&&V()?.ph_registro===x.id?V().ph:null;
    return h('div',{class:'v9-dato','data-estado':falta?'gris':ev?.estado||'gris'},h('span',{},etiquetas[k]||k.replace(/_/g,' ')),h('strong',{},falta?'—':String(val),!falta&&unidades[k]?h('small',{},' '+unidades[k]):null),h('small',{},falta?'Pendiente de carga':ev?ev.texto:k==='ph'&&V()?.ph_registro&&V().ph_registro!==x.id?'Criterio mostrado para otra medición':grupos[1][1].includes(k)?'Sin criterio aprobado':'Dato registrado'),ev?.criterio_version?h('small',{},'Criterio '+ev.criterio_version):null);
  }
  function fichaInicial(x) {
    const d=lectura(x), conocidos=new Set(grupos.flatMap(g=>g[1]));
    return h('article',{class:'v7-card v9-ficha'},h('h3',{},'Análisis inicial · vasija '+x.vasija),h('p',{class:'muted'},`Muestra ${fechaHora(x.fecha_muestra)} · Carga ${fechaHora(x.registrado)} · ${x.autor} · v${x.version}`),...grupos.map(([t,ks])=>h('section',{class:'v9-bloque'},h('h4',{},t),h('div',{class:'v9-valores'},...ks.map(k=>valorFicha(k,d,x))))),...Object.keys(d).filter(k=>k!=='kg_procesados'&&!conocidos.has(k)).map(k=>valorFicha(k,d,x)),d.kg_recibidos==null&&d.kg_procesados!=null?h('p',{class:'muted'},'Registro histórico con peso procesado. Completá kg recibidos si corresponde; el dato original no se elimina.'):null,x.observaciones?h('p',{},x.observaciones):null,puedeCargar()?h('button',{type:'button',class:'ci-btn grande',onclick:()=>{const editor=editarInicial(x,d);raiz.querySelector('.v7-cuerpo').replaceChildren(cabPaso('2','Corregir análisis inicial','La revisión anterior se conserva en el historial.'),editor);}},'Editar análisis'):null);
  }
  function editarInicial(x,d) {
    const campos=grupos.flatMap(g=>g[1]), f=h('form',{class:'v7-form',onsubmit:accion(async()=>{const a=valores(f), datos={};for(const k of campos){const v=a[k];if(String(v??'')!==String(d[k]??'')){if(!['numero_pesada','merma_unidad','tipo_vasija','oenofoss','tipo_vino'].includes(k)&&v!==''){const n=Number(v.replace(',','.'));if(!Number.isFinite(n)||(k==='ph'&&(n<2||n>5)))throw Error('Revisá '+etiquetas[k]);datos[k]=n;}else datos[k]=v;}}if(!a.motivo?.trim())throw Error('Indicá el motivo de la corrección.');if(!Object.keys(datos).length)throw Error('No hay cambios en los datos.');await enviar(`/registros/${x.id}/corregir`,{version:x.version,datos,motivo:a.motivo});},'Corrección guardada. La versión anterior quedó en el historial.')},...grupos.map(([t,ks])=>bloque(t,...ks.map(k=>campo(etiquetas[k]+(unidades[k]?' ('+unidades[k]+')':''),k,{value:d[k]??'',...(k==='tipo_vino'?{tipo:'select',opciones:['PPAC','Vinos naturales']}:{}),num:!['numero_pesada','merma_unidad','tipo_vasija','oenofoss','tipo_vino'].includes(k)})))),h('p',{class:'muted'},'NPA: unidad pendiente de confirmación. Litros estimados: ingresar valor aprobado, sin fórmula configurada.'),campo('Motivo obligatorio','motivo',{tipo:'textarea'}),h('div',{class:'v7-acc'},h('button',{class:'ci-btn primario grande'},'Guardar corrección'),ir('analisis','Cancelar')));
    return f;
  }

  // Análisis cargados en el módulo Lotes para este lote: solo lectura, con el pH contra el criterio.
  function bloqueLab() {
    const lista = L.analisis_lotes || [];
    const fila = a => h('tr', {}, h('td', {}, a.fecha || '—'), h('td', {}, a.vasija || '—'),
      h('td', {class: a.evaluacion ? 'v7-' + a.evaluacion.estado : '', title: a.evaluacion?.texto || ''}, a.ph ?? '—', a.evaluacion ? ' ' + ({verde: '✓ dentro', rojo: '✗ fuera', gris: '· sin criterio'}[a.evaluacion.estado] || '') : ''),
      h('td', {}, a.at ?? '—'), h('td', {}, a.brix ?? '—'), h('td', {}, a.az_red ?? '—'), h('td', {}, a.so2_libre ?? '—'));
    return h('article', {class: 'v7-card'}, h('h3', {}, 'Análisis cargados en Lotes'),
      h('p', {class: 'muted'}, 'Lo que el laboratorio cargó en el módulo Lotes para el lote ' + (L.ing.lote || '') + '. El pH se compara con el criterio de mosto. Para usarlo en el flujo, cargalo como medición de esta vasija.'),
      lista.length ? h('div', {class: 'tabla-scroll'}, h('table', {class: 'v7-tabla'}, h('thead', {}, h('tr', {}, ...['Fecha', 'Vasija', 'pH', 'AT', 'Brix', 'Az. red.', 'SO₂ libre'].map(t => h('th', {}, t)))), h('tbody', {}, ...lista.map(fila))))
        : h('p', {class: 'muted'}, 'No hay análisis de este lote en el módulo Lotes.'));
  }
  function vistaAnalisis() {
    const ini = inicialV(), out = [cabPaso('2','Análisis iniciales','Registrá los datos de pesada, vasija FA y laboratorio.')] ;
    if (!ini) {
      if(!puedeCargar())return [...out,h('p',{class:'muted'},'No hay análisis inicial disponible para consultar.')];
      const f = h('form', {class: 'v7-form', onsubmit: accion(async () => {
        const x = valores(f), vas = resolverVasija(x, 'vasija'), num = ['kg_recibidos', 'merma', 'brix', 'ph', 'at', 'nfa', 'npa', 'litros_estimados', 'so2t', 'acido_malico', 'temperatura', 'bins'];
        const datos = Object.fromEntries(Object.entries(x).filter(([k, val]) => val !== '' && !['vasija', 'vasija__otra', 'fecha', 'responsable', 'observaciones'].includes(k)).map(([k, val]) => [k, num.includes(k) ? Number(String(val).replace(',', '.')) : val]));
        const guardado = await enviar('/registros', {op: uuid(), periodo_id: L.ing.periodo_id, vasija: vas, tipo: 'analisis_inicial', fecha_muestra: x.fecha, datos, responsable: x.responsable, observaciones: x.observaciones}, {encolable: true});
        if(guardado.pendiente)throw Error('Pendiente de sincronizar.'); vasija = vas; pestana = 'aprobacion';
      }, 'Análisis inicial guardado.')},
        bloque('Recepción y pesada',campo('Número de pesada','numero_pesada'),campo('Kg recibidos','kg_recibidos',{num:1}),campoVasija('vasija',{value:vasija,etiqueta:'Vasija FA *'}),campo('Merma de llenado','merma',{num:1}),campo('Unidad de merma','merma_unidad',{tipo:'select',opciones:['kg','L','cm']})),
        bloque('Muestra y análisis de laboratorio',campo('Fecha y hora de muestreo *','fecha',{type:'datetime-local',value:ahoraLocal(),required:true}),campo('Brix inicial','brix',{num:1}),campo('pH inicial','ph',{num:1}),campo('AcT inicial (g/L)','at',{num:1}),campo('OenoFOSS (resultado / referencia)','oenofoss'),campo('Grupo de criterios','tipo_vino',{tipo:'select',opciones:['PPAC','Vinos naturales'],value:L.info.natural?'Vinos naturales':'PPAC'}),campo('NPA (unidad a confirmar)','npa',{num:1}),campo('Responsable','responsable',{value:ciw.nombre||ciw.email||''})),
        bloque('Rendimiento',campo('Litros estimados (L)','litros_estimados',{num:1})),h('p',{class:'muted'},'Litros estimados: ingresar el valor aprobado. La fórmula de cálculo aún no está configurada.'),
        h('details',{class:'v9-complementarios'},h('summary',{},'Datos complementarios de las planillas originales'),bloque('Datos complementarios',campo('Bins','bins',{num:1}),campo('Tipo de vasija','tipo_vasija'),campo('NFA (mg/L)','nfa',{num:1}),campo('SO₂ total (mg/L)','so2t',{num:1}),campo('Ácido málico (g/L)','acido_malico',{num:1}),campo('Temperatura (°C)','temperatura',{num:1}))),
        campo('Observaciones', 'observaciones', {tipo: 'textarea'}), h('button', {class: 'ci-btn primario grande'}, 'Guardar análisis inicial'));
      const indicador=h('p',{class:'v7-chip','data-c':'gris'},'Ingresá pH para evaluar el criterio');f.append(indicador);const evaluar=()=>{const x=valores(f),[estado,texto]=phLocal(x.ph,x.tipo_vino==='Vinos naturales');indicador.setAttribute('data-c',estado);indicador.textContent=texto;};f.addEventListener('input',evaluar);f.addEventListener('change',evaluar);
      return [...out,f];
    }
    return [...out,fichaInicial(ini),ir('aprobacion','Ir a aprobación técnica →')];
  }
  function decisiones(tipo){const dec=deV(L.decisiones).filter(d=>d.tipo===tipo);return dec.map(d=>h('article',{class:'v7-card'},h('h4',{},({'no_requiere_th2':'No requiere corrección','confirmar_ph':'pH confirmado para siembra','fin_fa':'Fin de FA confirmado'})[d.tipo]||d.tipo),h('p',{},`${fechaHora(d.fecha)} · ${d.autor}${d.motivo?' · '+d.motivo:''} · criterio ${d.criterio_version||'—'}`)));}
  function vistaAprobacion(){
    const out=[cabPaso('3','Aprobación de técnico','Revisá kilos, mermas y análisis. Registrá si corresponde una corrección.')], ini=inicialV(), ots=deV(L.ots).filter(o=>o.tipo==='th2'&&o.estado!=='cancelada'), dec=decisiones('no_requiere_th2');
    if(!ini)return [...out,h('p',{class:'v7-bloq'},'Falta el análisis inicial.'),ir('analisis','Ir al análisis')];
    const d=lectura(ini);out.push(h('div',{class:'v7-card'},h('h3',{},'Datos a revisar'),h('div',{class:'v9-valores'},...['kg_recibidos','merma','merma_unidad','brix','ph','at','npa'].map(k=>valorFicha(k,d,ini))),ir('analisis','Ver análisis completo')));
    if(ots.length||dec.length)return [...out,...dec,...(ots.length?[listaOT(ots)]:[]),ir(ots.length?'correccion':'confirmacion',ots.length?'Ir a corrección de pH →':'Ir a confirmación de pH →')];
    const pendiente=P.tecnico&&V()?.proxima.clave==='revision_tecnica';
    // pH verde: la decisión (queda registrada) y la confirmación van en un solo formulario, en este orden.
    if(pendiente&&V().ph.estado==='verde')return [...out,formConfirmarPh(registrosV(),{guiado:true}),h('details',{class:'v9-complementarios'},h('summary',{},'Prefiero corregir con ácido tartárico (TH2)'),formRevision())];
    return [...out,pendiente?formRevision():h('p',{class:'v7-bloq'},'Esperando revisión del técnico.')];
  }
  function vistaCorreccion(){
    const out=[cabPaso('4','Corrección de pH (opcional)','Ejecutá la OT de ácido tartárico y registrá el análisis posterior.')], ots=deV(L.ots).filter(o=>o.tipo==='th2'&&o.estado!=='cancelada'), dec=decisiones('no_requiere_th2');
    if(dec.length)return [...out,...dec,ir('confirmacion','Ir a confirmación de pH →')];
    if(!ots.length)return [...out,h('p',{class:'v7-bloq'},'Falta registrar la decisión técnica.'),ir('aprobacion','Ir a aprobación')];
    out.push(listaOT(ots));
    const regs=registrosV().filter(x=>x.tipo==='post_correccion');out.push(...regs.map(x=>fichaRegistro(x,'Análisis posterior a la corrección')));
    if(ots.some(o=>o.estado==='ejecutada')){if(puedeCargar())out.push(formPost());out.push(ir('confirmacion','Ir a confirmación de pH →'));}else out.push(h('p',{class:'v7-bloq'},'La corrección debe estar ejecutada por completo antes de tomar la muestra posterior.'));
    return out;
  }
  function vistaConfirmacion(){
    const out=[cabPaso('5','Confirmación de pH','Seleccioná una medición válida y aprobá la receta antes de emitir la OT de siembra.')], v=V(), dec=decisiones('confirmar_ph'), regs=registrosV();
    if(dec.length)return [...out,...dec,ir('siembra','Ver OT de siembra →')];
    if(v)out.push(h('article',{class:'v7-card'},h('h3',{},'Criterio de pH'),chip(v.ph.estado,v.ph.texto),v.ph.criterio_version?h('p',{class:'muted'},'Versión: '+v.ph.criterio_version):null));
    if(v?.proxima.clave==='revision_tecnica'&&v.ph.estado==='verde'&&P.tecnico)out.push(h('p',{class:'v7-bloq'},'Falta registrar la decisión técnica. Se hace junto con esta confirmación, en un solo formulario, en Aprobación técnica.'),ir('aprobacion','Ir a decisión técnica y confirmación →'));
    else if(v?.proxima.clave==='confirmar_ph'){if(puedeCargar())out.push(h('details',{class:'v9-complementarios'},h('summary',{},'Registrar otra medición de pH'),formPost()));if(P.tecnico)out.push(formConfirmarPh(regs));else out.push(h('p',{class:'v7-bloq'},'Esperando confirmación del técnico.'));}else out.push(h('p',{class:'v7-bloq'},v?.proxima.texto||'Falta el análisis inicial.'),ir(etapaSiguiente(v?.proxima.clave),'Ir a la etapa pendiente'));
    return out;
  }
  function vistaOrdenTipo(tipo,titulo,desc){const ots=deV(L.ots).filter(o=>o.tipo===tipo);return [cabPaso(tipo==='siembra'?'6':'7',titulo.replace(/^\d+ · /,''),desc),listaOT(ots),!ots.length?ir(tipo==='siembra'?'confirmacion':'siembra','Ir a la etapa anterior'):null].filter(Boolean);}
  function fichaRegistro(x, titulo) {
    const d = typeof x.datos === 'string' ? JSON.parse(x.datos) : x.datos;
    return h('div', {class: 'v7-card'}, h('h4', {}, titulo), h('p', {class: 'muted'}, `Muestra: ${fechaHora(x.fecha_muestra)} · cargado ${fechaHora(x.registrado)} por ${x.autor}${x.version > 1 ? ` · corregido (v${x.version})` : ''}`),
      h('dl', {class: 'v7-dl'}, ...Object.entries(d).flatMap(([k, val]) => [h('dt', {}, k.replace(/_/g, ' ')), h('dd', {}, String(val))])),
      x.observaciones ? h('p', {}, x.observaciones) : null,
      h('button', {class: 'ci-btn chico', type: 'button', onclick: () => corregir(x, d)}, 'Corregir'));
  }
  async function corregir(x, d) {
    const lista = datosCorregibles(d);
    if (!lista.length) { avisar('Este registro no tiene datos para corregir.', true); return; }
    const r = await pedirDatos({titulo: 'Corregir registro', texto: 'Elegí el dato, escribí el valor nuevo y el motivo. El valor anterior queda en el historial.', si: 'Guardar corrección', validar: v => armarCorreccion(d, v),
      campos: [{name: 'clave', label: 'Dato a corregir', tipo: 'select', valor: lista[0].clave, requerido: true, opciones: lista.map(i => ({valor: i.clave, texto: i.clave.replace(/_/g, ' ') + ' · actual: ' + (i.actual || 'vacío')}))}, {name: 'valor', label: 'Nuevo valor'}, {name: 'motivo', label: 'Motivo', tipo: 'textarea', requerido: true}]});
    if (!r) return;
    const c = armarCorreccion(d, r);
    accion(() => enviar(`/registros/${x.id}/corregir`, {version: x.version, datos: c.datos, motivo: c.motivo}), 'Corrección guardada. El valor anterior quedó en el historial.')();
  }
  function formRevision() {
    let modo = null;
    const f = h('form', {class: 'v7-form', onsubmit: accion(async () => {
      const x = valores(f);
      if (!modo) throw Error('Elegí la decisión técnica.');
      if (modo === 'no') await enviar('/tecnico/no-requiere', {op: uuid(), periodo_id: L.ing.periodo_id, vasija, revisado: x.revisado === 'on', motivo: x.motivo, excepcion_merma: x.excepcion_merma || undefined});
      else await enviar('/tecnico/th2', {op: uuid(), periodo_id: L.ing.periodo_id, vasija, revisado: x.revisado === 'on', datos: x, excepcion_merma: x.excepcion_merma || undefined});
    }, 'Revisión técnica registrada.')});
    const th2 = h('div', {class: 'v7-campos v9-decision-campos',hidden:true}, campo('Producto', 'producto', {value: 'Ácido tartárico (TH2)'}), campo('Dosis aprobada', 'dosis', {num: 1}), campo('Unidad de dosis', 'unidad_dosis', {tipo: 'select', opciones: ['g/L', 'g/hL', 'kg/m³']}), campo('Cantidad total', 'cantidad', {num: 1}), campo('Unidad', 'unidad', {tipo: 'select', opciones: ['g', 'kg']}), campo('Base de cálculo (fórmula o ensayo aprobado) *', 'base_calculo'), campo('Responsable', 'responsable'), campo('Instrucciones', 'instrucciones', {tipo: 'textarea'}));
    const no = h('div', {hidden: true}, campo('Motivo *', 'motivo', {tipo: 'textarea'}));
    const guardar=h('button',{class:'ci-btn primario grande',disabled:true},'Registrar decisión');
    f.append(h('h3', {}, 'Decisión técnica'), h('p', {class: 'muted'}, 'La cantidad de ácido sale de la fórmula o el ensayo aprobado: la app no la calcula desde el pH.'),
      h('label', {class: 'v7-check'}, h('input', {type: 'checkbox', name: 'revisado', required: true}), ' Revisé kilos, mermas y análisis'),
      h('div', {class: 'v7-seg'}, h('button', {type: 'button', 'aria-pressed': 'false', onclick: e => { modo = 'th2'; th2.hidden = false; no.hidden = true; guardar.disabled=false; e.target.setAttribute('aria-pressed', 'true'); e.target.nextSibling.setAttribute('aria-pressed', 'false'); }}, 'Aprobar OT de TH2'),
        h('button', {type: 'button', 'aria-pressed': 'false', onclick: e => { modo = 'no'; th2.hidden = true; no.hidden = false; guardar.disabled=false; e.target.setAttribute('aria-pressed', 'true'); e.target.previousSibling.setAttribute('aria-pressed', 'false'); }}, 'No requiere corrección')),
      th2, no, bloqueExcepciones(false), guardar);
    return f;
  }
  function formPost() {
    const f = h('form', {class: 'v7-form', onsubmit: accion(() => { const x = valores(f); return enviar('/registros', {op: uuid(), periodo_id: L.ing.periodo_id, vasija, tipo: 'post_correccion', fecha_muestra: x.fecha, datos: {ph: Number(x.ph), at: x.at ? Number(x.at) : undefined}, responsable: x.responsable}, {encolable: true}); }, 'Análisis guardado.')},
      h('h3', {}, 'Análisis de pH'), (() => { const t = deV(L.ots).find(o => o.tipo === 'th2' && o.ejecucion?.fecha_real); return h('p', {class: t ? 'v7-bloq' : 'muted'}, t ? `La muestra tiene que ser POSTERIOR a la ejecución del TH2 (${fechaHora(t.ejecucion.fecha_real)}).` : 'Después de una corrección, tomá la muestra una vez ejecutada la OT.'); })(),
      h('div', {class: 'v7-campos'}, campo('Fecha y hora de muestreo', 'fecha', {type: 'datetime-local', value: ahoraLocal(), required: true}), campo('pH', 'ph', {num: 1, required: true}), campo('Acidez total (g/L)', 'at', {num: 1}), campo('Responsable', 'responsable', {value: ciw.nombre || ciw.email || ''})),
      h('button', {class: 'ci-btn primario'}, 'Guardar análisis'));
    return f;
  }
  function receta(prefijo, titulo, opcional) {
    const adicionales=h('div',{});let i=0;
    const agregar=()=>{const pre=prefijo+'a'+i+++'_';const row=bloque('Agregado adicional',campo('Producto',pre+'producto',{required:true}),campo('Dosis aprobada',pre+'dosis',{num:1,required:true}),campo('Unidad de dosis',pre+'unidad_dosis',{tipo:'select',opciones:['g/hL','g/L','mL/hL','mL/L']}),h('p',{'data-calculo':pre},'Cantidad: —'));row.append(h('button',{type:'button',class:'ci-btn chico',onclick:()=>row.remove()},'Quitar agregado'));adicionales.append(row);};
    return h('fieldset', {class: 'v7-receta'}, h('legend', {}, titulo + (opcional ? ' (si falta, queda pendiente de aprobación)' : '')),
      h('div', {class: 'v7-campos'}, campo('Producto', prefijo + 'producto'), campo('Dosis aprobada', prefijo + 'dosis', {num: 1}), campo('Unidad de dosis', prefijo + 'unidad_dosis', {tipo: 'select', opciones: ['g/hL', 'g/L', 'mL/hL', 'mL/L', 'g/vasija']}), h('p', {class:'v7-ok', 'data-calculo':prefijo}, 'Cantidad: —'), campo('Responsable', prefijo + 'responsable'), campo('Instrucciones', prefijo + 'instrucciones', {tipo: 'textarea'})),adicionales,h('button',{type:'button',class:'ci-btn',onclick:agregar},'+ Agregar otro producto'));
  }
  const extraReceta=(x,p)=>Object.keys(x).filter(k=>new RegExp('^'+p+'a[0-9]+_producto$').test(k)).map(k=>{const pre=k.slice(0,-8);return {producto:x[k],dosis:x[pre+'dosis'],unidad_dosis:x[pre+'unidad_dosis']};});
  const sacar = (x, p) => Object.fromEntries(Object.entries(x).filter(([k]) => k.startsWith(p)).map(([k, v]) => [k.slice(p.length), v]));
  // Excepciones por casos puntuales (solo técnico): quedan con motivo en la decisión y en la OT.
  function bloqueExcepciones(conPh = true) {
    const ex = (name, titulo, ayuda) => { const t = h('textarea', {name, rows: 2, minlength: 10, hidden: true, placeholder: 'Motivo (obligatorio, queda registrado)'}); return h('div', {}, h('label', {class: 'v7-check'}, h('input', {type: 'checkbox', onchange: e => { t.hidden = !e.target.checked; t.required = e.target.checked; if (!e.target.checked) t.value = ''; }}), ' ' + titulo), h('p', {class: 'muted'}, ayuda), t); };
    return h('details', {class: 'v7-receta'}, h('summary', {}, 'Excepción por caso puntual'),
      h('p', {class: 'muted'}, '¿El pH está mal cargado? Corregilo desde el historial con “Corregir registro” (queda el valor anterior). Si está fuera de criterio, la vía normal es la OT de TH2. Usá la excepción solo para casos puntuales.'),
      conPh ? ex('excepcion_ph', 'Liberar la siembra con el pH fuera de criterio', 'Por ejemplo: vino natural, ensayo o decisión enológica.') : null,
      ex('excepcion_merma', 'Aprobar la merma por excepción', 'Si faltan kilos o merma, o la merma es anómala, y se acepta igual.'));
  }
  // Receta conocida (OT B005 agregados siembra): Nutristar org 130 g por esfera.
  const recetaConocida = () => /^esfera/i.test(String(vasija)) ? {n_producto: 'Nutristar org', n_dosis: '130', n_unidad_dosis: 'g/vasija', n_instrucciones: 'Según OT B005 agregados siembra.'} : {};
  function formConfirmarPh(regs, {guiado = false} = {}) {
    const conPh = regs.filter(x => (typeof x.datos === 'string' ? JSON.parse(x.datos) : x.datos).ph !== undefined);
    const f = h('form', {class: 'v7-form', onsubmit: accion(async () => { const x = valores(f); if (guiado) await enviar('/tecnico/no-requiere', {op: uuid(), periodo_id: L.ing.periodo_id, vasija, revisado: x.revisado === 'on', motivo: x.motivo}); const cuerpo = {op: uuid(), periodo_id: L.ing.periodo_id, vasija, registro_id: x.registro_id, receta: sacar(x, 's_'), receta_nutrientes: sacar(x, 'n_'), adicionales_siembra:extraReceta(x,'s_'), adicionales_nutrientes:extraReceta(x,'n_'), calculo_litros:x.calculo_litros, revisado:x.revisado==='on', excepcion_ph:x.excepcion_ph||undefined, demora_nutrientes_horas:x.demora_nutrientes_horas, excepcion_merma:x.excepcion_merma||undefined}; try { await enviar('/tecnico/confirmar-ph', cuerpo); } catch (err) { if (guiado) { pestana = 'confirmacion'; await recargar(); throw new Error('La decisión técnica ya quedó registrada, falta confirmar el pH. ' + err.message); } throw err; } pestana='siembra'; }, 'pH confirmado. La OT de siembra se emitió y se envió a la cola de impresión.')},
      h('h3', {}, guiado ? 'Decisión técnica y confirmación de pH' : 'Confirmar pH para siembra'), guiado ? h('p', {class: 'muted'}, 'El pH está dentro del criterio. Se registra primero la decisión “no requiere corrección” y enseguida se confirma el pH y se emite la siembra.') : null,
      guiado ? h('label', {class: 'v7-campo'}, 'Decisión: no requiere corrección. Motivo *', h('textarea', {name: 'motivo', rows: 2, required: true}, motivoPhVerde(V()?.ph.texto))) : null,
      h('label', {class: 'v7-campo'}, 'Medición de pH', h('select', {name: 'registro_id', required: true}, ...conPh.reverse().map(x => { const d = typeof x.datos === 'string' ? JSON.parse(x.datos) : x.datos; return h('option', {value: x.id}, `pH ${d.ph} · ${fechaHora(x.fecha_muestra)} · ${x.tipo.replace('_', ' ')}`); }))),
      h('label',{class:'v7-check'},h('input',{type:'checkbox',name:'revisado',required:true}),' Revisé kilos, merma y análisis de esta vasija.'),campo('Litros confirmados de esta vasija *','calculo_litros',{num:1,required:true,value:inicialV()?lectura(inicialV()).litros_estimados??'':''}),h('p',{class:'muted'},'Confirmá los litros y las dosis aprobadas. La cantidad se calcula, no se deduce del pH.'),receta('s_', 'Receta de siembra (levadura)'), receta('n_', 'Receta de nutrientes', true), campo('Nutrientes: horas después de ejecutar la siembra','demora_nutrientes_horas',{num:1,value:24}), bloqueExcepciones(),
      h('button', {class: 'ci-btn primario grande'}, guiado ? 'Registrar decisión, confirmar pH y emitir OT de siembra' : 'Confirmar pH y emitir OT de siembra'));
    const calcular=()=>{const x=valores(f), l=Number(String(x.calculo_litros).replace(',','.'));for(const el of f.querySelectorAll('[data-calculo]')){const pre=el.dataset.calculo;const d=Number(String(x[pre+'dosis']).replace(',','.')),u=x[pre+'unidad_dosis'],q=u==='g/vasija'?d:d*l/(u.endsWith('/hL')?100:1);el.textContent='Cantidad: '+(d>0&&l>0&&Number.isFinite(q)?Number(q.toFixed(6))+' '+u.split('/')[0]:'—');}};for(const [k,v] of Object.entries(recetaConocida())){const el=f.elements[k];if(el&&!el.value)el.value=v;}f.addEventListener('input',calcular);f.addEventListener('change',calcular);calcular();
    return f;
  }

  // ---------- órdenes ----------
  function listaOT(ots) {
    if (!ots.length) return h('p', {class: 'muted'}, 'Esta vasija todavía no tiene órdenes de trabajo.');
    return h('div', {class: 'v7-grid'}, ...ots.map(o => tarjetaOT(o)));
  }
  function tarjetaOT(o) {
    const tr = (L?.trabajos || []).filter(t => t.ot_id === o.id), ult = tr[tr.length - 1];
    return h('article', {class: 'v7-card v7-ot', 'data-estado': o.estado},
      h('div', {class: 'v7-ot-top'}, h('b', {}, `OT ${o.numero}`), chip(o.estado === 'ejecutada' ? 'verde' : o.estado === 'cancelada' ? 'gris' : o.estado === 'parcial' || o.estado === 'borrador' ? 'rojo' : 'azul', ESTADO_OT[o.estado])),
      h('div', {}, `${TIPO_OT[o.tipo]} · vasija ${o.vasija} · v${o.version}`),
      o.programada_para && ['programada', 'borrador'].includes(o.estado) ? h('div', {class: 'v7-bloq'}, `Programada para ${fechaHora(o.programada_para)} (${restante(o.programada_para)})${o.estado === 'borrador' ? ' · BLOQUEADA: falta aprobar la receta' : ''}`) : null,
      ult ? h('div', {class: 'muted'}, ESTADO_IMP[ult.estado] + (ult.impresora_id ? '' : ' · sin impresora configurada: usá “Imprimir”')) : null,
      h('button', {class: 'ci-btn', type: 'button', onclick: () => abrirOT(o.id)}, 'Abrir'));
  }
  async function abrirOT(id) {
    const d = await api('/ot/' + id), o = d.ot, dlg = $('dialog-ot'), cuerpo = $('ot-cuerpo');
    const refrescar = async () => { if (L) await recargar(); if (window.vendimiaMisOrdenes) window.vendimiaMisOrdenes(); };
    const recarga = async () => { dlg.close(); await refrescar(); };
    const enSitio = async () => { await refrescar(); await abrirOT(id); };
    const act = (fn, ok, {sitio = false} = {}) => async e => { e?.preventDefault?.(); try { await fn(); avisar(ok); await (sitio ? enSitio() : recarga()); } catch (err) { avisar(err.message, true); } };
    const datos = Object.entries(o.datos || {}).filter(([k, v]) => v !== '' && v !== null && typeof v !== 'object');
    const cabeza = [h('h2', {}, `OT ${o.numero} · ${TIPO_OT[o.tipo]}`), h('p', {}, chip('azul', ESTADO_OT[o.estado]), ` · vasija ${o.vasija} · versión ${o.version}`)];
    const detalle = [
      h('dl', {class: 'v7-dl'}, ...datos.flatMap(([k, v]) => [h('dt', {}, k.replace(/_/g, ' ')), h('dd', {}, String(v))])),...(o.datos.adicionales||[]).map(a=>h('p',{},`${a.producto} · ${a.dosis} ${a.unidad_dosis} → ${a.cantidad} ${a.unidad}`)),...(o.ejecucion?.adicionales||[]).map(a=>h('p',{},`Ejecutado: ${a.producto} · ${a.cantidad} ${a.unidad}`)),
      o.programada_para ? h('p', {}, `Programada para ${fechaHora(o.programada_para)} · ${restante(o.programada_para)}`) : null,
      o.ejecucion ? h('p', {class: 'v7-ok'}, `Ejecutó ${o.ejecucion.ejecutor} · real ${fechaHora(o.ejecucion.fecha_real)} · registrado ${fechaHora(o.ejecucion.registrado)} · ${o.ejecucion.producto || ''} ${o.ejecucion.cantidad ?? ''} ${o.ejecucion.unidad || ''} ${o.ejecucion.lote_insumo ? '· lote ' + o.ejecucion.lote_insumo : ''} ${o.ejecucion.completa ? '' : '· PARCIAL'}`) : null,
      o.ejecucion?.vasija_cambiada ? h('p', {class: 'v7-bloq'}, `Vasija cambiada por el técnico: de ${o.ejecucion.vasija_cambiada.de} a ${o.ejecucion.vasija_cambiada.a}.`) : null,
      h('div', {class: 'v7-acc'}, h('a', {class: 'ci-btn', href: `/vendimia/api/ot/${o.id}/documento`, target: '_blank', rel: 'noopener'}, 'Imprimir / ver documento'),
        !['borrador', 'programada', 'cancelada'].includes(o.estado) ? h('button', {class: 'ci-btn', type: 'button', onclick: act(() => api(`/ot/${o.id}/reimprimir`, {op: uuid()}), 'Reimpresión enviada a la cola con el mismo número de OT.')}, 'Reimprimir (cola)') : null)];
    const impresion = d.trabajos.length ? [h('h4', {}, 'Impresión'), h('ul', {}, ...d.trabajos.map(t => h('li', {}, `${fechaHora(t.creado)} · v${t.version}${t.reimpresion ? ' · reimpresión' : ''} · ${ESTADO_IMP[t.estado]}${t.error ? ' · ' + t.error : ''} `, ['enviado', 'en_cola', 'tomado'].includes(t.estado) ? h('button', {class: 'ci-btn chico', type: 'button', onclick: act(() => api(`/impresion/${t.id}/confirmar`, {}), 'Impresión confirmada.')}, 'Salió en papel') : null)))] : [];
    // El operario ve primero lo que tiene que hacer: la ejecución va arriba del detalle.
    const ejecucion = [];
    if (P.operario && ['emitida', 'en_ejecucion', 'parcial'].includes(o.estado)) {
      const vasijaCampo = P.tecnico ? campoVasija('vasija', {value: o.vasija, etiqueta: 'Vasija (solo el técnico puede cambiarla)', base: [o.vasija]}) : h('label', {class: 'v7-campo'}, 'Vasija (fija de la orden)', h('input', {value: o.vasija, disabled: true, readonly: true}));
      const f = h('form', {class: 'v7-form', onsubmit: act(async () => { const x = valores(f); const vas = P.tecnico ? resolverVasija(x, 'vasija') : o.vasija; const r = await enviar(`/ot/${o.id}/ejecutar`, {op: f.dataset.op, completa: x.completa === 'si', fecha_real: x.fecha_real, producto: x.producto, cantidad: x.cantidad, unidad: x.unidad, lote_insumo: x.lote_insumo, vasija: vas, observaciones: x.observaciones, adicionales:(o.datos.adicionales||[]).map((a,i)=>({cantidad:x['extra_cantidad_'+i],lote_insumo:x['extra_lote_'+i]}))}, {encolable: true}); if (r.pendiente) throw new Error('Quedó pendiente de sincronizar.'); }, 'Ejecución registrada.')},
        h('h3', {}, 'Confirmar ejecución'), h('div', {class: 'v7-campos'}, campo('Fecha y hora real de ejecución', 'fecha_real', {type: 'datetime-local', value: ahoraLocal(), required: true}), campo('Producto utilizado', 'producto', {value: o.datos.producto || ''}), campo('Cantidad utilizada', 'cantidad', {num: 1, value: o.datos.cantidad || ''}), campo('Unidad', 'unidad', {value: o.datos.unidad || 'L'}), campo('Lote de insumo', 'lote_insumo'), vasijaCampo, campo('¿Quedó completa?', 'completa', {tipo: 'select', opciones: ['si', 'parcial']})),
        ...(o.datos.adicionales||[]).map((a,i)=>bloque('Agregado · '+a.producto+' ('+a.unidad+')',campo('Cantidad real','extra_cantidad_'+i,{num:true,required:true,value:a.cantidad}),campo('Lote de insumo','extra_lote_'+i))),campo('Observaciones', 'observaciones', {tipo: 'textarea'}), h('button', {class: 'ci-btn primario grande'}, 'Confirmar ejecución'));
      f.dataset.op = uuid();
      ejecucion.push(o.estado === 'emitida' ? h('button', {class: 'ci-btn', type: 'button', onclick: act(() => api(`/ot/${o.id}/iniciar`, {op: uuid()}), 'Orden iniciada: pasó a En ejecución.', {sitio: true})}, 'Indicar inicio') : null, f,
        h('button', {class: 'ci-btn', type: 'button', onclick: async () => { const r = await pedirDatos({titulo: 'Registrar incidencia', texto: 'Queda anotada en la trazabilidad de la OT.', campos: [{name: 'texto', label: '¿Qué pasó?', tipo: 'textarea', requerido: true}], si: 'Registrar'}); if (!r) return; await act(() => api(`/ot/${o.id}/incidencia`, {op: uuid(), texto: r.texto}), 'Incidencia registrada.', {sitio: true})(); }}, 'Registrar incidencia'));
    }
    const tecnico = [];
    if (P.tecnico && ['borrador', 'aprobada', 'programada', 'emitida', 'en_ejecucion', 'parcial'].includes(o.estado)) {
      const f = h('form', {class: 'v7-form', onsubmit: act(async () => { const x = valores(f); await api(`/ot/${o.id}/${o.estado === 'borrador' ? 'aprobar' : 'editar'}`, {version: o.version, datos: x, motivo: x.motivo}); }, o.estado === 'borrador' ? 'Receta aprobada.' : 'OT modificada: quedó registrada la versión anterior.')},
        h('h3', {}, o.estado === 'borrador' ? 'Aprobar receta' : 'Modificar datos aprobados'), h('div', {class: 'v7-campos'}, ...['producto', 'dosis', 'unidad_dosis', 'cantidad', 'unidad', 'responsable'].map(k => campo(k.replace('_', ' '), k, {value: o.datos[k] || ''})), campo('Instrucciones', 'instrucciones', {value: o.datos.instrucciones || ''})),
        o.estado !== 'borrador' ? campo('Motivo del cambio *', 'motivo', {required: true}) : null, h('button', {class: 'ci-btn primario'}, o.estado === 'borrador' ? 'Aprobar' : 'Guardar nueva versión'));
      tecnico.push(f, h('button', {class: 'ci-btn peligro', type: 'button', onclick: async () => { const r = await pedirDatos({titulo: 'Cancelar la OT ' + o.numero, texto: 'La orden queda cancelada, igual que sus movimientos solicitados.', campos: [{name: 'motivo', label: 'Motivo de la cancelación', tipo: 'textarea', requerido: true}], si: 'Cancelar la OT', no: 'Volver', peligro: true}); if (!r) return; await act(() => api(`/ot/${o.id}/cancelar`, {motivo: motivoObligatorio(r.motivo, 'la cancelación')}), 'OT cancelada.')(); }}, 'Cancelar OT'));
    }
    if (P.tecnico && o.estado === 'ejecutada' && o.tipo === 'siembra') tecnico.push(h('button', {class: 'ci-btn', type: 'button', onclick: async () => { const r = await pedirDatos({titulo: 'Corregir hora de ejecución', texto: 'Elegí la fecha y hora real. Los nutrientes se reprograman si corresponde.', campos: [{name: 'fecha', label: 'Nueva fecha y hora real', tipo: 'datetime-local', valor: aDatetimeLocal(o.ejecucion?.fecha_real), requerido: true}, {name: 'motivo', label: 'Motivo', tipo: 'textarea', requerido: true}], si: 'Guardar', validar: v => armarCorreccionHora(v)}); if (!r) return; const c = armarCorreccionHora(r); await act(() => api(`/ot/${o.id}/corregir-ejecucion`, c), 'Ejecución corregida; los nutrientes se reprogramaron si correspondía.')(); }}, 'Corregir hora de ejecución'));
    const traza = [h('h4', {}, 'Trazabilidad'), h('ul', {class: 'v7-mini'}, ...d.eventos.map(e => h('li', {}, `${fechaHora(e.fecha)} · v${e.version} · ${e.evento.replace(/_/g, ' ')} · ${e.autor}`)))];
    cuerpo.replaceChildren(...[...cabeza, ...ejecucion, ...detalle, ...impresion, ...tecnico, ...traza].filter(Boolean)); if (!dlg.open) dlg.showModal();
  }

  async function pendientes() {
    const d = await api('/mis-ordenes'), dlg = $('dialog-ot');
    pintarPendientes($('ot-cuerpo'), d, id => abrirOT(id).catch(e => avisar(e.message, true)));
    if (!dlg.open) dlg.showModal();
  }

  // ---------- control ----------
  function vistaControl() {
    const regs = deV(L.registros).filter(x => !x.anulado && !lectura(x).plan_movimientos);
    const f = h('form', {class: 'v7-form', onsubmit: accion(() => { const x = valores(f), datos = {}; for (const k of ['brix', 'temperatura', 'az_gl', 'ph', 'az_red', 'av']) if (x[k] !== '') datos[k] = Number(String(x[k]).replace(',', '.')); datos.muestra_120ml=x.muestra_120ml==='on'?'Sí':'No'; datos.recibio=x.recibio; datos.emitio=x.responsable; recordarRecibio(ciw.email, x.recibio); const vasCtl = resolverVasija(x, 'vasija'); if (x.operacion) { datos.operacion = x.operacion; datos.tiempo = x.tiempo; } return enviar('/registros', {op: uuid(), periodo_id: L.ing.periodo_id, vasija: vasCtl, tipo: 'control', fecha_muestra: x.fecha, datos, responsable: x.responsable, observaciones: x.observaciones}, {encolable: true}); }, 'Control guardado.')},
      h('h3', {}, 'RCI 14 · Registro de control de temperatura y Brix'), h('div', {class: 'v7-campos'}, campo('Fecha y hora de medición', 'fecha', {type: 'datetime-local', value: ahoraLocal(), required: true}), campoVasija('vasija', {value: vasija}), campo('Brix', 'brix', {num: 1}), campo('Temperatura (°C)', 'temperatura', {num: 1}), campo('Azúcar (g/L)', 'az_gl', {num: 1}), campo('pH', 'ph', {num: 1}), campo('Az. red.', 'az_red', {num: 1}), campo('AV', 'av', {num: 1}),
        h('label', {class: 'v7-campo'}, 'Operación', h('select', {name: 'operacion'}, h('option', {value: ''}, '—'), ...OPERACIONES.map(o => h('option', {}, o)))), campo('Tiempo (min)', 'tiempo', {num: 1}), campo('Emitió / responsable', 'responsable', {value: ciw.nombre || ciw.email || ''}),campo('Recibió','recibio',{value:leerRecibio(ciw.email)}),h('label',{class:'v7-check'},h('input',{type:'checkbox',name:'muestra_120ml'}),' Muestra 120 ml tomada')),
      campo('Observaciones', 'observaciones', {tipo: 'textarea'}), h('button', {class: 'ci-btn primario grande'}, 'Guardar control'));
    const desde = h('input', {type: 'date'}), graf = h('div', {}), tabla = h('div', {class: 'v6-tabla-w'});
    const pintar = () => {
      const pts = regs.filter(x => !desde.value || x.fecha_muestra.slice(0, 10) >= desde.value).map(x => { const d = typeof x.datos === 'string' ? JSON.parse(x.datos) : x.datos; return {fecha: x.fecha_muestra.slice(0, 10), brix: d.brix ?? null, temperatura: d.temperatura ?? null, x, d}; });
      graf.innerHTML = graficoSVG(pts);
      const t = h('table', {class: 'v6-tabla'}, h('tr', {}, ...['Medición', 'Carga', 'Tipo', 'Brix', '°C', 'Otros', 'Autor'].map(c => h('th', {}, c))),
        ...pts.map(p => h('tr', {}, h('td', {}, fechaHora(p.x.fecha_muestra)), h('td', {}, fechaHora(p.x.registrado)), h('td', {}, p.x.tipo.replace('_', ' ')), h('td', {}, p.d.brix ?? ''), h('td', {}, p.d.temperatura ?? ''), h('td', {}, Object.entries(p.d).filter(([k]) => !['brix', 'temperatura'].includes(k)).map(([k, v]) => k + ': ' + v).join(' · ')), h('td', {}, p.x.autor + (p.x.version > 1 ? ` (v${p.x.version})` : '')))));
      tabla.replaceChildren(t);
    };
    desde.oninput = pintar; pintar();
    const ag = deV(L.ots).filter(o => ['th2', 'siembra', 'nutrientes', 'agregado'].includes(o.tipo));
    return [puedeCargar()?f:null, h('h3', {}, `Historial y gráfico · vasija ${vasija}`), h('label', {class: 'v7-campo'}, 'Desde', desde), graf, tabla,
      h('h3', {}, 'Agregados'), h('div', {class: 'v7-dos'},
        h('div', {}, h('h4', {}, 'Ejecutados'), h('ul', {}, ...ag.filter(o => o.estado === 'ejecutada').map(o => h('li', {}, `${fechaHora(o.ejecucion?.fecha_real)} · ${o.ejecucion?.producto} ${o.ejecucion?.cantidad ?? ''} ${o.ejecucion?.unidad || ''} · OT ${o.numero}`)))),
        h('div', {}, h('h4', {}, 'Solo planificados'), h('ul', {}, ...ag.filter(o => o.estado !== 'ejecutada' && o.estado !== 'cancelada').map(o => h('li', {}, `${o.datos.producto || TIPO_OT[o.tipo]} ${o.datos.cantidad || ''} ${o.datos.unidad || ''} · OT ${o.numero} · ${ESTADO_OT[o.estado]}`))))),
      h('article',{class:'v7-card'},h('h3',{},'Resumen de movimientos'),h('p',{},`${L.movs.length} movimiento(s) del lote · ${L.movs.filter(m=>m.estado==='ejecutado').length} ejecutado(s)`),ir('movimientos','Ver movimientos')),P.tecnico ? formOT('agregado', 'Planificar agregado (OT)') : null];
  }

  // ---------- movimientos ----------
  function formOT(tipo, titulo) {
    const mov = tipo !== 'agregado';
    const f = h('form', {class: 'v7-form', onsubmit: accion(() => { const x = valores(f); if (mov) { x.origen = vasija; x.destino = resolverVasija(x, 'destino'); if (normVasija(x.destino) === normVasija(vasija)) throw Error('El destino tiene que ser otra vasija distinta del origen.'); } delete x.destino__otra; return enviar('/tecnico/ot', {op: uuid(), periodo_id: L.ing.periodo_id, vasija, tipo: x.tipo || tipo, datos: {...x, total: x.total === 'on'}}); }, 'OT emitida y enviada a la cola de impresión.')},
      h('h3', {}, titulo), h('div', {class: 'v7-campos'},
        tipo === 'descube' ? campo('Tipo', 'tipo', {tipo: 'select', opciones: ['descube', 'desvinado']}) : null,
        tipo === 'descube' ? campo('Tipo de vinificación', 'tipo_vinificacion', {ph: 'Ej. tinto, rosado'}) : null,
        mov ? h('label', {class: 'v7-campo'}, 'Origen (vasija seleccionada)', h('input', {value: vasija, disabled: true, readonly: true})) : null, mov ? campoVasija('destino', {etiqueta: 'Destino *', excluir: [vasija]}) : null,
        tipo === 'movimiento' ? campo('Tipo de movimiento', 'tipo_mov', {tipo: 'select', opciones: ['trasiego', 'división', 'unión', 'corte', 'bajada a barricas']}) : null,
        mov ? campo('Fecha y hora prevista', 'fecha', {type: 'datetime-local', value: ahoraLocal()}) : campo('Producto', 'producto'),
        !mov ? campo('Dosis', 'dosis', {num: 1}) : null, !mov ? campo('Unidad de dosis', 'unidad_dosis', {tipo: 'select', opciones: ['g/hL', 'g/L', 'mL/hL']}) : null,
        campo(mov ? 'Litros' : 'Cantidad total', 'cantidad', {num: 1}), campo('Unidad', 'unidad', {tipo: 'select', opciones: mov ? ['L', 'kg'] : ['g', 'kg', 'mL', 'L']}),
        !mov ? campo('Lote de insumo', 'lote_insumo') : null, campo('Responsable *', 'responsable', {required: true}), campo('Instrucciones *', 'instrucciones', {tipo: 'textarea'})),
      mov ? h('label', {class: 'v7-check'}, h('input', {type: 'checkbox', name: 'total'}), ' Se vacía la vasija de origen') : null,
      h('button', {class: 'ci-btn primario'}, 'Emitir OT'));
    return f;
  }
  function planMovimientos(){
    const horas=['14:00','18:00','22:00','06:00'], ops=['','P','PS','J','C','DE','RC','RA','Rcm','Clapé a Clapé','Hielo','R1','R2','Mojar sombrero + Hielo','Otro'];
    const registros=registrosV().filter(r=>lectura(r).plan_movimientos);
    const f=h('form',{class:'v7-form',onsubmit:accion(async()=>{const x=valores(f),d={plan_movimientos:'RCI 08',fecha_plan:x.fecha_plan,emitio:x.responsable,recibio:x.recibio};recordarRecibio(ciw.email,x.recibio);for(let i=0;i<horas.length;i++){d['tipo_'+i]=x['tipo_'+i];d['tiempo_'+i]=x['tiempo_'+i];}if(!horas.some((_,i)=>d['tipo_'+i]))throw Error('Indicá al menos una operación.');await enviar('/registros',{op:uuid(),periodo_id:L.ing.periodo_id,vasija,tipo:'control',fecha_muestra:ahoraLocal(),datos:d,responsable:x.responsable,observaciones:x.observaciones},{encolable:true});},'Plan de movimientos guardado.')},h('h3',{},'Planilla movimientos de vasijas · RCI 08'),h('p',{class:'muted'},'Plan por vasija. No cambia su ubicación ni registra un trasiego ejecutado. El turno de 06:00 corresponde al día siguiente.'),campo('Fecha del plan','fecha_plan',{type:'date',value:ahoraLocal().slice(0,10),required:true}),...horas.map((hora,i)=>bloque('Hora '+hora,campo('Tipo','tipo_'+i,{tipo:'select',opciones:ops}),campo('Tiempo / indicación','tiempo_'+i))),bloque('Responsables',campo('Emitió','responsable'),campo('Recibió','recibio',{value:leerRecibio(ciw.email)})),h('p',{class:'muted'},'R1: 2 rotaciones completas; R2: 4 rotaciones completas. Bomba velocidad 2,5 para remontajes, según la planilla original.'),campo('Observaciones','observaciones',{tipo:'textarea'}),h('button',{class:'ci-btn primario grande'},'Guardar plan de movimientos'));
    return h('article',{class:'v7-card'},puedeCargar()&&vasija?f:null,...registros.map(r=>fichaRegistro(r,'Plan de movimientos · '+lectura(r).fecha_plan)),ir('finfa','Ir a evaluación fin FA →'));
  }
  function vistaMovs() {
    const fila = m => h('tr', {}, h('td', {}, fechaHora(m.fecha)), h('td', {}, m.tipo), h('td', {}, m.origen), h('td', {}, m.destino), h('td', {}, `${m.cantidad_real ?? m.cantidad ?? ''} ${m.unidad}`), h('td', {}, m.estado === 'ejecutado' ? `Ejecutado ${fechaHora(m.ejecutado_en)} · ${m.ejecutado_por}` : m.estado), h('td', {}, L.ots.find(o => o.id === m.ot_id)?.numero || ''));
    return [P.tecnico ? formOT('movimiento', 'Solicitar movimiento') : h('p', {class: 'muted'}, 'Los movimientos los solicita el técnico; el operario los ejecuta desde la OT.'), h('details', {class: 'v9-complementarios'}, h('summary', {}, 'Plan de remontajes (RCI 08)'), planMovimientos()),
      h('h3', {}, 'Movimientos del lote'), h('a',{class:'ci-btn',href:'/vendimia/trazabilidad'},'Ver movimientos generales'), h('p', {class: 'muted'}, 'La ubicación del lote cambia solo cuando el movimiento se confirma como ejecutado.'),
      h('div', {class: 'v6-tabla-w'}, h('table', {class: 'v6-tabla'}, h('tr', {}, ...['Fecha', 'Tipo', 'Origen', 'Destino', 'Cantidad', 'Estado', 'OT'].map(c => h('th', {}, c))), ...L.movs.map(fila)))];
  }

  // ---------- fin FA ----------
  function vistaFinFA() {
    const v = V(); if (!v) return [h('p', {}, 'Primero cargá el análisis inicial.')];
    const regs = deV(L.registros).filter(x => !x.anulado && (typeof x.datos === 'string' ? JSON.parse(x.datos) : x.datos).az_red !== undefined);
    const confirmado = deV(L.decisiones).some(d => d.tipo === 'fin_fa'), ev = v.fin_fa;
    const sel = h('select', {name: 'registro_id'}, ...regs.reverse().map(x => { const d = typeof x.datos === 'string' ? JSON.parse(x.datos) : x.datos; return h('option', {value: x.id}, `Az. Red. ${d.az_red} · ${fechaHora(x.fecha_muestra)}`); }));
    const carga = h('form', {class: 'v7-form', onsubmit: accion(() => { const x = valores(carga); return enviar('/registros', {op: uuid(), periodo_id: L.ing.periodo_id, vasija, tipo: 'fin_fa', fecha_muestra: x.fecha, datos: {az_red: Number(String(x.az_red).replace(',', '.'))}, responsable: x.responsable}, {encolable: true}); }, 'Análisis guardado.')},
      h('h4', {}, 'Cargar análisis de azúcares reductores'), h('div', {class: 'v7-campos'}, campo('Fecha y hora de muestreo', 'fecha', {type: 'datetime-local', value: ahoraLocal(), required: true}), campo(`Az. Red. (${L.criterio?.fin_fa?.unidad || ''})`, 'az_red', {num: 1, required: true}), campo('Responsable', 'responsable', {value: ciw.nombre || ciw.email || ''})), h('button', {class: 'ci-btn'}, 'Guardar análisis'));
    const tarjeta = h('article', {class: 'v7-card'}, h('h3', {}, 'Evaluación fin de fermentación alcohólica'), h('p', {}, chip(ev.estado, ev.texto)),
      h('p', {class: 'muted'}, `Regla: ${ev.parametro} < ${ev.limite} ${ev.unidad} (estricto: ${ev.limite} no cumple) · ${ev.regla === 'provisoria' ? 'REGLA PROVISORIA: falta confirmar denominación y unidad antes de usarla en producción' : ''} · criterio ${ev.criterio_version || '—'}`),
      confirmado ? h('p', {class: 'v7-ok'}, 'Fin de FA confirmado por el técnico.') : P.tecnico && regs.length ? h('form', {onsubmit: accion(() => api('/tecnico/fin-fa', {op: uuid(), periodo_id: L.ing.periodo_id, vasija, registro_id: sel.value}), 'Fin de FA confirmado.')}, h('label', {class: 'v7-campo'}, 'Análisis a evaluar', sel), h('button', {class: 'ci-btn primario'}, 'Confirmar fin de FA')) : null,
      ev.estado === 'rojo' ? h('p', {class: 'v7-bloq'}, 'No cumple: seguir con el seguimiento de fermentación.') : null);
    return [cabPaso('10','Evaluación fin FA','Check de azúcares reductores y confirmación técnica.'),tarjeta, carga, confirmado?ir('descube','Ir a desvine / descube →'):null].filter(Boolean);
  }
  function vistaDescube(){
    const confirmado=deV(L.decisiones).some(d=>d.tipo==='fin_fa');
    if(!confirmado)return [cabPaso('11','Desvine / descube','Órdenes oficiales según vinificación.'),h('p',{class:'v7-bloq'},'Falta la confirmación técnica de fin FA.'),ir('finfa','Ir a evaluación fin FA')];
    return [cabPaso('11','Desvine / descube','Elegí el documento oficial de la orden.'),...deV(L.ots).filter(o=>['descube','desvinado'].includes(o.tipo)&&!['borrador','programada','cancelada'].includes(o.estado)).map(o=>h('article',{class:'v7-card'},h('h3',{},'Documento oficial · OT '+o.numero),h('p',{class:'muted'},'Elegí el formato correspondiente. No crea ni ejecuta otra orden.'),h('div',{class:'v7-acc'},h('button',{class:'ci-btn',type:'button',onclick:()=>abrirOficial('flujo-desvin-v1',{...L,ot:o},'descube')},'Desvine / descube'),h('button',{class:'ci-btn',type:'button',onclick:()=>abrirOficial('flujo-desvin-roll-v1',{...L,ot:o},'descube')},'Desvine ROLL')))), confirmado && P.tecnico ? formOT('descube', 'OT de descube o desvinado') : null, confirmado ? h('p', {}, 'FML y crianza: seguí el lote en el módulo ', h('a', {href: '/lotes/'}, 'Lotes'), ' (Tablero FML).') : null];
  }

  return {abrir, cerrar() { L = null; raiz.hidden = true; raiz.replaceChildren(); }, abrirOT, pendientes, irA(tab) { pestana = tab; render(); }};
}

/** Vista "Mis órdenes": OT pendientes para operarios (tablet). */
function pintarPendientes(cont, d, abrir) {
  const grupos = [['Para hacer ahora', o => ['emitida', 'en_ejecucion', 'parcial'].includes(o.estado)], ['Programadas', o => o.estado === 'programada'], ['Bloqueadas (falta aprobación)', o => o.estado === 'borrador']];
  const n = contarPendientes(d.ordenes);
  cont.replaceChildren(...[h('h2', {class: 'v6-h2'}, 'Órdenes pendientes' + (n ? ' (' + n + ')' : '')), h('p', {class: 'muted'}, d.permisos.operario ? 'Tocá una orden y confirmá la ejecución: son dos toques.' : 'Podés consultar las órdenes. Para ejecutarlas necesitás permiso de operario.'),
    ...grupos.map(([t, f]) => { const xs = d.ordenes.filter(f); return xs.length ? h('section', {}, h('h3', {}, `${t} (${xs.length})`), h('div', {class: 'v7-grid'}, ...xs.map(o => h('button', {class: 'v3-card v7-ot', type: 'button', 'data-estado': o.estado, onclick: () => abrir(o.id)},
      h('strong', {}, `OT ${o.numero} · ${TIPO_OT[o.tipo]}`), h('small', {}, `Lote ${o.lote} · ${o.variedad} · vasija ${o.vasija}${o.demo ? ' · DEMOSTRACIÓN' : ''}`), h('small', {}, ESTADO_OT[o.estado] + (o.programada_para ? ` · ${fechaHora(o.programada_para)} (${restante(o.programada_para)})` : '')))))) : null; }),
    d.ordenes.length ? null : h('p', {class: 'v6-vacio'}, 'No hay órdenes pendientes.')].filter(Boolean));
}
/** Vista "Órdenes pendientes" del inicio. */
export async function misOrdenes({api, panel, avisar}) {
  pintarPendientes($('mis-ordenes'), await api('/mis-ordenes'), id => panel.abrirOT(id).catch(e => avisar(e.message, true)));
}
/** Cuántas órdenes esperan ejecución (contador de los botones). */
export async function contadorPendientes(api) { return contarPendientes((await api('/mis-ordenes')).ordenes); }

/** Panel de administración: permisos de técnico/operario e impresoras. */
export async function administrar({api, avisar}) {
  const cont = $('admin-vendimia'), [p, imp, cola, cfg] = await Promise.all([api('/permisos'), api('/impresoras'), api('/impresion'),api('/criterios')]);
  const fila = u => h('tr', {}, h('td', {}, u.nombre || u.email), h('td', {}, u.rol || '—'), ...['tecnico', 'operario'].map(k => h('td', {}, h('input', {type: 'checkbox', checked: u[k] === 1 || u.rol === 'admin', disabled: u.rol === 'admin', onchange: async e => { try { await api('/permisos', {email: u.email, tecnico: k === 'tecnico' ? e.target.checked : u.tecnico === 1, operario: k === 'operario' ? e.target.checked : u.operario === 1}); u[k] = e.target.checked ? 1 : 0; avisar('Permiso guardado.'); } catch (err) { avisar(err.message, true); } }}))));
  const f = h('form', {class: 'v7-form', onsubmit: async e => { e.preventDefault(); const x = Object.fromEntries(new FormData(f)); try { await api('/impresoras', {...x, activa: x.activa === 'on', automatico: x.automatico === 'on'}); avisar('Impresora guardada.'); administrar({api, avisar}); } catch (err) { avisar(err.message, true); } }},
    h('h3', {}, 'Agregar impresora de red'), h('div', {class: 'v7-campos'}, ...[['Nombre', 'nombre'], ['IP', 'ip'], ['Puerto', 'puerto'], ['Papel', 'papel'], ['Copias', 'copias']].map(([l, n]) => h('label', {class: 'v7-campo'}, l, h('input', {name: n}))), h('label', {class: 'v7-campo'}, 'Protocolo', h('select', {name: 'protocolo'}, h('option', {value: 'raw9100'}, 'RAW 9100'), h('option', {value: 'ipp'}, 'IPP')))),
    h('label', {class: 'v7-check'}, h('input', {type: 'checkbox', name: 'activa'}), ' Activa'), h('label', {class: 'v7-check'}, h('input', {type: 'checkbox', name: 'automatico'}), ' Impresión automática'), h('button', {class: 'ci-btn primario'}, 'Guardar'));
  const criteriosForm=h('form',{class:'v7-form'},h('h3',{},'Criterios de corrección de pH · Vendimia'),h('p',{class:'muted'},'Rev. 01 · 13/04/2021. Límite máximo y esperado son distintos. Modificá con autorización técnica. Cada cambio conserva la versión anterior.'));
  if(cfg.criterio){const etapas=['mosto','post_descube','crianza'], rows=h('tbody'), tabla=h('table',{class:'v6-tabla'},h('thead',{},h('tr',{},...['Grupo','Variedades (separadas por coma)','Natural','Mosto máx.','Mosto esperado','Post-descube máx.','Post-descube esperado','Crianza máx.','Crianza esperado',''].map(t=>h('th',{},t)))),rows);
    const add=g=>{const tr=h('tr',{},h('td',{},h('input',{value:g.nombre||'',required:true})),h('td',{},h('input',{value:(g.variedades||[]).join(', '),required:true})),h('td',{},h('input',{type:'checkbox',checked:g.natural})),...etapas.flatMap(k=>(g[k]||['','']).map(v=>h('td',{},h('input',{type:'number',step:'0.01',min:2,max:5,required:true,value:v,style:'width:75px'})))),h('td',{},h('button',{type:'button',class:'ci-btn chico',onclick:()=>tr.remove()},'Quitar')));rows.append(tr);};cfg.criterio.grupos.forEach(add);
    const motivo=h('input',{required:true,placeholder:'Motivo de la revisión'});criteriosForm.append(h('p',{},'Versión: '+cfg.criterio.version),h('div',{class:'v6-tabla-w'},tabla),h('button',{type:'button',class:'ci-btn',onclick:()=>add({})},'+ Agregar variedad / grupo'),h('label',{class:'v7-campo'},'Motivo',motivo),h('button',{class:'ci-btn primario'},'Guardar criterios'));
    criteriosForm.addEventListener('submit',async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;try{const grupos=[...rows.children].map(tr=>{const a=[...tr.querySelectorAll('input')];return {nombre:a[0].value,variedades:a[1].value.split(',').map(v=>v.trim()),natural:a[2].checked,mosto:[Number(a[3].value),Number(a[4].value)],post_descube:[Number(a[5].value),Number(a[6].value)],crianza:[Number(a[7].value),Number(a[8].value)]};});await api('/criterios',{version:cfg.criterio.version,grupos,motivo:motivo.value});avisar('Criterios guardados.');await administrar({api,avisar});}catch(err){avisar(err.message,true);}finally{btn.disabled=false;}});
  }else criteriosForm.append(h('p',{class:'v7-bloq'},'No hay criterios cargados. Revisá las migraciones existentes.'));
  cont.replaceChildren(h('h2', {class: 'v6-h2'}, 'Configuración de Vendimia'),criteriosForm,
    h('div', {class: 'v6-tabla-w'}, h('table', {class: 'v6-tabla'}, h('tr', {}, ...['Usuario', 'Rol en Vendimia', 'Técnico', 'Operario'].map(c => h('th', {}, c))), ...p.usuarios.map(fila))),
    h('p', {class: 'muted'}, 'Técnico: aprueba criterios, OT y fin de FA. Operario: ejecuta órdenes. Un operario no puede aprobar. Los editores ejecutan órdenes por defecto.'),
    h('h3', {}, 'Impresoras'), h('p', {class: imp.agente ? 'v7-ok' : 'v7-bloq'}, imp.agente ? 'Agente de impresión habilitado (token configurado).' : 'Falta configurar el agente local de impresión (secreto IMPRESION_TOKEN). Mientras tanto las OT quedan en cola y se imprimen con “Imprimir”.'),
    h('ul', {}, ...imp.impresoras.map(i => h('li', {}, `${i.nombre} · ${i.ip}:${i.puerto} · ${i.protocolo} · ${i.activa ? 'activa' : 'INACTIVA'} · ${i.automatico ? 'automática' : 'manual'}`))), f,
    h('h3', {}, 'Cola de impresión'), h('ul', {class: 'v7-mini'}, ...cola.trabajos.map(t => h('li', {}, `${fechaHora(t.creado)} · OT ${t.numero} v${t.version}${t.reimpresion ? ' (reimpresión)' : ''} · ${ESTADO_IMP[t.estado]}${t.error ? ' · ' + t.error : ''}`))));
}
