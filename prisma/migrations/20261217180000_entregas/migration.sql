-- CreateEnum
CREATE TYPE "EstadoReparto" AS ENUM ('ARMADO', 'EN_CURSO', 'CERRADO');

-- CreateEnum
CREATE TYPE "ResultadoParada" AS ENUM ('PENDIENTE', 'ENTREGADO', 'ENTREGADO_PARCIAL', 'NO_ENTREGADO');

-- CreateEnum
CREATE TYPE "MotivoDiferencia" AS ENUM ('FALTANTE', 'ROTURA', 'VENCIDO', 'RECHAZO', 'ERROR_PEDIDO', 'OTRO');

-- CreateEnum
CREATE TYPE "MotivoNoEntrega" AS ENUM ('CERRADO', 'NO_ATENDIO', 'RECHAZO_TOTAL', 'SIN_TIEMPO', 'OTRO');

-- CreateEnum
CREATE TYPE "TipoPendienteCaja" AS ENUM ('NC_POR_EMITIR', 'COBRO_POR_REGISTRAR');

-- CreateEnum
CREATE TYPE "EstadoPendienteCaja" AS ENUM ('PENDIENTE', 'RESUELTO', 'DESCARTADO');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "EstadoPedidoB2B" ADD VALUE 'EN_REPARTO';
ALTER TYPE "EstadoPedidoB2B" ADD VALUE 'ENTREGADO';
ALTER TYPE "EstadoPedidoB2B" ADD VALUE 'ENTREGADO_PARCIAL';
ALTER TYPE "EstadoPedidoB2B" ADD VALUE 'NO_ENTREGADO';
ALTER TYPE "EstadoPedidoB2B" ADD VALUE 'ANULADO';

-- AlterTable
ALTER TABLE "PerfilProveedor" ADD COLUMN     "UltimoNumeroCarga" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "BajaArticulo" ADD COLUMN     "ResponsableUsuarioId" BIGINT,
ADD COLUMN     "UsuarioId" BIGINT;

-- AlterTable
ALTER TABLE "PedidoB2B" ADD COLUMN     "EntregaEnLocal" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "FechaEntrega" TIMESTAMP(3),
ADD COLUMN     "NotaCreditoId" BIGINT,
ADD COLUMN     "RepartoId" BIGINT,
ADD COLUMN     "RetiroNombre" VARCHAR(100),
ADD COLUMN     "UsuarioEntregaId" BIGINT;

-- AlterTable
ALTER TABLE "DetallePedidoB2B" ADD COLUMN     "CantidadEntregada" DECIMAL(18,2),
ADD COLUMN     "MotivoDiferencia" "MotivoDiferencia";

-- CreateTable
CREATE TABLE "Reparto" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "Numero" INTEGER NOT NULL,
    "Fecha" DATE NOT NULL,
    "DepositoId" BIGINT NOT NULL,
    "ZonaRepartoId" BIGINT,
    "Vehiculo" VARCHAR(100),
    "ChoferEmpleadoId" BIGINT,
    "ChoferNombre" VARCHAR(150),
    "Observaciones" VARCHAR(500),
    "Estado" "EstadoReparto" NOT NULL DEFAULT 'ARMADO',
    "FechaSalida" TIMESTAMP(3),
    "FechaCierre" TIMESTAMP(3),
    "UsuarioCreadorId" BIGINT NOT NULL,
    "FechaCreacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reparto_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "ParadaReparto" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "RepartoId" BIGINT NOT NULL,
    "PedidoId" BIGINT NOT NULL,
    "Orden" INTEGER NOT NULL,
    "Resultado" "ResultadoParada" NOT NULL DEFAULT 'PENDIENTE',
    "MotivoNoEntrega" "MotivoNoEntrega",
    "Detalle" VARCHAR(500),
    "NotaCreditoId" BIGINT,
    "CobroId" BIGINT,
    "FechaResultado" TIMESTAMP(3),
    "UsuarioResultadoId" BIGINT,

    CONSTRAINT "ParadaReparto_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "PendienteCaja" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "SucursalId" BIGINT NOT NULL,
    "Tipo" "TipoPendienteCaja" NOT NULL,
    "PedidoId" BIGINT NOT NULL,
    "ParadaId" BIGINT,
    "Datos" JSONB NOT NULL,
    "EsperaArca" BOOLEAN NOT NULL DEFAULT false,
    "Estado" "EstadoPendienteCaja" NOT NULL DEFAULT 'PENDIENTE',
    "UsuarioCreadorId" BIGINT NOT NULL,
    "FechaCreacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "UsuarioResolvioId" BIGINT,
    "FechaResuelto" TIMESTAMP(3),
    "ComprobanteId" BIGINT,

    CONSTRAINT "PendienteCaja_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "Reparto_TenantId_Estado_Fecha_idx" ON "Reparto"("TenantId", "Estado", "Fecha");

-- CreateIndex
CREATE UNIQUE INDEX "Reparto_TenantId_Numero_key" ON "Reparto"("TenantId", "Numero");

-- CreateIndex
CREATE INDEX "ParadaReparto_PedidoId_idx" ON "ParadaReparto"("PedidoId");

-- CreateIndex
CREATE UNIQUE INDEX "ParadaReparto_RepartoId_PedidoId_key" ON "ParadaReparto"("RepartoId", "PedidoId");

-- CreateIndex
CREATE INDEX "PendienteCaja_TenantId_SucursalId_Estado_idx" ON "PendienteCaja"("TenantId", "SucursalId", "Estado");

-- CreateIndex
CREATE INDEX "PendienteCaja_PedidoId_idx" ON "PendienteCaja"("PedidoId");

-- CreateIndex
CREATE INDEX "PedidoB2B_RepartoId_idx" ON "PedidoB2B"("RepartoId");

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_RepartoId_fkey" FOREIGN KEY ("RepartoId") REFERENCES "Reparto"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_NotaCreditoId_fkey" FOREIGN KEY ("NotaCreditoId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Reparto" ADD CONSTRAINT "Reparto_DepositoId_fkey" FOREIGN KEY ("DepositoId") REFERENCES "Sucursal"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Reparto" ADD CONSTRAINT "Reparto_ZonaRepartoId_fkey" FOREIGN KEY ("ZonaRepartoId") REFERENCES "ZonaReparto"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ParadaReparto" ADD CONSTRAINT "ParadaReparto_RepartoId_fkey" FOREIGN KEY ("RepartoId") REFERENCES "Reparto"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ParadaReparto" ADD CONSTRAINT "ParadaReparto_PedidoId_fkey" FOREIGN KEY ("PedidoId") REFERENCES "PedidoB2B"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ParadaReparto" ADD CONSTRAINT "ParadaReparto_NotaCreditoId_fkey" FOREIGN KEY ("NotaCreditoId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ParadaReparto" ADD CONSTRAINT "ParadaReparto_CobroId_fkey" FOREIGN KEY ("CobroId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "PendienteCaja" ADD CONSTRAINT "PendienteCaja_SucursalId_fkey" FOREIGN KEY ("SucursalId") REFERENCES "Sucursal"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "PendienteCaja" ADD CONSTRAINT "PendienteCaja_PedidoId_fkey" FOREIGN KEY ("PedidoId") REFERENCES "PedidoB2B"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "PendienteCaja" ADD CONSTRAINT "PendienteCaja_ParadaId_fkey" FOREIGN KEY ("ParadaId") REFERENCES "ParadaReparto"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "PendienteCaja" ADD CONSTRAINT "PendienteCaja_ComprobanteId_fkey" FOREIGN KEY ("ComprobanteId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

