-- AlterTable
ALTER TABLE "PerfilProveedor" ADD COLUMN     "Autoventa" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CarteraCliente" ADD COLUMN     "AltaDesdeCalleUsuarioId" BIGINT,
ADD COLUMN     "AltaRevisada" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "FechaAltaDesdeCalle" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "CarteraCliente_TenantId_AltaRevisada_idx" ON "CarteraCliente"("TenantId", "AltaRevisada");
