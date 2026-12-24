-- SPEC-FISC-005: políticas de autorización fiscal.
-- Solo agrega: no modifica ni borra filas. Todos los comercios quedan en AUTOMATICA.

-- CreateEnum
CREATE TYPE "PoliticaAutorizacionFiscal" AS ENUM ('AUTOMATICA', 'DELEGADA_CONTROLADA');

-- CreateEnum
CREATE TYPE "DecisionFiscal" AS ENUM ('SOLICITAR', 'DELEGAR');

-- AlterTable
ALTER TABLE "Configuracion" ADD COLUMN     "PoliticaAutorizacion" "PoliticaAutorizacionFiscal" NOT NULL DEFAULT 'AUTOMATICA',
ADD COLUMN     "SolicitarArcaAlConfirmar" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Sucursal" ADD COLUMN     "PoliticaAutorizacion" "PoliticaAutorizacionFiscal",
ADD COLUMN     "SolicitarArcaAlConfirmar" BOOLEAN;

-- CreateTable
CREATE TABLE "DecisionAutorizacionFiscal" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "SucursalId" BIGINT NOT NULL,
    "ComprobanteId" BIGINT NOT NULL,
    "UsuarioId" BIGINT,
    "Politica" "PoliticaAutorizacionFiscal" NOT NULL,
    "PoliticaHeredada" BOOLEAN NOT NULL,
    "Regla" VARCHAR(60) NOT NULL,
    "Decision" "DecisionFiscal" NOT NULL,
    "FechaComprobante" DATE NOT NULL,
    "PlazoReferencia" DATE NOT NULL,
    "CreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DecisionAutorizacionFiscal_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DecisionAutorizacionFiscal_ComprobanteId_key" ON "DecisionAutorizacionFiscal"("ComprobanteId");

-- CreateIndex
CREATE INDEX "DecisionAutorizacionFiscal_TenantId_CreatedAt_idx" ON "DecisionAutorizacionFiscal"("TenantId", "CreatedAt");

-- AddForeignKey
ALTER TABLE "DecisionAutorizacionFiscal" ADD CONSTRAINT "DecisionAutorizacionFiscal_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DecisionAutorizacionFiscal" ADD CONSTRAINT "DecisionAutorizacionFiscal_SucursalId_fkey" FOREIGN KEY ("SucursalId") REFERENCES "Sucursal"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DecisionAutorizacionFiscal" ADD CONSTRAINT "DecisionAutorizacionFiscal_ComprobanteId_fkey" FOREIGN KEY ("ComprobanteId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DecisionAutorizacionFiscal" ADD CONSTRAINT "DecisionAutorizacionFiscal_UsuarioId_fkey" FOREIGN KEY ("UsuarioId") REFERENCES "Usuario"("Id") ON DELETE SET NULL ON UPDATE CASCADE;
