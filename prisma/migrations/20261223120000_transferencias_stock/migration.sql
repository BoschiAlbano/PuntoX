-- CreateEnum
CREATE TYPE "EstadoTransferencia" AS ENUM ('BORRADOR', 'ENVIADA', 'RECIBIDA', 'ANULADA');

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "UltimoNumeroTransferencia" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "TransferenciaStock" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "Numero" INTEGER NOT NULL,
    "SucursalOrigenId" BIGINT NOT NULL,
    "SucursalDestinoId" BIGINT NOT NULL,
    "Estado" "EstadoTransferencia" NOT NULL DEFAULT 'BORRADOR',
    "ConDiferencias" BOOLEAN NOT NULL DEFAULT false,
    "Observacion" VARCHAR(500),
    "ObservacionRecepcion" VARCHAR(500),
    "UsuarioCreacionId" BIGINT NOT NULL,
    "FechaCreacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "UsuarioEnvioId" BIGINT,
    "FechaEnvio" TIMESTAMP(3),
    "UsuarioRecepcionId" BIGINT,
    "FechaRecepcion" TIMESTAMP(3),
    "UsuarioAnulacionId" BIGINT,
    "FechaAnulacion" TIMESTAMP(3),

    CONSTRAINT "TransferenciaStock_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "DetalleTransferenciaStock" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "TransferenciaId" BIGINT NOT NULL,
    "ArticuloId" BIGINT NOT NULL,
    "CantidadEnviada" DECIMAL(18,3) NOT NULL,
    "CantidadRecibida" DECIMAL(18,3),

    CONSTRAINT "DetalleTransferenciaStock_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "TransferenciaStock_TenantId_Estado_idx" ON "TransferenciaStock"("TenantId", "Estado");

-- CreateIndex
CREATE INDEX "TransferenciaStock_TenantId_SucursalOrigenId_Estado_idx" ON "TransferenciaStock"("TenantId", "SucursalOrigenId", "Estado");

-- CreateIndex
CREATE INDEX "TransferenciaStock_TenantId_SucursalDestinoId_Estado_idx" ON "TransferenciaStock"("TenantId", "SucursalDestinoId", "Estado");

-- CreateIndex
CREATE UNIQUE INDEX "TransferenciaStock_TenantId_Numero_key" ON "TransferenciaStock"("TenantId", "Numero");

-- CreateIndex
CREATE INDEX "DetalleTransferenciaStock_TenantId_ArticuloId_idx" ON "DetalleTransferenciaStock"("TenantId", "ArticuloId");

-- CreateIndex
CREATE INDEX "DetalleTransferenciaStock_ArticuloId_idx" ON "DetalleTransferenciaStock"("ArticuloId");

-- CreateIndex
CREATE UNIQUE INDEX "DetalleTransferenciaStock_TransferenciaId_ArticuloId_key" ON "DetalleTransferenciaStock"("TransferenciaId", "ArticuloId");

-- AddForeignKey
ALTER TABLE "TransferenciaStock" ADD CONSTRAINT "TransferenciaStock_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TransferenciaStock" ADD CONSTRAINT "TransferenciaStock_SucursalOrigenId_fkey" FOREIGN KEY ("SucursalOrigenId") REFERENCES "Sucursal"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TransferenciaStock" ADD CONSTRAINT "TransferenciaStock_SucursalDestinoId_fkey" FOREIGN KEY ("SucursalDestinoId") REFERENCES "Sucursal"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TransferenciaStock" ADD CONSTRAINT "TransferenciaStock_UsuarioCreacionId_fkey" FOREIGN KEY ("UsuarioCreacionId") REFERENCES "Usuario"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TransferenciaStock" ADD CONSTRAINT "TransferenciaStock_UsuarioEnvioId_fkey" FOREIGN KEY ("UsuarioEnvioId") REFERENCES "Usuario"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TransferenciaStock" ADD CONSTRAINT "TransferenciaStock_UsuarioRecepcionId_fkey" FOREIGN KEY ("UsuarioRecepcionId") REFERENCES "Usuario"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TransferenciaStock" ADD CONSTRAINT "TransferenciaStock_UsuarioAnulacionId_fkey" FOREIGN KEY ("UsuarioAnulacionId") REFERENCES "Usuario"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DetalleTransferenciaStock" ADD CONSTRAINT "DetalleTransferenciaStock_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DetalleTransferenciaStock" ADD CONSTRAINT "DetalleTransferenciaStock_TransferenciaId_fkey" FOREIGN KEY ("TransferenciaId") REFERENCES "TransferenciaStock"("Id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "DetalleTransferenciaStock" ADD CONSTRAINT "DetalleTransferenciaStock_ArticuloId_fkey" FOREIGN KEY ("ArticuloId") REFERENCES "Articulo"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

