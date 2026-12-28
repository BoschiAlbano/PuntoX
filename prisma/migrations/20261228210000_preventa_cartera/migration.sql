-- AlterTable
ALTER TABLE "PerfilProveedor" ADD COLUMN     "ModuloPreventaActivo" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Perfiles" ADD COLUMN     "Clave" VARCHAR(30);

-- CreateTable
CREATE TABLE "ZonaVenta" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "Nombre" VARCHAR(80) NOT NULL,
    "PreventistaUsuarioId" BIGINT,
    "DiasVisita" INTEGER[],
    "ZonaRepartoId" BIGINT,
    "EstaEliminado" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ZonaVenta_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "CarteraCliente" (
    "PersonaClienteId" BIGINT NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "PreventistaUsuarioId" BIGINT,
    "ZonaVentaId" BIGINT,
    "DiasVisita" INTEGER[],
    "FrecuenciaSemanas" INTEGER NOT NULL DEFAULT 1,
    "FechaReferencia" DATE NOT NULL,
    "OrdenRuta" INTEGER,
    "Latitud" DECIMAL(9,6),
    "Longitud" DECIMAL(9,6),
    "HorarioAtencion" VARCHAR(150),
    "Observaciones" VARCHAR(500),
    "FechaActualizacion" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CarteraCliente_pkey" PRIMARY KEY ("PersonaClienteId")
);

-- CreateIndex
CREATE INDEX "ZonaVenta_TenantId_idx" ON "ZonaVenta"("TenantId");

-- CreateIndex
CREATE INDEX "ZonaVenta_PreventistaUsuarioId_idx" ON "ZonaVenta"("PreventistaUsuarioId");

-- CreateIndex
CREATE INDEX "ZonaVenta_ZonaRepartoId_idx" ON "ZonaVenta"("ZonaRepartoId");

-- CreateIndex
CREATE INDEX "CarteraCliente_TenantId_PreventistaUsuarioId_idx" ON "CarteraCliente"("TenantId", "PreventistaUsuarioId");

-- CreateIndex
CREATE INDEX "CarteraCliente_TenantId_ZonaVentaId_idx" ON "CarteraCliente"("TenantId", "ZonaVentaId");

-- CreateIndex
CREATE INDEX "CarteraCliente_PreventistaUsuarioId_idx" ON "CarteraCliente"("PreventistaUsuarioId");

-- CreateIndex
CREATE INDEX "CarteraCliente_ZonaVentaId_idx" ON "CarteraCliente"("ZonaVentaId");

-- CreateIndex
CREATE UNIQUE INDEX "Perfiles_TenantId_Clave_key" ON "Perfiles"("TenantId", "Clave");

-- AddForeignKey
ALTER TABLE "ZonaVenta" ADD CONSTRAINT "ZonaVenta_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZonaVenta" ADD CONSTRAINT "ZonaVenta_PreventistaUsuarioId_fkey" FOREIGN KEY ("PreventistaUsuarioId") REFERENCES "Usuario"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZonaVenta" ADD CONSTRAINT "ZonaVenta_ZonaRepartoId_fkey" FOREIGN KEY ("ZonaRepartoId") REFERENCES "ZonaReparto"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CarteraCliente" ADD CONSTRAINT "CarteraCliente_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CarteraCliente" ADD CONSTRAINT "CarteraCliente_PersonaClienteId_fkey" FOREIGN KEY ("PersonaClienteId") REFERENCES "Persona_Cliente"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CarteraCliente" ADD CONSTRAINT "CarteraCliente_PreventistaUsuarioId_fkey" FOREIGN KEY ("PreventistaUsuarioId") REFERENCES "Usuario"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CarteraCliente" ADD CONSTRAINT "CarteraCliente_ZonaVentaId_fkey" FOREIGN KEY ("ZonaVentaId") REFERENCES "ZonaVenta"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

