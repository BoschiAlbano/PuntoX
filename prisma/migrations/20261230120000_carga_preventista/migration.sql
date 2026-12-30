-- CreateEnum
CREATE TYPE "EstadoCargaPreventista" AS ENUM ('ABIERTA', 'CERRADA');

-- AlterTable
ALTER TABLE "PerfilProveedor" ADD COLUMN     "EntregaEnCalle" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "UltimoNumeroCargaPreventista" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ArticuloStock" ADD COLUMN     "CantidadEnCalle" DECIMAL(18,3) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PedidoB2B" ADD COLUMN     "CargaPreventistaId" BIGINT,
ADD COLUMN     "EntregadoEnCalle" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "EntregadoPorUsuarioId" BIGINT,
ADD COLUMN     "FechaEntregaCalle" TIMESTAMP(3),
ADD COLUMN     "FechaPapelesEntregados" TIMESTAMP(3),
ADD COLUMN     "PapelesPendientes" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "RemitoComprobanteId" BIGINT;

-- CreateTable
CREATE TABLE "CargaPreventista" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "Numero" INTEGER NOT NULL,
    "PreventistaUsuarioId" BIGINT NOT NULL,
    "SucursalId" BIGINT NOT NULL,
    "Estado" "EstadoCargaPreventista" NOT NULL DEFAULT 'ABIERTA',
    "UsuarioSalidaId" BIGINT NOT NULL,
    "FechaSalida" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "UsuarioVueltaId" BIGINT,
    "FechaVuelta" TIMESTAMP(3),
    "Observacion" VARCHAR(500),

    CONSTRAINT "CargaPreventista_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "CargaPreventistaRenglon" (
    "Id" BIGSERIAL NOT NULL,
    "CargaId" BIGINT NOT NULL,
    "ArticuloId" BIGINT NOT NULL,
    "CantidadSalida" DECIMAL(18,3) NOT NULL,
    "CantidadEntregada" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "CantidadVuelta" DECIMAL(18,3),
    "CantidadFaltante" DECIMAL(18,3),
    "CostoUnitario" DECIMAL(18,2),
    "BajaArticuloId" BIGINT,

    CONSTRAINT "CargaPreventistaRenglon_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "CargaPreventista_TenantId_PreventistaUsuarioId_Estado_idx" ON "CargaPreventista"("TenantId", "PreventistaUsuarioId", "Estado");

-- CreateIndex
CREATE INDEX "CargaPreventista_TenantId_SucursalId_Estado_idx" ON "CargaPreventista"("TenantId", "SucursalId", "Estado");

-- CreateIndex
CREATE INDEX "CargaPreventista_PreventistaUsuarioId_idx" ON "CargaPreventista"("PreventistaUsuarioId");

-- CreateIndex
CREATE UNIQUE INDEX "CargaPreventista_TenantId_Numero_key" ON "CargaPreventista"("TenantId", "Numero");

-- CreateIndex
CREATE INDEX "CargaPreventistaRenglon_ArticuloId_idx" ON "CargaPreventistaRenglon"("ArticuloId");

-- CreateIndex
CREATE UNIQUE INDEX "CargaPreventistaRenglon_CargaId_ArticuloId_key" ON "CargaPreventistaRenglon"("CargaId", "ArticuloId");

-- CreateIndex
CREATE INDEX "PedidoB2B_CargaPreventistaId_idx" ON "PedidoB2B"("CargaPreventistaId");

-- CreateIndex
CREATE INDEX "PedidoB2B_RemitoComprobanteId_idx" ON "PedidoB2B"("RemitoComprobanteId");

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_CargaPreventistaId_fkey" FOREIGN KEY ("CargaPreventistaId") REFERENCES "CargaPreventista"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_RemitoComprobanteId_fkey" FOREIGN KEY ("RemitoComprobanteId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "CargaPreventista" ADD CONSTRAINT "CargaPreventista_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CargaPreventista" ADD CONSTRAINT "CargaPreventista_SucursalId_fkey" FOREIGN KEY ("SucursalId") REFERENCES "Sucursal"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CargaPreventista" ADD CONSTRAINT "CargaPreventista_PreventistaUsuarioId_fkey" FOREIGN KEY ("PreventistaUsuarioId") REFERENCES "Usuario"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CargaPreventistaRenglon" ADD CONSTRAINT "CargaPreventistaRenglon_CargaId_fkey" FOREIGN KEY ("CargaId") REFERENCES "CargaPreventista"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CargaPreventistaRenglon" ADD CONSTRAINT "CargaPreventistaRenglon_ArticuloId_fkey" FOREIGN KEY ("ArticuloId") REFERENCES "Articulo"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Una sola carga abierta por preventista (SPEC-CALLE-002 R12). Prisma no modela índices parciales.
CREATE UNIQUE INDEX "CargaPreventista_abierta_key" ON "CargaPreventista"("TenantId", "PreventistaUsuarioId") WHERE "Estado" = 'ABIERTA';
