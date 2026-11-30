-- Notas de Débito A/B/C: tabla que une la nota con la factura que corrige,
-- y renglones de comprobante sin artículo (el concepto de la nota).

-- AlterTable
ALTER TABLE "DetalleComprobante" ALTER COLUMN "ArticuloId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "Comprobante_NotaDebito" (
    "Id" BIGINT NOT NULL,
    "ComprobanteId" BIGINT NOT NULL,

    CONSTRAINT "Comprobante_NotaDebito_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "Comprobante_NotaDebito_ComprobanteId_idx" ON "Comprobante_NotaDebito"("ComprobanteId");

-- AddForeignKey
ALTER TABLE "Comprobante_NotaDebito" ADD CONSTRAINT "Comprobante_NotaDebito_Id_fkey" FOREIGN KEY ("Id") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Comprobante_NotaDebito" ADD CONSTRAINT "Comprobante_NotaDebito_ComprobanteId_fkey" FOREIGN KEY ("ComprobanteId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

