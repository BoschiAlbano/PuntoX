-- SPEC-FISC-004: gestión general de comprobantes.
-- Solo agrega: no modifica ni borra filas. Compatible con el código anterior.

-- AlterEnum
ALTER TYPE "EstadoItemLoteFiscal" ADD VALUE 'VERIFICADO';

-- AlterTable
ALTER TABLE "EventoIntentoFiscal" ADD COLUMN     "LoteId" BIGINT;

-- AlterTable
ALTER TABLE "LoteAutorizacionFiscalItem" ADD COLUMN     "ResultadoVerificacion" VARCHAR(40);

-- CreateIndex
CREATE INDEX "Comprobante_TenantId_SucursalId_Fecha_Id_idx" ON "Comprobante"("TenantId", "SucursalId", "Fecha", "Id");

-- CreateIndex
CREATE INDEX "EventoIntentoFiscal_LoteId_idx" ON "EventoIntentoFiscal"("LoteId");

-- AddForeignKey
ALTER TABLE "EventoIntentoFiscal" ADD CONSTRAINT "EventoIntentoFiscal_LoteId_fkey" FOREIGN KEY ("LoteId") REFERENCES "LoteAutorizacionFiscal"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

