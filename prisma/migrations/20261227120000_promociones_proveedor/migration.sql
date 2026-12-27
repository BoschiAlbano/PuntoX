-- CreateEnum
CREATE TYPE "TipoPromocionProveedor" AS ENUM ('PORCENTAJE', 'PRECIO_ESPECIAL');

-- AlterTable
ALTER TABLE "DetallePedidoB2B" ADD COLUMN     "PorcentajeDescuento" DECIMAL(5,2),
ADD COLUMN     "PrecioListaSnapshot" DECIMAL(18,2),
ADD COLUMN     "PromocionCantidadId" BIGINT,
ADD COLUMN     "PromocionId" BIGINT;

-- CreateTable
CREATE TABLE "PromocionProveedor" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "Nombre" VARCHAR(80) NOT NULL,
    "Tipo" "TipoPromocionProveedor" NOT NULL,
    "Porcentaje" DECIMAL(5,2),
    "FechaDesde" DATE NOT NULL,
    "FechaHasta" DATE NOT NULL,
    "Audiencia" "AudienciaComunicado" NOT NULL,
    "AudienciaRefIds" BIGINT[],
    "TopeUnidadesPorPedido" DECIMAL(18,3),
    "TopeUnidadesTotal" DECIMAL(18,3),
    "UnidadesUsadas" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "EstaActiva" BOOLEAN NOT NULL DEFAULT true,
    "ComunicadoId" BIGINT,
    "UsuarioCreadorId" BIGINT,
    "FechaCreacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "EstaEliminado" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PromocionProveedor_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "PromocionProveedorArticulo" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "PromocionId" BIGINT NOT NULL,
    "ArticuloId" BIGINT NOT NULL,
    "PrecioEspecial" DECIMAL(18,2),

    CONSTRAINT "PromocionProveedorArticulo_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PromocionProveedor_ComunicadoId_key" ON "PromocionProveedor"("ComunicadoId");

-- CreateIndex
CREATE INDEX "PromocionProveedor_TenantId_FechaDesde_FechaHasta_idx" ON "PromocionProveedor"("TenantId", "FechaDesde", "FechaHasta");

-- CreateIndex
CREATE INDEX "PromocionProveedorArticulo_TenantId_ArticuloId_idx" ON "PromocionProveedorArticulo"("TenantId", "ArticuloId");

-- CreateIndex
CREATE UNIQUE INDEX "PromocionProveedorArticulo_PromocionId_ArticuloId_key" ON "PromocionProveedorArticulo"("PromocionId", "ArticuloId");

-- CreateIndex
CREATE INDEX "DetallePedidoB2B_PromocionId_idx" ON "DetallePedidoB2B"("PromocionId");

-- AddForeignKey
ALTER TABLE "PromocionProveedor" ADD CONSTRAINT "PromocionProveedor_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromocionProveedor" ADD CONSTRAINT "PromocionProveedor_ComunicadoId_fkey" FOREIGN KEY ("ComunicadoId") REFERENCES "ComunicadoProveedor"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromocionProveedorArticulo" ADD CONSTRAINT "PromocionProveedorArticulo_PromocionId_fkey" FOREIGN KEY ("PromocionId") REFERENCES "PromocionProveedor"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromocionProveedorArticulo" ADD CONSTRAINT "PromocionProveedorArticulo_ArticuloId_fkey" FOREIGN KEY ("ArticuloId") REFERENCES "Articulo"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetallePedidoB2B" ADD CONSTRAINT "DetallePedidoB2B_PromocionId_fkey" FOREIGN KEY ("PromocionId") REFERENCES "PromocionProveedor"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

