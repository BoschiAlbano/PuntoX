-- SPEC-FISC-003 / T03: series fiscales, intentos, eventos y lotes de autorización.
-- Migración aditiva más el reemplazo del único de FacturaElectronica. SIN preflight bloqueante:
-- el único viejo (TenantId, PuntoVenta, CbteTipo, CbteNumero) ya garantiza que los índices
-- parciales nuevos se pueden crear sobre los datos existentes.
--
-- 1) Esquema generado con `prisma migrate diff --from-migrations ... --to-schema-datamodel`
--    (enums, tablas, columnas, índices, FK). `CbteNumero` pasa a ser opcional.
-- 2) Backfill idempotente de "FacturaElectronica"."EstadoTecnico" (§11 de la spec). No crea
--    intentos ni completa CUIT/entorno (FIS-D12).
-- 3) Índices únicos PARCIALES y CHECKs que Prisma no puede expresar. Prisma NO los gestiona:
--    ver la nota "Índices parciales" al final de este archivo.

-- CreateEnum
CREATE TYPE "EstadoTecnicoFiscal" AS ENUM ('NO_FISCAL', 'HISTORICO_OTRA_MODALIDAD', 'NO_SOLICITADA', 'ERROR_PREVALIDACION', 'HISTORICO_SIN_EVIDENCIA', 'PENDIENTE_PROCESAMIENTO', 'SOLICITANDO', 'RESULTADO_INCIERTO', 'RECHAZO_ARCA_CONFIRMADO', 'AUTORIZADO', 'INCONSISTENTE');

-- CreateEnum
CREATE TYPE "EstadoIntentoFiscal" AS ENUM ('SOLICITANDO', 'RESULTADO_INCIERTO', 'AUTORIZADO', 'RECHAZO_ARCA_CONFIRMADO', 'INCONSISTENTE', 'ERROR_PREVALIDACION');

-- CreateEnum
CREATE TYPE "TipoAccionFiscal" AS ENUM ('SOLICITUD_INICIAL', 'NUEVO_INTENTO', 'VERIFICACION', 'RECUPERACION', 'REPROCESO', 'RESOLUCION_SUPERVISADA');

-- CreateEnum
CREATE TYPE "TipoEventoIntentoFiscal" AS ENUM ('RESPUESTA_TARDIA', 'VERIFICACION', 'RECUPERACION', 'OBSERVACION');

-- CreateEnum
CREATE TYPE "TipoLoteFiscal" AS ENUM ('VERIFICACION_MASIVA', 'SOLICITUD_MASIVA', 'REPROCESO_MASIVO');

-- CreateEnum
CREATE TYPE "EstadoLoteFiscal" AS ENUM ('PENDIENTE', 'PROCESANDO', 'FINALIZADO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "EstadoItemLoteFiscal" AS ENUM ('PENDIENTE', 'PROCESANDO', 'AUTORIZADO', 'RECHAZADO', 'POR_VERIFICAR', 'OMITIDO', 'CANCELADO');

-- DropIndex
DROP INDEX "FacturaElectronica_TenantId_PuntoVenta_CbteTipo_CbteNumero_key";

-- AlterTable
ALTER TABLE "FacturaElectronica" ADD COLUMN     "CbteFch" DATE,
ADD COLUMN     "CuitEmisor" VARCHAR(13),
ADD COLUMN     "EntornoProduccion" BOOLEAN,
ADD COLUMN     "EstadoTecnico" "EstadoTecnicoFiscal" NOT NULL DEFAULT 'HISTORICO_SIN_EVIDENCIA',
ADD COLUMN     "FechaAutorizacionArca" TIMESTAMP(3),
ADD COLUMN     "IntentoVigenteId" BIGINT,
ALTER COLUMN "CbteNumero" DROP NOT NULL;

-- CreateTable
CREATE TABLE "SerieFiscal" (
    "Id" BIGSERIAL NOT NULL,
    "CuitEmisor" VARCHAR(13) NOT NULL,
    "EntornoProduccion" BOOLEAN NOT NULL,
    "PuntoVenta" INTEGER NOT NULL,
    "CbteTipo" INTEGER NOT NULL,
    "LeaseOwner" VARCHAR(64),
    "FenceToken" BIGINT NOT NULL DEFAULT 0,
    "LeaseExpiraEn" TIMESTAMP(3),
    "ReservaActivaIntentoId" BIGINT,
    "UltimoCbteAutorizado" INTEGER,
    "UltimaFechaCbte" DATE,
    "FechaCreacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "FechaActualizacion" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SerieFiscal_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "IntentoFacturaElectronica" (
    "Id" BIGSERIAL NOT NULL,
    "IntentoId" UUID NOT NULL DEFAULT gen_random_uuid(),
    "TenantId" BIGINT NOT NULL,
    "ComprobanteId" BIGINT NOT NULL,
    "FacturaElectronicaId" BIGINT,
    "SerieFiscalId" BIGINT,
    "IntentoNumero" INTEGER NOT NULL,
    "TipoAccion" "TipoAccionFiscal" NOT NULL,
    "EstadoIntento" "EstadoIntentoFiscal" NOT NULL,
    "FenceTokenUsado" BIGINT,
    "CuitEmisor" VARCHAR(13),
    "EntornoProduccion" BOOLEAN,
    "PuntoVenta" INTEGER,
    "CbteTipo" INTEGER,
    "CbteNumero" INTEGER,
    "CbteFch" DATE,
    "PayloadNormalizado" JSONB NOT NULL,
    "Resultado" VARCHAR(5),
    "CodigosError" VARCHAR(500),
    "Mensaje" TEXT,
    "Evidencia" JSONB,
    "Motivo" VARCHAR(500),
    "UsuarioId" BIGINT,
    "ProcesoOrigen" VARCHAR(50) NOT NULL,
    "LoteId" BIGINT,
    "CreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "UpdatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntentoFacturaElectronica_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "EventoIntentoFiscal" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "IntentoId" BIGINT NOT NULL,
    "Tipo" "TipoEventoIntentoFiscal" NOT NULL,
    "FenceTokenUsado" BIGINT,
    "Resultado" VARCHAR(20),
    "Mensaje" TEXT,
    "Evidencia" JSONB,
    "UsuarioId" BIGINT,
    "CreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventoIntentoFiscal_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "LoteAutorizacionFiscal" (
    "Id" BIGSERIAL NOT NULL,
    "TenantId" BIGINT NOT NULL,
    "UsuarioIniciadorId" BIGINT,
    "TipoAccion" "TipoLoteFiscal" NOT NULL,
    "EstadoGeneral" "EstadoLoteFiscal" NOT NULL DEFAULT 'PENDIENTE',
    "TotalSeleccionados" INTEGER NOT NULL DEFAULT 0,
    "CantidadElegibles" INTEGER NOT NULL DEFAULT 0,
    "CantidadExcluidos" INTEGER NOT NULL DEFAULT 0,
    "CantidadProcesada" INTEGER NOT NULL DEFAULT 0,
    "Autorizados" INTEGER NOT NULL DEFAULT 0,
    "Rechazados" INTEGER NOT NULL DEFAULT 0,
    "PorVerificar" INTEGER NOT NULL DEFAULT 0,
    "Omitidos" INTEGER NOT NULL DEFAULT 0,
    "Pendientes" INTEGER NOT NULL DEFAULT 0,
    "LeaseOwner" VARCHAR(64),
    "LeaseExpiraEn" TIMESTAMP(3),
    "FechaCreacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "FechaFinalizacion" TIMESTAMP(3),
    "FechaActualizacion" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoteAutorizacionFiscal_pkey" PRIMARY KEY ("Id")
);

-- CreateTable
CREATE TABLE "LoteAutorizacionFiscalItem" (
    "Id" BIGSERIAL NOT NULL,
    "LoteId" BIGINT NOT NULL,
    "ComprobanteId" BIGINT NOT NULL,
    "Orden" INTEGER NOT NULL,
    "Estado" "EstadoItemLoteFiscal" NOT NULL DEFAULT 'PENDIENTE',
    "Motivo" VARCHAR(500),
    "IntentoId" BIGINT,
    "FechaProcesado" TIMESTAMP(3),

    CONSTRAINT "LoteAutorizacionFiscalItem_pkey" PRIMARY KEY ("Id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SerieFiscal_ReservaActivaIntentoId_key" ON "SerieFiscal"("ReservaActivaIntentoId");

-- CreateIndex
CREATE UNIQUE INDEX "SerieFiscal_CuitEmisor_EntornoProduccion_PuntoVenta_CbteTip_key" ON "SerieFiscal"("CuitEmisor", "EntornoProduccion", "PuntoVenta", "CbteTipo");

-- CreateIndex
CREATE UNIQUE INDEX "IntentoFacturaElectronica_IntentoId_key" ON "IntentoFacturaElectronica"("IntentoId");

-- CreateIndex
CREATE INDEX "IntentoFacturaElectronica_TenantId_ComprobanteId_idx" ON "IntentoFacturaElectronica"("TenantId", "ComprobanteId");

-- CreateIndex
CREATE INDEX "IntentoFacturaElectronica_FacturaElectronicaId_idx" ON "IntentoFacturaElectronica"("FacturaElectronicaId");

-- CreateIndex
CREATE INDEX "IntentoFacturaElectronica_SerieFiscalId_EstadoIntento_idx" ON "IntentoFacturaElectronica"("SerieFiscalId", "EstadoIntento");

-- CreateIndex
CREATE INDEX "IntentoFacturaElectronica_CuitEmisor_EntornoProduccion_Punt_idx" ON "IntentoFacturaElectronica"("CuitEmisor", "EntornoProduccion", "PuntoVenta", "CbteTipo", "CbteNumero");

-- CreateIndex
CREATE INDEX "IntentoFacturaElectronica_LoteId_idx" ON "IntentoFacturaElectronica"("LoteId");

-- CreateIndex
CREATE INDEX "IntentoFacturaElectronica_TenantId_EstadoIntento_idx" ON "IntentoFacturaElectronica"("TenantId", "EstadoIntento");

-- CreateIndex
CREATE UNIQUE INDEX "IntentoFacturaElectronica_ComprobanteId_IntentoNumero_key" ON "IntentoFacturaElectronica"("ComprobanteId", "IntentoNumero");

-- CreateIndex
CREATE INDEX "EventoIntentoFiscal_IntentoId_CreatedAt_idx" ON "EventoIntentoFiscal"("IntentoId", "CreatedAt");

-- CreateIndex
CREATE INDEX "EventoIntentoFiscal_TenantId_Tipo_idx" ON "EventoIntentoFiscal"("TenantId", "Tipo");

-- CreateIndex
CREATE INDEX "LoteAutorizacionFiscal_TenantId_FechaCreacion_idx" ON "LoteAutorizacionFiscal"("TenantId", "FechaCreacion");

-- CreateIndex
CREATE INDEX "LoteAutorizacionFiscal_TenantId_EstadoGeneral_idx" ON "LoteAutorizacionFiscal"("TenantId", "EstadoGeneral");

-- CreateIndex
CREATE INDEX "LoteAutorizacionFiscalItem_LoteId_Estado_Orden_idx" ON "LoteAutorizacionFiscalItem"("LoteId", "Estado", "Orden");

-- CreateIndex
CREATE INDEX "LoteAutorizacionFiscalItem_ComprobanteId_idx" ON "LoteAutorizacionFiscalItem"("ComprobanteId");

-- CreateIndex
CREATE UNIQUE INDEX "LoteAutorizacionFiscalItem_LoteId_ComprobanteId_key" ON "LoteAutorizacionFiscalItem"("LoteId", "ComprobanteId");

-- CreateIndex
CREATE UNIQUE INDEX "FacturaElectronica_IntentoVigenteId_key" ON "FacturaElectronica"("IntentoVigenteId");

-- CreateIndex
CREATE INDEX "FacturaElectronica_TenantId_PuntoVenta_CbteTipo_CbteNumero_idx" ON "FacturaElectronica"("TenantId", "PuntoVenta", "CbteTipo", "CbteNumero");

-- CreateIndex
CREATE INDEX "FacturaElectronica_TenantId_EstadoTecnico_idx" ON "FacturaElectronica"("TenantId", "EstadoTecnico");

-- AddForeignKey
ALTER TABLE "FacturaElectronica" ADD CONSTRAINT "FacturaElectronica_IntentoVigenteId_fkey" FOREIGN KEY ("IntentoVigenteId") REFERENCES "IntentoFacturaElectronica"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SerieFiscal" ADD CONSTRAINT "SerieFiscal_ReservaActivaIntentoId_fkey" FOREIGN KEY ("ReservaActivaIntentoId") REFERENCES "IntentoFacturaElectronica"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoFacturaElectronica" ADD CONSTRAINT "IntentoFacturaElectronica_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoFacturaElectronica" ADD CONSTRAINT "IntentoFacturaElectronica_ComprobanteId_fkey" FOREIGN KEY ("ComprobanteId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoFacturaElectronica" ADD CONSTRAINT "IntentoFacturaElectronica_FacturaElectronicaId_fkey" FOREIGN KEY ("FacturaElectronicaId") REFERENCES "FacturaElectronica"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoFacturaElectronica" ADD CONSTRAINT "IntentoFacturaElectronica_SerieFiscalId_fkey" FOREIGN KEY ("SerieFiscalId") REFERENCES "SerieFiscal"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoFacturaElectronica" ADD CONSTRAINT "IntentoFacturaElectronica_UsuarioId_fkey" FOREIGN KEY ("UsuarioId") REFERENCES "Usuario"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoFacturaElectronica" ADD CONSTRAINT "IntentoFacturaElectronica_LoteId_fkey" FOREIGN KEY ("LoteId") REFERENCES "LoteAutorizacionFiscal"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventoIntentoFiscal" ADD CONSTRAINT "EventoIntentoFiscal_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventoIntentoFiscal" ADD CONSTRAINT "EventoIntentoFiscal_IntentoId_fkey" FOREIGN KEY ("IntentoId") REFERENCES "IntentoFacturaElectronica"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventoIntentoFiscal" ADD CONSTRAINT "EventoIntentoFiscal_UsuarioId_fkey" FOREIGN KEY ("UsuarioId") REFERENCES "Usuario"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoteAutorizacionFiscal" ADD CONSTRAINT "LoteAutorizacionFiscal_TenantId_fkey" FOREIGN KEY ("TenantId") REFERENCES "Tenant"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoteAutorizacionFiscal" ADD CONSTRAINT "LoteAutorizacionFiscal_UsuarioIniciadorId_fkey" FOREIGN KEY ("UsuarioIniciadorId") REFERENCES "Usuario"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoteAutorizacionFiscalItem" ADD CONSTRAINT "LoteAutorizacionFiscalItem_LoteId_fkey" FOREIGN KEY ("LoteId") REFERENCES "LoteAutorizacionFiscal"("Id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoteAutorizacionFiscalItem" ADD CONSTRAINT "LoteAutorizacionFiscalItem_ComprobanteId_fkey" FOREIGN KEY ("ComprobanteId") REFERENCES "Comprobante"("Id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoteAutorizacionFiscalItem" ADD CONSTRAINT "LoteAutorizacionFiscalItem_IntentoId_fkey" FOREIGN KEY ("IntentoId") REFERENCES "IntentoFacturaElectronica"("Id") ON DELETE SET NULL ON UPDATE CASCADE;

-- =============================================================================
-- BACKFILL de EstadoTecnico (§11). Idempotente: sólo toca filas sin intento vigente (las que
-- creó el flujo nuevo ya traen su subestado) y el resultado depende sólo de datos de la
-- propia fila, así que correrlo de nuevo da lo mismo.
--   AUTORIZADO con CAE                           -> AUTORIZADO
--   PENDIENTE con número (> 0)                   -> RESULTADO_INCIERTO
--   RECHAZADO con Resultado = 'R' real de ARCA   -> RECHAZO_ARCA_CONFIRMADO
--   RECHAZADO sintético (sin Resultado ni ResponseXml, DocTipo 99, número = máx + 1 y no 0)
--                                                -> HISTORICO_SIN_EVIDENCIA
--   PENDIENTE sin número                         -> HISTORICO_SIN_EVIDENCIA
--   el resto de RECHAZADO (sin 'R' explícito), AUTORIZADO sin CAE y cualquier estado
--   desconocido                                  -> HISTORICO_SIN_EVIDENCIA (conservador:
--   nunca se afirma un rechazo de ARCA que no tiene respuesta guardada, y no entra solo a un lote).
-- =============================================================================
UPDATE "FacturaElectronica"
SET "EstadoTecnico" = (
  CASE
    WHEN "Estado" = 'AUTORIZADO' AND "CAE" IS NOT NULL
      THEN 'AUTORIZADO'
    WHEN "Estado" = 'PENDIENTE' AND "CbteNumero" IS NOT NULL AND "CbteNumero" > 0
      THEN 'RESULTADO_INCIERTO'
    WHEN "Estado" = 'RECHAZADO' AND "Resultado" = 'R'
      THEN 'RECHAZO_ARCA_CONFIRMADO'
    -- Sintético: "Resultado" IS NULL AND "ResponseXml" IS NULL AND "DocTipo" = 99 (cae en el ELSE).
    ELSE 'HISTORICO_SIN_EVIDENCIA'
  END
)::"EstadoTecnicoFiscal"
WHERE "IntentoVigenteId" IS NULL;

-- =============================================================================
-- CHECKs de integridad que completan los índices parciales (Prisma no los modela).
-- =============================================================================

-- Una FE tiene identidad fiscal completa o no la tiene (CUIT y entorno van juntos).
ALTER TABLE "FacturaElectronica" ADD CONSTRAINT "FacturaElectronica_identidad_completa_check"
  CHECK (("CuitEmisor" IS NULL) = ("EntornoProduccion" IS NULL));

-- Una FE autorizada siempre conserva su número (el único parcial se apoya en eso).
ALTER TABLE "FacturaElectronica" ADD CONSTRAINT "FacturaElectronica_autorizada_numero_check"
  CHECK ("Estado" <> 'AUTORIZADO' OR "CbteNumero" IS NOT NULL);

-- Un intento con dueño vivo siempre trae la identidad completa: sin eso el único parcial
-- no compararía nada (en un índice único los NULL nunca chocan).
ALTER TABLE "IntentoFacturaElectronica" ADD CONSTRAINT "IntentoFacturaElectronica_dueno_vivo_identidad_check"
  CHECK (
    "EstadoIntento" NOT IN ('SOLICITANDO', 'RESULTADO_INCIERTO', 'AUTORIZADO', 'INCONSISTENTE')
    OR (
      "CuitEmisor" IS NOT NULL
      AND "EntornoProduccion" IS NOT NULL
      AND "PuntoVenta" IS NOT NULL
      AND "CbteTipo" IS NOT NULL
      AND "CbteNumero" IS NOT NULL
    )
  );

-- =============================================================================
-- ÍNDICES ÚNICOS PARCIALES (fuera de Prisma)
-- =============================================================================

-- Dueño vivo único por número en la serie real: la base misma impide dos intentos
-- SOLICITANDO / RESULTADO_INCIERTO / AUTORIZADO / INCONSISTENTE sobre el mismo número.
-- Un rechazo confirmado o un error de prevalidación libera el número.
CREATE UNIQUE INDEX "IntentoFacturaElectronica_dueno_vivo_key"
  ON "IntentoFacturaElectronica"("CuitEmisor", "EntornoProduccion", "PuntoVenta", "CbteTipo", "CbteNumero")
  WHERE "EstadoIntento" IN ('SOLICITANDO', 'RESULTADO_INCIERTO', 'AUTORIZADO', 'INCONSISTENTE');

-- FE autorizadas con identidad real: únicas por (CUIT, entorno, PV, tipo, número), sin TenantId
-- (dos comercios con el mismo CUIT comparten la secuencia de ARCA, FIS-D08).
CREATE UNIQUE INDEX "FacturaElectronica_autorizada_identidad_key"
  ON "FacturaElectronica"("CuitEmisor", "EntornoProduccion", "PuntoVenta", "CbteTipo", "CbteNumero")
  WHERE "Estado" = 'AUTORIZADO' AND "CuitEmisor" IS NOT NULL;

-- FE autorizadas históricas (sin CUIT ni entorno guardados): únicas por (TenantId, PV, tipo, número),
-- como el único viejo, pero sólo para las autorizadas.
CREATE UNIQUE INDEX "FacturaElectronica_autorizada_historica_key"
  ON "FacturaElectronica"("TenantId", "PuntoVenta", "CbteTipo", "CbteNumero")
  WHERE "Estado" = 'AUTORIZADO' AND "CuitEmisor" IS NULL;

-- =============================================================================
-- Índices parciales: cómo se protegen
-- Los tres índices de arriba y los CHECKs no están en schema.prisma (Prisma no soporta `WHERE` en
-- índices). Prisma 6.19.3 los ignora al comparar: `prisma migrate diff` contra una base que los
-- tiene (y contra el replay de las migraciones) devuelve "empty migration", así que `migrate dev`
-- no intenta borrarlos ni recrearlos. Si una migración futura generada trae un `DROP INDEX` de
-- alguno de los tres nombres, hay que sacarlo a mano. `migrate reset` los recrea (están en este SQL).
-- =============================================================================
