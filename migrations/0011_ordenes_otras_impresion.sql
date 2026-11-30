-- Órdenes "otras" (fraccionamientos y filtrado) y programación de impresión.
-- Solo agrega tablas: no toca datos existentes.

-- OT del sistema que no viven en el documento de Lotes ni de Prensas.
-- Comparten la serie principal de números (GET /ordenes/api/numeros).
-- tipo: fraccionamiento | fraccionamiento-ensayos | fraccionamiento-muestras | filtrado
-- datos: { campos: {clave: texto}, tablas: {clave: [ {col: texto} ]} } (la forma
-- de cada tipo está en public/ordenes/js/otras-def.js y src/ordenes/otras.ts).
CREATE TABLE IF NOT EXISTS ordenes_otras (
  id          TEXT PRIMARY KEY,
  tipo        TEXT NOT NULL,
  numero      TEXT NOT NULL,
  fecha       TEXT NOT NULL,
  estado      TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','ejecutada','anulada')),
  datos       TEXT NOT NULL DEFAULT '{}',
  version     INTEGER NOT NULL DEFAULT 1,
  emitio      TEXT NOT NULL DEFAULT '',
  autor       TEXT NOT NULL DEFAULT '',
  creado      TEXT NOT NULL,
  actualizado TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ordenes_otras_numero ON ordenes_otras(numero);
CREATE INDEX IF NOT EXISTS ordenes_otras_estado ON ordenes_otras(estado, fecha);

-- Impresión programada (única o semanal) de cualquier OT. El cron de cada 5
-- minutos copia a impresion_trabajos (cola que ya consume el agente de la
-- bodega) las que vencen, así el agente solo ve trabajos vencidos.
-- tipo: unica | semanal. proxima: ISO UTC de la próxima emisión.
-- dias: JSON con los días ISO (1 = lunes ... 7 = domingo); hora HH:MM en hora de Argentina.
CREATE TABLE IF NOT EXISTS impresion_programas (
  id         TEXT PRIMARY KEY,
  origen     TEXT NOT NULL,
  ref_id     TEXT NOT NULL,
  numero     TEXT NOT NULL DEFAULT '',
  documento  TEXT NOT NULL,
  tipo       TEXT NOT NULL CHECK (tipo IN ('unica','semanal')),
  proxima    TEXT NOT NULL,
  dias       TEXT NOT NULL DEFAULT '[]',
  hora       TEXT NOT NULL DEFAULT '',
  activo     INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0,1)),
  emisiones  INTEGER NOT NULL DEFAULT 0,
  ultima     TEXT,
  autor      TEXT NOT NULL,
  creado     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS impresion_programas_vence ON impresion_programas(activo, proxima);
