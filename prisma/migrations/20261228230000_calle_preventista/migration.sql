-- CreateEnum
CREATE TYPE "ResultadoVisita" AS ENUM ('CON_PEDIDO', 'SIN_PEDIDO', 'CERRADO', 'NO_ATENDIO');

-- CreateEnum
CREATE TYPE "MotivoSinPedido" AS ENUM ('TIENE_STOCK', 'SIN_DINERO', 'COMPRA_A_OTRO', 'PRECIO', 'OTRO');

-- AlterTable
ALTER TABLE "PerfilProveedor" ADD COLUMN     "AvisarVisita" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PedidoB2B" ADD COLUMN     "PreventistaUsuarioId" BIGINT;

-- CreateTable
CREATE TABLE "Visita" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "PersonaClienteId" BIGINT NOT NULL,
    "PreventistaUsuarioId" BIGINT NOT NULL,
    "Fecha" DATE NOT NULL,
    "FechaHora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "Latitud" DECIMAL(9,6),
    "Longitud" DECIMAL(9,6),
    "DistanciaMetros" INTEGER,
    "Resultado" "ResultadoVisita" NOT NULL,
    "MotivoSinPedido" "MotivoSinPedido",
    "Notas" VARCHAR(500),
    "FotoPath" VARCHAR(300),
    "FueraDeRuta" BOOLEAN NOT NULL DEFAULT false,
    "PedidoId" BIGINT,

    CONSTRAINT "Visita_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "OperacionCalle" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "UsuarioId" BIGINT NOT NULL,
    "Clave" VARCHAR(40) NOT NULL,
    "Tipo" VARCHAR(30) NOT NULL,
    "FechaRecepcion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "Resultado" JSONB NOT NULL,

    CONSTRAINT "OperacionCalle_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "Visita_TenantId_PreventistaUsuarioId_Fecha_idx" ON "Visita"("TenantId", "PreventistaUsuarioId", "Fecha");

-- CreateIndex
CREATE INDEX "Visita_PersonaClienteId_Fecha_idx" ON "Visita"("PersonaClienteId", "Fecha");

-- CreateIndex
CREATE INDEX "Visita_PreventistaUsuarioId_idx" ON "Visita"("PreventistaUsuarioId");

-- CreateIndex
CREATE UNIQUE INDEX "Visita_TenantId_PersonaClienteId_PreventistaUsuarioId_Fecha_key" ON "Visita"("TenantId", "PersonaClienteId", "PreventistaUsuarioId", "Fecha");

-- CreateIndex
CREATE INDEX "OperacionCalle_UsuarioId_idx" ON "OperacionCalle"("UsuarioId");

-- CreateIndex
CREATE UNIQUE INDEX "OperacionCalle_TenantId_UsuarioId_Clave_key" ON "OperacionCalle"("TenantId", "UsuarioId", "Clave");

-- CreateIndex
CREATE INDEX "PedidoB2B_ProveedorTenantId_PreventistaUsuarioId_FechaCreac_idx" ON "PedidoB2B"("ProveedorTenantId", "PreventistaUsuarioId", "FechaCreacion");

-- AddForeignKey
ALTER TABLE "Visita" ADD CONSTRAINT "Visita_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visita" ADD CONSTRAINT "Visita_PersonaClienteId_fkey" FOREIGN KEY ("PersonaClienteId") REFERENCES "Persona_Cliente"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visita" ADD CONSTRAINT "Visita_PreventistaUsuarioId_fkey" FOREIGN KEY ("PreventistaUsuarioId") REFERENCES "Usuario"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperacionCalle" ADD CONSTRAINT "OperacionCalle_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperacionCalle" ADD CONSTRAINT "OperacionCalle_UsuarioId_fkey" FOREIGN KEY ("UsuarioId") REFERENCES "Usuario"("Id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Fotos de las visitas: espacio PRIVADO, se ven con un link que vence (SPEC-CALLE-002 D5).
-- Una base local sin Supabase no tiene `storage`: se saltea.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('visitas', 'visitas', false, 5242880, ARRAY['image/png', 'image/jpg', 'image/jpeg', 'image/webp'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
