-- CreateEnum
CREATE TYPE "EstadoRendicion" AS ENUM ('ABIERTA', 'ENTREGADA', 'RECIBIDA');

-- CreateEnum
CREATE TYPE "TipoMovimientoRendicion" AS ENUM ('CAMBIO', 'DEVOLUCION_CAMBIO', 'FALTANTE', 'SOBRANTE');

-- AlterTable
ALTER TABLE "PerfilProveedor" ADD COLUMN     "PedirComprobanteEntrega" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "PreventistaCobra" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "UltimoNumeroRendicion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Comprobante_CuentaCorriente" ADD COLUMN     "FechaAnulacion" TIMESTAMP(3),
ADD COLUMN     "MotivoAnulacion" VARCHAR(300),
ADD COLUMN     "PedidoB2BId" BIGINT,
ADD COLUMN     "RendicionCalleId" BIGINT,
ADD COLUMN     "UsuarioAnulacionId" BIGINT,
ALTER COLUMN "MovimientoCuentaCorrienteId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ParadaReparto" ADD COLUMN     "ComprobanteEntregaPath" VARCHAR(300),
ADD COLUMN     "MarcadaDesdeCalle" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "RendicionCalle" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "Numero" INTEGER NOT NULL,
    "UsuarioId" BIGINT NOT NULL,
    "SucursalId" BIGINT NOT NULL,
    "Estado" "EstadoRendicion" NOT NULL DEFAULT 'ABIERTA',
    "CambioRecibido" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "EfectivoDeclarado" DECIMAL(18,2),
    "EfectivoEsperado" DECIMAL(18,2),
    "EfectivoRecibido" DECIMAL(18,2),
    "Diferencia" DECIMAL(18,2),
    "Observacion" VARCHAR(500),
    "MotivoSinRendir" VARCHAR(300),
    "FechaApertura" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "FechaEntrega" TIMESTAMP(3),
    "FechaRecepcion" TIMESTAMP(3),
    "UsuarioRecepcionId" BIGINT,
    "CajaId" BIGINT,

    CONSTRAINT "RendicionCalle_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "GastoCalle" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "RendicionId" BIGINT NOT NULL,
    "ConceptoId" BIGINT NOT NULL,
    "Monto" DECIMAL(18,2) NOT NULL,
    "Descripcion" VARCHAR(300),
    "FotoPath" VARCHAR(300),
    "Fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "GastoId" BIGINT,

    CONSTRAINT "GastoCalle_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "RendicionCalleMedio" (
    "Id" BIGSERIAL NOT NULL,
    "RendicionId" BIGINT NOT NULL,
    "ComprobanteId" BIGINT NOT NULL,
    "FormaPagoId" BIGINT NOT NULL,
    "TipoPago" INTEGER NOT NULL,
    "Monto" DECIMAL(18,2) NOT NULL,
    "Confirmado" BOOLEAN NOT NULL,

    CONSTRAINT "RendicionCalleMedio_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "MovimientoRendicion" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "RendicionId" BIGINT NOT NULL,
    "CajaId" BIGINT NOT NULL,
    "Tipo" "TipoMovimientoRendicion" NOT NULL,
    "TipoPago" INTEGER NOT NULL,
    "Monto" DECIMAL(18,2) NOT NULL,
    "Fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "UsuarioCajaId" BIGINT NOT NULL,

    CONSTRAINT "MovimientoRendicion_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE INDEX "RendicionCalle_TenantId_UsuarioId_Estado_idx" ON "RendicionCalle"("TenantId", "UsuarioId", "Estado");

-- CreateIndex
CREATE INDEX "RendicionCalle_TenantId_SucursalId_Estado_idx" ON "RendicionCalle"("TenantId", "SucursalId", "Estado");

-- CreateIndex
CREATE INDEX "RendicionCalle_UsuarioId_idx" ON "RendicionCalle"("UsuarioId");

-- CreateIndex
CREATE INDEX "RendicionCalle_CajaId_idx" ON "RendicionCalle"("CajaId");

-- CreateIndex
CREATE UNIQUE INDEX "RendicionCalle_TenantId_Numero_key" ON "RendicionCalle"("TenantId", "Numero");

-- CreateIndex
CREATE UNIQUE INDEX "GastoCalle_GastoId_key" ON "GastoCalle"("GastoId");

-- CreateIndex
CREATE INDEX "GastoCalle_RendicionId_idx" ON "GastoCalle"("RendicionId");

-- CreateIndex
CREATE INDEX "GastoCalle_ConceptoId_idx" ON "GastoCalle"("ConceptoId");

-- CreateIndex
CREATE INDEX "RendicionCalleMedio_ComprobanteId_idx" ON "RendicionCalleMedio"("ComprobanteId");

-- CreateIndex
CREATE UNIQUE INDEX "RendicionCalleMedio_RendicionId_FormaPagoId_key" ON "RendicionCalleMedio"("RendicionId", "FormaPagoId");

-- CreateIndex
CREATE INDEX "MovimientoRendicion_TenantId_CajaId_idx" ON "MovimientoRendicion"("TenantId", "CajaId");

-- CreateIndex
CREATE INDEX "MovimientoRendicion_CajaId_idx" ON "MovimientoRendicion"("CajaId");

-- CreateIndex
CREATE INDEX "MovimientoRendicion_RendicionId_idx" ON "MovimientoRendicion"("RendicionId");

-- CreateIndex
CREATE INDEX "Comprobante_CuentaCorriente_RendicionCalleId_idx" ON "Comprobante_CuentaCorriente"("RendicionCalleId");

-- CreateIndex
CREATE INDEX "Comprobante_CuentaCorriente_PedidoB2BId_idx" ON "Comprobante_CuentaCorriente"("PedidoB2BId");

-- AddForeignKey
ALTER TABLE "Comprobante_CuentaCorriente" ADD CONSTRAINT "Comprobante_CuentaCorriente_RendicionCalleId_fkey" FOREIGN KEY ("RendicionCalleId") REFERENCES "RendicionCalle"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Comprobante_CuentaCorriente" ADD CONSTRAINT "Comprobante_CuentaCorriente_PedidoB2BId_fkey" FOREIGN KEY ("PedidoB2BId") REFERENCES "PedidoB2B"("Id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "RendicionCalle" ADD CONSTRAINT "RendicionCalle_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RendicionCalle" ADD CONSTRAINT "RendicionCalle_SucursalId_fkey" FOREIGN KEY ("SucursalId") REFERENCES "Sucursal"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RendicionCalle" ADD CONSTRAINT "RendicionCalle_UsuarioId_fkey" FOREIGN KEY ("UsuarioId") REFERENCES "Usuario"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RendicionCalle" ADD CONSTRAINT "RendicionCalle_UsuarioRecepcionId_fkey" FOREIGN KEY ("UsuarioRecepcionId") REFERENCES "Usuario"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RendicionCalle" ADD CONSTRAINT "RendicionCalle_CajaId_fkey" FOREIGN KEY ("CajaId") REFERENCES "Caja"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GastoCalle" ADD CONSTRAINT "GastoCalle_RendicionId_fkey" FOREIGN KEY ("RendicionId") REFERENCES "RendicionCalle"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GastoCalle" ADD CONSTRAINT "GastoCalle_ConceptoId_fkey" FOREIGN KEY ("ConceptoId") REFERENCES "ConceptoGastos"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GastoCalle" ADD CONSTRAINT "GastoCalle_GastoId_fkey" FOREIGN KEY ("GastoId") REFERENCES "Gasto"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RendicionCalleMedio" ADD CONSTRAINT "RendicionCalleMedio_RendicionId_fkey" FOREIGN KEY ("RendicionId") REFERENCES "RendicionCalle"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RendicionCalleMedio" ADD CONSTRAINT "RendicionCalleMedio_ComprobanteId_fkey" FOREIGN KEY ("ComprobanteId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimientoRendicion" ADD CONSTRAINT "MovimientoRendicion_RendicionId_fkey" FOREIGN KEY ("RendicionId") REFERENCES "RendicionCalle"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimientoRendicion" ADD CONSTRAINT "MovimientoRendicion_CajaId_fkey" FOREIGN KEY ("CajaId") REFERENCES "Caja"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Una sola rendición abierta por persona (SPEC-CALLE-003 D4, PD3). Prisma no modela índices parciales.
CREATE UNIQUE INDEX "RendicionCalle_abierta_key" ON "RendicionCalle"("TenantId", "UsuarioId") WHERE "Estado" = 'ABIERTA';

-- Foto o firma de la entrega y tickets de gastos: espacio PRIVADO, se ven con un link que vence.
-- Una base local sin Supabase no tiene `storage`: se saltea.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('entregas', 'entregas', false, 5242880, ARRAY['image/png', 'image/jpg', 'image/jpeg', 'image/webp'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
