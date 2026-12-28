-- CreateEnum
CREATE TYPE "EstadoCambioPrecio" AS ENUM ('PROGRAMADO', 'APLICADO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "ResultadoCambioPrecio" AS ENUM ('APLICADO', 'HABIA_CAMBIADO', 'OMITIDO');

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "UltimoNumeroCambioPrecio" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "CambioPrecio" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "Numero" INTEGER NOT NULL,
    "VigenteDesde" DATE NOT NULL,
    "Descripcion" VARCHAR(200),
    "Regla" JSONB NOT NULL,
    "Estado" "EstadoCambioPrecio" NOT NULL DEFAULT 'PROGRAMADO',
    "CantidadArticulos" INTEGER NOT NULL,
    "Omitidos" INTEGER NOT NULL DEFAULT 0,
    "HabiaCambiado" INTEGER NOT NULL DEFAULT 0,
    "FechaInicioAplicacion" TIMESTAMP(3),
    "FechaAplicacion" TIMESTAMP(3),
    "FechaCancelacion" TIMESTAMP(3),
    "ComunicadoId" BIGINT,
    "UsuarioId" BIGINT NOT NULL,
    "FechaCreacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CambioPrecio_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "CambioPrecioDetalle" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "CambioId" BIGINT NOT NULL,
    "ArticuloId" BIGINT NOT NULL,
    "ListaPrecioId" BIGINT,
    "PrecioAnterior" DECIMAL(18,2) NOT NULL,
    "PrecioNuevo" DECIMAL(18,2) NOT NULL,
    "PorcentajeNuevo" DECIMAL(18,2),
    "AplicadoEn" TIMESTAMP(3),
    "Resultado" "ResultadoCambioPrecio",

    CONSTRAINT "CambioPrecioDetalle_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CambioPrecio_ComunicadoId_key" ON "CambioPrecio"("ComunicadoId");

-- CreateIndex
CREATE INDEX "CambioPrecio_Estado_VigenteDesde_idx" ON "CambioPrecio"("Estado", "VigenteDesde");

-- CreateIndex
CREATE UNIQUE INDEX "CambioPrecio_TenantId_Numero_key" ON "CambioPrecio"("TenantId", "Numero");

-- CreateIndex
CREATE INDEX "CambioPrecioDetalle_CambioId_AplicadoEn_ArticuloId_idx" ON "CambioPrecioDetalle"("CambioId", "AplicadoEn", "ArticuloId");

-- CreateIndex
CREATE INDEX "CambioPrecioDetalle_ArticuloId_ListaPrecioId_idx" ON "CambioPrecioDetalle"("ArticuloId", "ListaPrecioId");

-- AddForeignKey
ALTER TABLE "CambioPrecio" ADD CONSTRAINT "CambioPrecio_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CambioPrecio" ADD CONSTRAINT "CambioPrecio_ComunicadoId_fkey" FOREIGN KEY ("ComunicadoId") REFERENCES "ComunicadoProveedor"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CambioPrecioDetalle" ADD CONSTRAINT "CambioPrecioDetalle_CambioId_fkey" FOREIGN KEY ("CambioId") REFERENCES "CambioPrecio"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CambioPrecioDetalle" ADD CONSTRAINT "CambioPrecioDetalle_ArticuloId_fkey" FOREIGN KEY ("ArticuloId") REFERENCES "Articulo"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CambioPrecioDetalle" ADD CONSTRAINT "CambioPrecioDetalle_ListaPrecioId_fkey" FOREIGN KEY ("ListaPrecioId") REFERENCES "ListaPrecio"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

