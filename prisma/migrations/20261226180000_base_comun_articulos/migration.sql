-- CreateEnum
CREATE TYPE "EstadoArticuloBase" AS ENUM ('SIN_REVISAR', 'REVISADO', 'OCULTO');

-- AlterTable
ALTER TABLE "ImagenProductoCache" ADD COLUMN     "CategoriaId" BIGINT,
ADD COLUMN     "Contenido" VARCHAR(40),
ADD COLUMN     "Estado" "EstadoArticuloBase" NOT NULL DEFAULT 'SIN_REVISAR',
ADD COLUMN     "IvaPorcentaje" DECIMAL(18,2),
ADD COLUMN     "Marca" VARCHAR(250),
ADD COLUMN     "RevisadoEn" TIMESTAMP(3),
ADD COLUMN     "RevisadoPorUserId" BIGINT,
ADD COLUMN     "TipoVenta" "TiposVenta",
ADD COLUMN     "UnidadMedida" VARCHAR(250),
ALTER COLUMN "ImageUrl" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "ImagenProductoCache_Estado_FechaCreacion_idx" ON "ImagenProductoCache"("Estado", "FechaCreacion");

-- CreateIndex
CREATE INDEX "ImagenProductoCache_CategoriaId_idx" ON "ImagenProductoCache"("CategoriaId");

-- AddForeignKey
ALTER TABLE "ImagenProductoCache" ADD CONSTRAINT "ImagenProductoCache_CategoriaId_fkey" FOREIGN KEY ("CategoriaId") REFERENCES "CategoriaMarketplace"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

