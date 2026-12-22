-- CreateEnum
CREATE TYPE "MotivoDiferenciaRecepcion" AS ENUM ('FALTANTE', 'ROTURA', 'VENCIDO', 'ERROR_PEDIDO', 'OTRO');

-- CreateEnum
CREATE TYPE "EstadoDiferenciaRecepcion" AS ENUM ('INFORMADA', 'ACEPTADA', 'RECHAZADA');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AccionPedidoB2B" ADD VALUE 'DIFERENCIA_INFORMADA';
ALTER TYPE "AccionPedidoB2B" ADD VALUE 'ACEPTAR_DIFERENCIA';
ALTER TYPE "AccionPedidoB2B" ADD VALUE 'RECHAZAR_DIFERENCIA';

-- AlterTable
ALTER TABLE "Comprobante_Compra" ADD COLUMN     "CompraOrigenId" BIGINT,
ADD COLUMN     "MueveStock" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "PedidoB2BId" BIGINT,
ADD COLUMN     "SolicitudDevolucionId" BIGINT;

-- AlterTable
ALTER TABLE "Comprobante_CtaCteProveedor" ADD COLUMN     "CobroProveedorId" BIGINT,
ADD COLUMN     "PedidoB2BId" BIGINT;

-- AlterTable
ALTER TABLE "PedidoB2B" ADD COLUMN     "ComentarioRechazo" VARCHAR(500),
ADD COLUMN     "ComprobanteCompraId" BIGINT,
ADD COLUMN     "EstadoDiferencia" "EstadoDiferenciaRecepcion",
ADD COLUMN     "FechaConteo" TIMESTAMP(3),
ADD COLUMN     "FechaRecepcion" TIMESTAMP(3),
ADD COLUMN     "NotaCreditoDiferenciaId" BIGINT,
ADD COLUMN     "RecepcionConfirmada" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "RecepcionContada" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "RecordatorioEnviado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "UsuarioConteoId" BIGINT,
ADD COLUMN     "UsuarioRecepcionId" BIGINT;

-- AlterTable
ALTER TABLE "DetallePedidoB2B" ADD COLUMN     "CantidadRecibida" DECIMAL(18,2),
ADD COLUMN     "CodigoBarraGeneradoSnapshot" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ComentarioRecepcion" VARCHAR(300),
ADD COLUMN     "MotivoDiferenciaRecepcion" "MotivoDiferenciaRecepcion";

-- CreateTable
CREATE TABLE "AsociacionArticuloProveedor" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "ProveedorTenantId" BIGINT NOT NULL,
    "ArticuloProveedorId" BIGINT NOT NULL,
    "ArticuloId" BIGINT NOT NULL,
    "Factor" DECIMAL(18,2) NOT NULL,
    "FechaActualizacion" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AsociacionArticuloProveedor_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "AsociacionArticuloProveedor_TenantId_ArticuloId_idx" ON "AsociacionArticuloProveedor"("TenantId", "ArticuloId");

-- CreateIndex
CREATE UNIQUE INDEX "AsociacionArticuloProveedor_TenantId_ProveedorTenantId_Arti_key" ON "AsociacionArticuloProveedor"("TenantId", "ProveedorTenantId", "ArticuloProveedorId");

-- CreateIndex
CREATE INDEX "Comprobante_Compra_PedidoB2BId_idx" ON "Comprobante_Compra"("PedidoB2BId");

-- CreateIndex
CREATE INDEX "Comprobante_CtaCteProveedor_PedidoB2BId_idx" ON "Comprobante_CtaCteProveedor"("PedidoB2BId");

-- CreateIndex
CREATE INDEX "PedidoB2B_TiendaTenantId_RecepcionConfirmada_idx" ON "PedidoB2B"("TiendaTenantId", "RecepcionConfirmada");

-- CreateIndex
CREATE INDEX "PedidoB2B_ComprobanteCompraId_idx" ON "PedidoB2B"("ComprobanteCompraId");

-- CreateIndex
CREATE INDEX "PedidoB2B_NotaCreditoDiferenciaId_idx" ON "PedidoB2B"("NotaCreditoDiferenciaId");

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_ComprobanteCompraId_fkey" FOREIGN KEY ("ComprobanteCompraId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_NotaCreditoDiferenciaId_fkey" FOREIGN KEY ("NotaCreditoDiferenciaId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AsociacionArticuloProveedor" ADD CONSTRAINT "AsociacionArticuloProveedor_ArticuloId_fkey" FOREIGN KEY ("ArticuloId") REFERENCES "Articulo"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

