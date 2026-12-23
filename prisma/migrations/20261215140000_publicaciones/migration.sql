-- CreateEnum
CREATE TYPE "VisibilidadPublicacion" AS ENUM ('SOLO_CLIENTES', 'PAUSADA');

-- CreateEnum
CREATE TYPE "MostrarStock" AS ENUM ('EXACTO', 'RANGO');

-- CreateTable
CREATE TABLE "PublicacionArticulo" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "ArticuloId" BIGINT NOT NULL,
    "Visibilidad" "VisibilidadPublicacion" NOT NULL DEFAULT 'SOLO_CLIENTES',
    "NombreUnidadVenta" VARCHAR(30) NOT NULL DEFAULT 'Unidad',
    "UnidadesPorBulto" INTEGER NOT NULL DEFAULT 1,
    "CantidadMinima" INTEGER NOT NULL DEFAULT 1,
    "MultiploVenta" INTEGER NOT NULL DEFAULT 1,
    "MostrarStock" "MostrarStock" NOT NULL DEFAULT 'RANGO',
    "PermitePedirSinStock" BOOLEAN NOT NULL DEFAULT false,
    "DescripcionLarga" VARCHAR(2000),
    "FechaPublicacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "FechaActualizacion" TIMESTAMP(3) NOT NULL,
    "EstaEliminado" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PublicacionArticulo_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PublicacionArticulo_ArticuloId_key" ON "PublicacionArticulo"("ArticuloId");

-- CreateIndex
CREATE INDEX "PublicacionArticulo_TenantId_Visibilidad_EstaEliminado_idx" ON "PublicacionArticulo"("TenantId", "Visibilidad", "EstaEliminado");

-- AddForeignKey
ALTER TABLE "PublicacionArticulo" ADD CONSTRAINT "PublicacionArticulo_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicacionArticulo" ADD CONSTRAINT "PublicacionArticulo_ArticuloId_fkey" FOREIGN KEY ("ArticuloId") REFERENCES "Articulo"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

