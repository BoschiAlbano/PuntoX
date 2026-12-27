-- CreateEnum
CREATE TYPE "TipoComunicado" AS ENUM ('NUEVO_PRODUCTO', 'PROMOCION', 'CAMBIO_PRECIO', 'REPOSICION', 'AVISO', 'VISITA');

-- CreateEnum
CREATE TYPE "AudienciaComunicado" AS ENUM ('SEGUIDORES', 'CLIENTES', 'LOCALIDADES', 'ZONAS', 'LISTA_PRECIO', 'PIDIERON_AVISO');

-- CreateEnum
CREATE TYPE "EstadoComunicado" AS ENUM ('BORRADOR', 'PROGRAMADO', 'ENVIADO', 'RETIRADO');

-- AlterTable
ALTER TABLE "PublicacionArticulo" ADD COLUMN     "AvisarNuevoPendiente" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PlanSaaS" ADD COLUMN     "LimiteComunicadosDiarios" INTEGER NOT NULL DEFAULT 3;

-- CreateTable
CREATE TABLE "SeguimientoProveedor" (
    "Id" BIGSERIAL NOT NULL,
    "ProveedorTenantId" BIGINT NOT NULL,
    "TiendaTenantId" BIGINT NOT NULL,
    "Silenciado" BOOLEAN NOT NULL DEFAULT false,
    "TiposSilenciados" "TipoComunicado"[],
    "FechaSeguimiento" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "FechaSugerenciaCliente" TIMESTAMP(3),

    CONSTRAINT "SeguimientoProveedor_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "ComunicadoProveedor" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "Tipo" "TipoComunicado" NOT NULL,
    "Titulo" VARCHAR(80) NOT NULL,
    "Mensaje" VARCHAR(1000) NOT NULL,
    "ImagenPath" VARCHAR(300),
    "ArticuloIds" BIGINT[],
    "Audiencia" "AudienciaComunicado" NOT NULL,
    "AudienciaRefIds" BIGINT[],
    "Estado" "EstadoComunicado" NOT NULL DEFAULT 'BORRADOR',
    "FechaProgramada" DATE,
    "FechaEnvio" TIMESTAMP(3),
    "Automatico" BOOLEAN NOT NULL DEFAULT false,
    "UsuarioCreadorId" BIGINT,
    "FechaCreacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ComunicadoProveedor_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "ComunicadoDestinatario" (
    "Id" BIGSERIAL NOT NULL,
    "ComunicadoId" BIGINT NOT NULL,
    "TiendaTenantId" BIGINT NOT NULL,
    "Notificado" BOOLEAN NOT NULL DEFAULT false,
    "FechaLectura" TIMESTAMP(3),
    "Clics" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ComunicadoDestinatario_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "AvisoReposicion" (
    "Id" BIGSERIAL NOT NULL,
    "TiendaTenantId" BIGINT NOT NULL,
    "PublicacionId" BIGINT NOT NULL,
    "Fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AvisoReposicion_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "SeguimientoProveedor_TiendaTenantId_idx" ON "SeguimientoProveedor"("TiendaTenantId");

-- CreateIndex
CREATE UNIQUE INDEX "SeguimientoProveedor_ProveedorTenantId_TiendaTenantId_key" ON "SeguimientoProveedor"("ProveedorTenantId", "TiendaTenantId");

-- CreateIndex
CREATE INDEX "ComunicadoProveedor_TenantId_Estado_FechaProgramada_idx" ON "ComunicadoProveedor"("TenantId", "Estado", "FechaProgramada");

-- CreateIndex
CREATE INDEX "ComunicadoProveedor_TenantId_FechaEnvio_idx" ON "ComunicadoProveedor"("TenantId", "FechaEnvio");

-- CreateIndex
CREATE INDEX "ComunicadoDestinatario_TiendaTenantId_ComunicadoId_idx" ON "ComunicadoDestinatario"("TiendaTenantId", "ComunicadoId");

-- CreateIndex
CREATE INDEX "ComunicadoDestinatario_Notificado_ComunicadoId_idx" ON "ComunicadoDestinatario"("Notificado", "ComunicadoId");

-- CreateIndex
CREATE UNIQUE INDEX "ComunicadoDestinatario_ComunicadoId_TiendaTenantId_key" ON "ComunicadoDestinatario"("ComunicadoId", "TiendaTenantId");

-- CreateIndex
CREATE INDEX "AvisoReposicion_PublicacionId_idx" ON "AvisoReposicion"("PublicacionId");

-- CreateIndex
CREATE UNIQUE INDEX "AvisoReposicion_TiendaTenantId_PublicacionId_key" ON "AvisoReposicion"("TiendaTenantId", "PublicacionId");

-- AddForeignKey
ALTER TABLE "SeguimientoProveedor" ADD CONSTRAINT "SeguimientoProveedor_ProveedorTenantId_fkey" FOREIGN KEY ("ProveedorTenantId") REFERENCES "Tenant"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeguimientoProveedor" ADD CONSTRAINT "SeguimientoProveedor_TiendaTenantId_fkey" FOREIGN KEY ("TiendaTenantId") REFERENCES "Tenant"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComunicadoProveedor" ADD CONSTRAINT "ComunicadoProveedor_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComunicadoDestinatario" ADD CONSTRAINT "ComunicadoDestinatario_ComunicadoId_fkey" FOREIGN KEY ("ComunicadoId") REFERENCES "ComunicadoProveedor"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComunicadoDestinatario" ADD CONSTRAINT "ComunicadoDestinatario_TiendaTenantId_fkey" FOREIGN KEY ("TiendaTenantId") REFERENCES "Tenant"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisoReposicion" ADD CONSTRAINT "AvisoReposicion_TiendaTenantId_fkey" FOREIGN KEY ("TiendaTenantId") REFERENCES "Tenant"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisoReposicion" ADD CONSTRAINT "AvisoReposicion_PublicacionId_fkey" FOREIGN KEY ("PublicacionId") REFERENCES "PublicacionArticulo"("Id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Quien ya es cliente empieza siguiendo a su proveedor (SPEC-PROV-012 D1)
INSERT INTO "SeguimientoProveedor" ("ProveedorTenantId", "TiendaTenantId", "TiposSilenciados")
SELECT "ProveedorTenantId", "TiendaTenantId", ARRAY[]::"TipoComunicado"[]
FROM "VinculoComercial"
WHERE "Estado" IN ('APROBADO', 'SUSPENDIDO')
ON CONFLICT ("ProveedorTenantId", "TiendaTenantId") DO NOTHING;

-- Imágenes de los comunicados. Una base local sin Supabase no tiene `storage`: se saltea.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('comunicados', 'comunicados', true, 5242880, ARRAY['image/png', 'image/jpg', 'image/jpeg', 'image/webp'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
