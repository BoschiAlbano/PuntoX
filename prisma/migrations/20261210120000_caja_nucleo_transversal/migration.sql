-- Caja: núcleo transversal (SPEC-CAJA-001 / T03). Migración aditiva.
--
-- 1) PREFLIGHT: aborta (sin corregir nada) si hay cajas abiertas que no se pueden
--    interpretar o que rompen la regla "una caja abierta por sucursal / por usuario
--    en cada sucursal". Caja abierta = FechaCierre y UsuarioCierreId nulos, no eliminada.
-- 2) Cambios de esquema generados con `prisma migrate diff` (enums, columnas, índices, FK).
-- 3) CHECKs del arqueo y del cierre excepcional (todos admiten NULL para cajas históricas).
--
-- Las cajas existentes quedan en TURNO_UNICO por el default. No hay backfill de autor
-- de gastos ni de arqueo. La unicidad de caja abierta se garantiza con locks de
-- Postgres en el servicio, no con índices únicos parciales.

-- PREFLIGHT
DO $$
DECLARE
  v_sin_sucursal  BIGINT;
  v_por_sucursal  BIGINT;
  v_por_usuario   BIGINT;
BEGIN
  -- Cajas abiertas sin sucursal: no se infiere la sucursal, se resuelve a mano.
  SELECT COUNT(*) INTO v_sin_sucursal
  FROM "Caja"
  WHERE "FechaCierre" IS NULL
    AND "UsuarioCierreId" IS NULL
    AND "EstaEliminado" = false
    AND "SucursalId" IS NULL;

  IF v_sin_sucursal > 0 THEN
    RAISE EXCEPTION 'PREFLIGHT caja: hay % caja(s) abierta(s) sin SucursalId. Resolvelas manualmente antes de migrar.', v_sin_sucursal;
  END IF;

  -- Más de una caja abierta en la misma (TenantId, SucursalId).
  SELECT COUNT(*) INTO v_por_sucursal
  FROM (
    SELECT "TenantId", "SucursalId"
    FROM "Caja"
    WHERE "FechaCierre" IS NULL
      AND "UsuarioCierreId" IS NULL
      AND "EstaEliminado" = false
    GROUP BY "TenantId", "SucursalId"
    HAVING COUNT(*) > 1
  ) d;

  IF v_por_sucursal > 0 THEN
    RAISE EXCEPTION 'PREFLIGHT caja: hay % sucursal(es) con más de una caja abierta. Cerrá las duplicadas manualmente antes de migrar.', v_por_sucursal;
  END IF;

  -- Más de una caja abierta del mismo usuario en la misma (TenantId, SucursalId) (CAJA-4).
  SELECT COUNT(*) INTO v_por_usuario
  FROM (
    SELECT "TenantId", "SucursalId", "UsuarioAperturaId"
    FROM "Caja"
    WHERE "FechaCierre" IS NULL
      AND "UsuarioCierreId" IS NULL
      AND "EstaEliminado" = false
    GROUP BY "TenantId", "SucursalId", "UsuarioAperturaId"
    HAVING COUNT(*) > 1
  ) d;

  IF v_por_usuario > 0 THEN
    RAISE EXCEPTION 'PREFLIGHT caja: hay % usuario(s) con más de una caja abierta en la misma sucursal (CAJA-4). Cerrá las duplicadas manualmente antes de migrar.', v_por_usuario;
  END IF;
END
$$;

-- CreateEnum
CREATE TYPE "ModalidadCaja" AS ENUM ('TURNO_UNICO', 'COMPARTIDA', 'POR_USUARIO');

-- CreateEnum
CREATE TYPE "TipoCierreCaja" AS ENUM ('ORDINARIO', 'EXCEPCIONAL');

-- AlterTable
ALTER TABLE "Sucursal" ADD COLUMN     "ModalidadCaja" "ModalidadCaja";

-- AlterTable
ALTER TABLE "Caja" ADD COLUMN     "DiferenciaCierre" DECIMAL(18,2),
ADD COLUMN     "EfectivoEsperadoCierre" DECIMAL(18,2),
ADD COLUMN     "ModalidadCaja" "ModalidadCaja" NOT NULL DEFAULT 'TURNO_UNICO',
ADD COLUMN     "MotivoCierreExcepcional" VARCHAR(500),
ADD COLUMN     "MotivoDiferencia" VARCHAR(500),
ADD COLUMN     "ResumenFinancieroCierre" JSONB,
ADD COLUMN     "TipoCierre" "TipoCierreCaja",
ADD COLUMN     "VersionResumenCierre" INTEGER;

-- AlterTable
ALTER TABLE "Configuracion" ADD COLUMN     "ModalidadCajaPredeterminada" "ModalidadCaja" NOT NULL DEFAULT 'TURNO_UNICO';

-- AlterTable
ALTER TABLE "Gasto" ADD COLUMN     "UsuarioId" BIGINT;

-- CreateIndex
CREATE INDEX "Caja_TenantId_UsuarioAperturaId_FechaCierre_idx" ON "Caja"("TenantId", "UsuarioAperturaId", "FechaCierre");

-- CreateIndex
CREATE INDEX "Caja_TenantId_SucursalId_FechaCierre_idx" ON "Caja"("TenantId", "SucursalId", "FechaCierre");

-- CreateIndex
CREATE INDEX "Gasto_TenantId_CajaId_UsuarioId_idx" ON "Gasto"("TenantId", "CajaId", "UsuarioId");

-- AddForeignKey
ALTER TABLE "Gasto" ADD CONSTRAINT "Gasto_UsuarioId_fkey" FOREIGN KEY ("UsuarioId") REFERENCES "Usuario"("Id") ON DELETE SET NULL ON UPDATE CASCADE;


-- CHECK: la diferencia es contado menos esperado cuando los tres datos están informados.
ALTER TABLE "Caja" ADD CONSTRAINT "Caja_DiferenciaCierre_consistente_check"
  CHECK (
    "DiferenciaCierre" IS NULL
    OR "EfectivoEsperadoCierre" IS NULL
    OR "MontoCierre" IS NULL
    OR "DiferenciaCierre" = "MontoCierre" - "EfectivoEsperadoCierre"
  );

-- CHECK: una diferencia distinta de cero exige motivo no vacío.
ALTER TABLE "Caja" ADD CONSTRAINT "Caja_MotivoDiferencia_requerido_check"
  CHECK (
    "DiferenciaCierre" IS NULL
    OR "DiferenciaCierre" = 0
    OR ("MotivoDiferencia" IS NOT NULL AND btrim("MotivoDiferencia") <> '')
  );

-- CHECK: el cierre excepcional exige motivo no vacío.
ALTER TABLE "Caja" ADD CONSTRAINT "Caja_MotivoCierreExcepcional_requerido_check"
  CHECK (
    "TipoCierre" IS DISTINCT FROM 'EXCEPCIONAL'
    OR ("MotivoCierreExcepcional" IS NOT NULL AND btrim("MotivoCierreExcepcional") <> '')
  );
