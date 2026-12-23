-- AlterTable
ALTER TABLE "Comprobante" ADD COLUMN     "DescontoStock" BOOLEAN;

-- CreateTable
CREATE TABLE "Comprobante_Devolucion" (
    "Id" BIGINT NOT NULL,
    "ComprobanteId" BIGINT NOT NULL,

    CONSTRAINT "Comprobante_Devolucion_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "Comprobante_Devolucion_ComprobanteId_idx" ON "Comprobante_Devolucion"("ComprobanteId");

-- AddForeignKey
ALTER TABLE "Comprobante_Devolucion" ADD CONSTRAINT "Comprobante_Devolucion_ComprobanteId_fkey" FOREIGN KEY ("ComprobanteId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Comprobante_Devolucion" ADD CONSTRAINT "Comprobante_Devolucion_Id_fkey" FOREIGN KEY ("Id") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

