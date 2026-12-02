-- Orden de molienda: la precarga de Vendimia por número de orden. Una orden
-- tiene varias descargas (camiones); las que van al mismo destino (tacho) son
-- un lote, y cada destino distinto genera un lote nuevo para el seguimiento.
CREATE TABLE IF NOT EXISTS vend_ordenes_molienda (
  id TEXT PRIMARY KEY,
  numero TEXT NOT NULL,
  campania INTEGER NOT NULL,
  datos TEXT NOT NULL DEFAULT '{}',
  lotes TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
  autor TEXT,
  creado TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (campania, numero)
);
