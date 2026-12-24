-- SPEC-PAGO-001: medios habilitados, crédito o débito y plataformas de pago.
-- Solo agrega: no convierte ni borra datos. Compatible con el código anterior.

-- CreateEnum
CREATE TYPE "TipoTarjeta" AS ENUM ('CREDITO', 'DEBITO');

-- AlterTable
ALTER TABLE "Configuracion" ADD COLUMN     "MediosPagoHabilitados" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[];

-- AlterTable
ALTER TABLE "FormaPago" ADD COLUMN     "PlataformaNombre" VARCHAR(80),
ADD COLUMN     "PlataformaPagoId" BIGINT,
ADD COLUMN     "TipoTarjeta" "TipoTarjeta";

-- AlterTable
ALTER TABLE "FormaPago_Tarjeta" ALTER COLUMN "TarjetaId" DROP NOT NULL,
ALTER COLUMN "NumeroTarjeta" DROP NOT NULL,
ALTER COLUMN "CuponPago" DROP NOT NULL,
ALTER COLUMN "CantidadCuotas" DROP NOT NULL;

-- CreateTable
CREATE TABLE "PlataformaPago" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "Nombre" VARCHAR(80) NOT NULL,
    "Descripcion" VARCHAR(250),
    "EstaEliminado" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PlataformaPago_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "PlataformaPago_TenantId_idx" ON "PlataformaPago"("TenantId");

-- CreateIndex
CREATE INDEX "FormaPago_PlataformaPagoId_idx" ON "FormaPago"("PlataformaPagoId");

-- AddForeignKey
ALTER TABLE "FormaPago" ADD CONSTRAINT "FormaPago_PlataformaPagoId_fkey" FOREIGN KEY ("PlataformaPagoId") REFERENCES "PlataformaPago"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "PlataformaPago" ADD CONSTRAINT "PlataformaPago_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Controles que Prisma no expresa

-- Al menos un medio, y solo TIPO_PAGO 1 a 5
ALTER TABLE "Configuracion" ALTER COLUMN "MediosPagoHabilitados" SET NOT NULL;
ALTER TABLE "Configuracion" ADD CONSTRAINT "Configuracion_MediosPagoHabilitados_check"
  CHECK (cardinality("MediosPagoHabilitados") > 0 AND "MediosPagoHabilitados" <@ ARRAY[1, 2, 3, 4, 5]);

-- Crédito o débito, solo con tarjeta (2)
ALTER TABLE "FormaPago" ADD CONSTRAINT "FormaPago_TipoTarjeta_check"
  CHECK ("TipoTarjeta" IS NULL OR "TipoPago" = 2);

-- Plataforma, solo con tarjeta (2) o transferencia (5), y siempre con su nombre
ALTER TABLE "FormaPago" ADD CONSTRAINT "FormaPago_Plataforma_check"
  CHECK (("PlataformaPagoId" IS NULL AND "PlataformaNombre" IS NULL)
      OR ("PlataformaPagoId" IS NOT NULL AND "PlataformaNombre" IS NOT NULL AND "TipoPago" IN (2, 5)));

-- El nombre no se repite entre las plataformas activas de un comercio
CREATE UNIQUE INDEX "PlataformaPago_TenantId_Nombre_activa_key"
  ON "PlataformaPago" ("TenantId", lower("Nombre")) WHERE NOT "EstaEliminado";
