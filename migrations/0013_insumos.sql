-- Control de stock de insumos secos (corchos, cápsulas, etiquetas, cajas,
-- productos enológicos secos). Solo CREATE: no toca datos existentes.
--
-- El stock NO se guarda: es la suma de insumos_movimientos.delta. Una
-- corrección es un movimiento de ajuste con motivo, nunca una edición del stock.

CREATE TABLE IF NOT EXISTS insumos (
  id           TEXT PRIMARY KEY,
  nombre       TEXT NOT NULL,
  categoria    TEXT NOT NULL DEFAULT '',
  unidad       TEXT NOT NULL DEFAULT 'u',
  stock_minimo REAL NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
  proveedor    TEXT NOT NULL DEFAULT '',
  activo       INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0,1)),
  autor        TEXT NOT NULL DEFAULT '',
  creado       TEXT NOT NULL,
  actualizado  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS insumos_categoria ON insumos(categoria, nombre);

-- Uno o más códigos de barras (EAN u otros) por insumo. UNIQUE: un código no
-- puede apuntar a dos insumos.
CREATE TABLE IF NOT EXISTS insumos_codigos (
  codigo     TEXT PRIMARY KEY,
  insumo_id  TEXT NOT NULL REFERENCES insumos(id),
  autor      TEXT NOT NULL DEFAULT '',
  creado     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS insumos_codigos_insumo ON insumos_codigos(insumo_id);

-- tipo: ingreso (delta > 0) | egreso (delta < 0) | ajuste (delta != 0, con motivo).
-- op: uuid que genera la pantalla; UNIQUE para que un doble clic o un reintento
-- no duplique el movimiento.
CREATE TABLE IF NOT EXISTS insumos_movimientos (
  id              TEXT PRIMARY KEY,
  op              TEXT NOT NULL UNIQUE,
  insumo_id       TEXT NOT NULL REFERENCES insumos(id),
  tipo            TEXT NOT NULL CHECK (tipo IN ('ingreso','egreso','ajuste')),
  cantidad        REAL NOT NULL,
  delta           REAL NOT NULL CHECK (delta <> 0),
  lote_proveedor  TEXT NOT NULL DEFAULT '',
  fecha           TEXT NOT NULL,
  motivo          TEXT NOT NULL DEFAULT '',
  ot              TEXT NOT NULL DEFAULT '',
  autor           TEXT NOT NULL,
  creado          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS insumos_mov_insumo ON insumos_movimientos(insumo_id, fecha);
