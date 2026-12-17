-- AlterTable
ALTER TABLE "PerfilProveedor" ADD COLUMN     "DiasEntregaFueraZona" INTEGER,
ADD COLUMN     "DiasPreparacion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "HorarioCorte" VARCHAR(5);

-- AlterTable
ALTER TABLE "Sucursal" ADD COLUMN     "LocalidadId" BIGINT;

-- AlterTable
ALTER TABLE "PedidoB2B" ADD COLUMN     "FechaEntregaEstimada" DATE,
ADD COLUMN     "ZonaRepartoId" BIGINT;

-- CreateTable
CREATE TABLE "ZonaReparto" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "Nombre" VARCHAR(100) NOT NULL,
    "DiasReparto" INTEGER[],
    "EstaEliminado" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ZonaReparto_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "ZonaRepartoLocalidad" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "ZonaId" BIGINT NOT NULL,
    "LocalidadId" BIGINT NOT NULL,

    CONSTRAINT "ZonaRepartoLocalidad_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "FechaSinReparto" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "Fecha" DATE NOT NULL,
    "Motivo" VARCHAR(100),

    CONSTRAINT "FechaSinReparto_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "ZonaReparto_TenantId_idx" ON "ZonaReparto"("TenantId");

-- CreateIndex
CREATE INDEX "ZonaRepartoLocalidad_ZonaId_idx" ON "ZonaRepartoLocalidad"("ZonaId");

-- CreateIndex
CREATE UNIQUE INDEX "ZonaRepartoLocalidad_TenantId_LocalidadId_key" ON "ZonaRepartoLocalidad"("TenantId", "LocalidadId");

-- CreateIndex
CREATE UNIQUE INDEX "FechaSinReparto_TenantId_Fecha_key" ON "FechaSinReparto"("TenantId", "Fecha");

-- CreateIndex
CREATE INDEX "PedidoB2B_ProveedorTenantId_ZonaRepartoId_FechaEntregaEstim_idx" ON "PedidoB2B"("ProveedorTenantId", "ZonaRepartoId", "FechaEntregaEstimada");

-- AddForeignKey
ALTER TABLE "Sucursal" ADD CONSTRAINT "Sucursal_LocalidadId_fkey" FOREIGN KEY ("LocalidadId") REFERENCES "Localidad"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "PedidoB2B" ADD CONSTRAINT "PedidoB2B_ZonaRepartoId_fkey" FOREIGN KEY ("ZonaRepartoId") REFERENCES "ZonaReparto"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZonaRepartoLocalidad" ADD CONSTRAINT "ZonaRepartoLocalidad_ZonaId_fkey" FOREIGN KEY ("ZonaId") REFERENCES "ZonaReparto"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ZonaRepartoLocalidad" ADD CONSTRAINT "ZonaRepartoLocalidad_LocalidadId_fkey" FOREIGN KEY ("LocalidadId") REFERENCES "Localidad"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

