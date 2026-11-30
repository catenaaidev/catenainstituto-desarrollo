-- Etiquetas termicas (Datamax O'Neil E-Class Mark, DPL por RAW 9100).
-- Solo CREATE: no toca datos existentes. Cola PROPIA (no reutiliza
-- impresion_trabajos de Vendimia: su CHECK de protocolo y las consultas del
-- agente asumen OT HTML->PDF).

-- Plantillas guardadas. version = contador para compare-and-swap (409).
CREATE TABLE IF NOT EXISTS etiquetas_plantillas (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
  ancho_mm REAL NOT NULL,
  alto_mm REAL NOT NULL,
  json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  autor TEXT NOT NULL,
  creado TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Impresoras de etiquetas (configuradas aparte de las de OT).
CREATE TABLE IF NOT EXISTS etiquetas_impresoras (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
  ip TEXT NOT NULL,
  puerto INTEGER NOT NULL DEFAULT 9100 CHECK (puerto BETWEEN 1 AND 65535),
  dpi INTEGER NOT NULL DEFAULT 203 CHECK (dpi IN (203, 300, 400, 600)),
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0,1)),
  autor TEXT NOT NULL,
  actualizado TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Cola. estado: en_cola | tomado | enviado | confirmado | error | cancelado.
-- 'enviado' = el agente entrego los bytes al socket; NO prueba que salio papel:
-- 'confirmado' lo marca una persona.
CREATE TABLE IF NOT EXISTS etiquetas_trabajos (
  id TEXT PRIMARY KEY,
  plantilla_id TEXT,
  plantilla_nombre TEXT NOT NULL DEFAULT '',
  impresora_id TEXT NOT NULL,
  dpl TEXT NOT NULL,
  copias INTEGER NOT NULL DEFAULT 1,
  datos TEXT NOT NULL DEFAULT '{}',
  estado TEXT NOT NULL DEFAULT 'en_cola' CHECK (estado IN ('en_cola','tomado','enviado','confirmado','error','cancelado')),
  intentos INTEGER NOT NULL DEFAULT 0,
  tomado_hasta TEXT,
  error TEXT NOT NULL DEFAULT '',
  autor TEXT NOT NULL,
  creado TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS etiquetas_cola ON etiquetas_trabajos(estado, creado);
