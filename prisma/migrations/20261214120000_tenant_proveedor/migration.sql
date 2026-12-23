-- SPEC-PROV-002 / T01: tipo de comercio (tienda o proveedor) y perfil comercial del proveedor.
-- Migración aditiva y sin backfill: los comercios existentes quedan en TIENDA por el default
-- y ningún plan existente cambia (TipoComercio nulo = plan para los dos tipos).

-- CreateEnum
CREATE TYPE "TipoTenant" AS ENUM ('TIENDA', 'PROVEEDOR');

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "Tipo" "TipoTenant" NOT NULL DEFAULT 'TIENDA';

-- AlterTable
ALTER TABLE "PlanSaaS" ADD COLUMN     "TipoComercio" "TipoTenant";

-- CreateTable
CREATE TABLE "PerfilProveedor" (
    "TenantId" BIGINT NOT NULL,
    "Descripcion" VARCHAR(1000),
    "DepositoPedidosId" BIGINT NOT NULL,
    "FechaActualizacion" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PerfilProveedor_pkey" PRIMARY KEY ("TenantId")
);

-- AddForeignKey
ALTER TABLE "PerfilProveedor" ADD CONSTRAINT "PerfilProveedor_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerfilProveedor" ADD CONSTRAINT "PerfilProveedor_DepositoPedidosId_fkey" FOREIGN KEY ("DepositoPedidosId") REFERENCES "Sucursal"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;
