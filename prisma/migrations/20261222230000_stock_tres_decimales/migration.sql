-- SPEC-STOCK-002: las cantidades de stock pasan de 2 a 3 decimales (gramos).
-- No se pierden datos: 9.65 pasa a 9.650. Una sentencia por tabla, para reescribirla una sola vez.
ALTER TABLE "ArticuloStock"
  ALTER COLUMN "Stock" SET DATA TYPE DECIMAL(18,3),
  ALTER COLUMN "CantidadReservada" SET DATA TYPE DECIMAL(18,3),
  ALTER COLUMN "StockMinimo" SET DATA TYPE DECIMAL(18,3);

ALTER TABLE "Articulo"
  ALTER COLUMN "Stock" SET DATA TYPE DECIMAL(18,3),
  ALTER COLUMN "StockMinimo" SET DATA TYPE DECIMAL(18,3),
  ALTER COLUMN "LimiteVenta" SET DATA TYPE DECIMAL(18,3);

ALTER TABLE "BajaArticulo"
  ALTER COLUMN "Cantidad" SET DATA TYPE DECIMAL(18,3);

ALTER TABLE "DetallePedidoB2B"
  ALTER COLUMN "CantidadPedida" SET DATA TYPE DECIMAL(18,3),
  ALTER COLUMN "CantidadReservada" SET DATA TYPE DECIMAL(18,3),
  ALTER COLUMN "CantidadFacturada" SET DATA TYPE DECIMAL(18,3),
  ALTER COLUMN "CantidadEntregada" SET DATA TYPE DECIMAL(18,3),
  ALTER COLUMN "CantidadRecibida" SET DATA TYPE DECIMAL(18,3);

ALTER TABLE "AsociacionArticuloProveedor"
  ALTER COLUMN "Factor" SET DATA TYPE DECIMAL(18,3);
