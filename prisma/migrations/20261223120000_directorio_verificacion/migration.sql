-- SPEC-PROV-011: verificación, directorio y categorías del Marketplace.
-- Migración aditiva: sin DROP ni cambios de tipo. El valor PUBLICA del enum solo
-- se agrega acá (Postgres no deja usarlo en la misma transacción).
-- Los proveedores existentes quedan SIN_SOLICITAR, fuera del directorio y con precios OCULTOS.

-- CreateEnum
CREATE TYPE "EstadoVerificacion" AS ENUM ('SIN_SOLICITAR', 'PENDIENTE', 'VERIFICADO', 'RECHAZADO');

-- CreateEnum
CREATE TYPE "PreciosPublicos" AS ENUM ('OCULTOS', 'LISTA_POR_DEFECTO');

-- AlterEnum
ALTER TYPE "VisibilidadPublicacion" ADD VALUE 'PUBLICA';

-- AlterTable
ALTER TABLE "PerfilProveedor" ADD COLUMN     "EstadoVerificacion" "EstadoVerificacion" NOT NULL DEFAULT 'SIN_SOLICITAR',
ADD COLUMN     "FechaSolicitudVerificacion" TIMESTAMP(3),
ADD COLUMN     "FechaVerificacion" TIMESTAMP(3),
ADD COLUMN     "MostrarEnDirectorio" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ObservacionVerificacion" VARCHAR(500),
ADD COLUMN     "PreciosPublicos" "PreciosPublicos" NOT NULL DEFAULT 'OCULTOS',
ADD COLUMN     "VerificadoPorUsuarioId" BIGINT;

-- CreateTable
CREATE TABLE "CategoriaMarketplace" (
    "Id" BIGSERIAL NOT NULL,
    "Nombre" VARCHAR(80) NOT NULL,
    "Orden" INTEGER NOT NULL DEFAULT 0,
    "EstaEliminado" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CategoriaMarketplace_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "RubroCategoriaMarketplace" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "RubroId" BIGINT NOT NULL,
    "CategoriaMarketplaceId" BIGINT NOT NULL,

    CONSTRAINT "RubroCategoriaMarketplace_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CategoriaMarketplace_Nombre_key" ON "CategoriaMarketplace"("Nombre");

-- CreateIndex
CREATE INDEX "RubroCategoriaMarketplace_CategoriaMarketplaceId_idx" ON "RubroCategoriaMarketplace"("CategoriaMarketplaceId");

-- CreateIndex
CREATE UNIQUE INDEX "RubroCategoriaMarketplace_TenantId_RubroId_key" ON "RubroCategoriaMarketplace"("TenantId", "RubroId");

-- CreateIndex
CREATE INDEX "PerfilProveedor_EstadoVerificacion_MostrarEnDirectorio_idx" ON "PerfilProveedor"("EstadoVerificacion", "MostrarEnDirectorio");

-- AddForeignKey
ALTER TABLE "RubroCategoriaMarketplace" ADD CONSTRAINT "RubroCategoriaMarketplace_RubroId_fkey" FOREIGN KEY ("RubroId") REFERENCES "Rubro"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RubroCategoriaMarketplace" ADD CONSTRAINT "RubroCategoriaMarketplace_CategoriaMarketplaceId_fkey" FOREIGN KEY ("CategoriaMarketplaceId") REFERENCES "CategoriaMarketplace"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Categorías iniciales (SPEC-PROV-011 D8). La clave estable es el Nombre (único):
-- re-ejecutar no duplica ni pisa cambios del superadmin.
INSERT INTO "CategoriaMarketplace" ("Nombre", "Orden") VALUES
    ('Almacén', 1),
    ('Bebidas', 2),
    ('Golosinas y kiosco', 3),
    ('Lácteos y frescos', 4),
    ('Fiambres y quesos', 5),
    ('Congelados', 6),
    ('Panificados', 7),
    ('Limpieza', 8),
    ('Perfumería e higiene', 9),
    ('Cigarrillos', 10),
    ('Mascotas', 11),
    ('Bazar', 12),
    ('Otros', 13)
ON CONFLICT ("Nombre") DO NOTHING;
