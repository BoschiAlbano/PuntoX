-- AlterEnum
ALTER TYPE "EstadoPedidoB2B" ADD VALUE 'FACTURADO';

-- AlterTable
ALTER TABLE "PerfilProveedor" ADD COLUMN     "DiasVigenciaReserva" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "PedidoB2B" ADD COLUMN     "AvisoFacturaPendiente" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ComprobanteVentaId" BIGINT,
ADD COLUMN     "FechaFacturacion" TIMESTAMP(3),
ADD COLUMN     "ReservaVenceEn" TIMESTAMP(3),
ADD COLUMN     "ReservaVencida" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "UsuarioFacturacionId" BIGINT;

-- AlterTable
ALTER TABLE "DetallePedidoB2B" ADD COLUMN     "AgregadoAlFacturar" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "CantidadFacturada" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "PedidoB2B_ComprobanteVentaId_key" ON "PedidoB2B"("ComprobanteVentaId");

-- CreateIndex
CREATE INDEX "PedidoB2B_Estado_ReservaVencida_ReservaVenceEn_idx" ON "PedidoB2B"("Estado", "ReservaVencida", "ReservaVenceEn");

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_ComprobanteVentaId_fkey" FOREIGN KEY ("ComprobanteVentaId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

