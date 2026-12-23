-- SPEC-CTA-001 / T01: plazo de pago, vencimiento e imputación de cobros en cuenta corriente.
-- Migración aditiva y sin datos: los clientes quedan sin plazo, los comprobantes sin
-- vencimiento y los cobros sin factura y sin espera.

-- AlterTable
ALTER TABLE "Comprobante" ADD COLUMN     "FechaVencimientoPago" DATE;

-- AlterTable
ALTER TABLE "Comprobante_CuentaCorriente" ADD COLUMN     "EsperaFactura" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "FacturaImputadaId" BIGINT;

-- AlterTable
ALTER TABLE "Persona_Cliente" ADD COLUMN     "DiasPlazoPago" INTEGER;

-- CreateIndex
CREATE INDEX "Comprobante_CuentaCorriente_FacturaImputadaId_idx" ON "Comprobante_CuentaCorriente"("FacturaImputadaId");

-- AddForeignKey
ALTER TABLE "Comprobante_CuentaCorriente" ADD CONSTRAINT "Comprobante_CuentaCorriente_FacturaImputadaId_fkey" FOREIGN KEY ("FacturaImputadaId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

