-- CreateEnum
CREATE TYPE "EstadoVinculo" AS ENUM ('PENDIENTE', 'APROBADO', 'RECHAZADO', 'SUSPENDIDO', 'BLOQUEADO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "OrigenVinculo" AS ENUM ('SOLICITUD', 'INVITACION');

-- CreateEnum
CREATE TYPE "CanalInvitacion" AS ENUM ('WHATSAPP', 'EMAIL', 'LINK');

-- AlterTable
ALTER TABLE "Proveedor" ADD COLUMN     "ProveedorTenantId" BIGINT;

-- CreateTable
CREATE TABLE "VinculoComercial" (
    "Id" BIGSERIAL NOT NULL,
    "ProveedorTenantId" BIGINT NOT NULL,
    "TiendaTenantId" BIGINT NOT NULL,
    "PersonaClienteId" BIGINT,
    "SucursalEntregaId" BIGINT NOT NULL,
    "Estado" "EstadoVinculo" NOT NULL DEFAULT 'PENDIENTE',
    "Origen" "OrigenVinculo" NOT NULL,
    "MensajeSolicitud" VARCHAR(500),
    "MotivoEstado" VARCHAR(500),
    "FechaSolicitud" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "FechaEstado" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "UsuarioEstadoId" BIGINT,

    CONSTRAINT "VinculoComercial_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "InvitacionVinculo" (
    "Id" BIGSERIAL NOT NULL,
    "ProveedorTenantId" BIGINT NOT NULL,
    "PersonaClienteId" BIGINT NOT NULL,
    "Token" VARCHAR(32) NOT NULL,
    "Canal" "CanalInvitacion" NOT NULL,
    "VenceEn" TIMESTAMP(3) NOT NULL,
    "UsadaEn" TIMESTAMP(3),
    "TiendaTenantId" BIGINT,
    "VinculoId" BIGINT,
    "Revocada" BOOLEAN NOT NULL DEFAULT false,
    "UsuarioCreadorId" BIGINT NOT NULL,
    "FechaCreacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvitacionVinculo_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VinculoComercial_PersonaClienteId_key" ON "VinculoComercial"("PersonaClienteId");

-- CreateIndex
CREATE INDEX "VinculoComercial_ProveedorTenantId_Estado_idx" ON "VinculoComercial"("ProveedorTenantId", "Estado");

-- CreateIndex
CREATE INDEX "VinculoComercial_TiendaTenantId_Estado_idx" ON "VinculoComercial"("TiendaTenantId", "Estado");

-- CreateIndex
CREATE INDEX "VinculoComercial_SucursalEntregaId_idx" ON "VinculoComercial"("SucursalEntregaId");

-- CreateIndex
CREATE UNIQUE INDEX "VinculoComercial_ProveedorTenantId_TiendaTenantId_key" ON "VinculoComercial"("ProveedorTenantId", "TiendaTenantId");

-- CreateIndex
CREATE UNIQUE INDEX "InvitacionVinculo_Token_key" ON "InvitacionVinculo"("Token");

-- CreateIndex
CREATE INDEX "InvitacionVinculo_ProveedorTenantId_PersonaClienteId_idx" ON "InvitacionVinculo"("ProveedorTenantId", "PersonaClienteId");

-- CreateIndex
CREATE INDEX "InvitacionVinculo_PersonaClienteId_idx" ON "InvitacionVinculo"("PersonaClienteId");

-- CreateIndex
CREATE INDEX "Proveedor_ProveedorTenantId_idx" ON "Proveedor"("ProveedorTenantId");

-- CreateIndex
CREATE UNIQUE INDEX "Proveedor_TenantId_ProveedorTenantId_key" ON "Proveedor"("TenantId", "ProveedorTenantId");

-- AddForeignKey
ALTER TABLE "VinculoComercial" ADD CONSTRAINT "VinculoComercial_ProveedorTenantId_fkey" FOREIGN KEY ("ProveedorTenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VinculoComercial" ADD CONSTRAINT "VinculoComercial_TiendaTenantId_fkey" FOREIGN KEY ("TiendaTenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VinculoComercial" ADD CONSTRAINT "VinculoComercial_PersonaClienteId_fkey" FOREIGN KEY ("PersonaClienteId") REFERENCES "Persona_Cliente"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VinculoComercial" ADD CONSTRAINT "VinculoComercial_SucursalEntregaId_fkey" FOREIGN KEY ("SucursalEntregaId") REFERENCES "Sucursal"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvitacionVinculo" ADD CONSTRAINT "InvitacionVinculo_ProveedorTenantId_fkey" FOREIGN KEY ("ProveedorTenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvitacionVinculo" ADD CONSTRAINT "InvitacionVinculo_PersonaClienteId_fkey" FOREIGN KEY ("PersonaClienteId") REFERENCES "Persona_Cliente"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Proveedor" ADD CONSTRAINT "Proveedor_ProveedorTenantId_fkey" FOREIGN KEY ("ProveedorTenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

