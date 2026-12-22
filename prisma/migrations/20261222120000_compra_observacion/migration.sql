-- SPEC-PROV-009 D19: observación de la compra (factura o NC del proveedor)
ALTER TABLE "Comprobante_Compra" ADD COLUMN "Observacion" VARCHAR(300);
