import prisma from "@/DB/prisma";
import type { Prisma, ResultadoCambioPrecio } from "../../../prisma/generated/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { isConcurrencyError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";

/** Aplicación de un cambio de precios guardado, por lotes (SPEC-PREC-001, PD5). */

/** Renglones por lote. Puede pasarse un poco: un artículo nunca se parte. */
export const RENGLONES_POR_LOTE = 500;
const INTENTOS_POR_LOTE = 3;
const ESPERA_REINTENTO_MS = 200;
const OPCIONES_TRANSACCION = { maxWait: 10_000, timeout: 30_000 };

/** Compatible con `RenglonCambioPrecio<bigint>` de `cambioPrecio.ts`. */
export interface RenglonAEscribir {
  articuloId: bigint;
  /** `null` = el costo del artículo. */
  listaPrecioId: bigint | null;
  precioNuevo: number;
  porcentajeNuevo: number | null;
}

/** Totales acumulados del cambio, no solo de la última llamada. Cuentan artículos, no renglones. */
interface ResumenCambio {
  /** Con al menos un precio escrito. */
  articulosActualizados: number;
  /** Con algún precio que ya no era el anterior. */
  habiaCambiado: number;
  /** Con algún precio que no se pudo escribir. */
  omitidos: number;
}

export interface ResultadoAplicarCambio extends ResumenCambio {
  estado: "APLICADO" | "INCOMPLETO";
  /** `true` solo en la llamada que lo pasó a APLICADO: sirve para avisar una sola vez. */
  terminadoAhora: boolean;
}

interface ArticuloBloqueado {
  Id: bigint;
  PrecioCosto: Prisma.Decimal;
  EstaEliminado: boolean;
}

/**
 * Bloquea los artículos por Id ascendente en una sola sentencia, con el orden y
 * el modo de las compras (`crearCompra.ts`, 3b), y devuelve sus datos vigentes.
 */
export function bloquearArticulos(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  articuloIds: bigint[],
): Promise<ArticuloBloqueado[]> {
  const ids = [...new Set(articuloIds)];
  return tx.$queryRaw<ArticuloBloqueado[]>`
    SELECT "Id", "PrecioCosto", "EstaEliminado" FROM "Articulo"
    WHERE "Id" = ANY(${ids}::bigint[]) AND "TenantId" = ${tenantId}
    ORDER BY "Id" FOR NO KEY UPDATE`;
}

/**
 * Escribe renglones ya calculados con un UPDATE para los costos y otro para las
 * listas. No bloquea ni controla nada: antes hay que llamar a `bloquearArticulos`.
 */
export async function escribirRenglones(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  renglones: RenglonAEscribir[],
): Promise<void> {
  const costos = renglones.filter((r) => r.listaPrecioId === null);
  const listas = renglones.filter((r) => r.listaPrecioId !== null);

  if (costos.length > 0) {
    const ids = costos.map((r) => r.articuloId);
    const precios = costos.map((r) => r.precioNuevo.toFixed(2));
    await tx.$executeRaw`
      UPDATE "Articulo" AS a
      SET "PrecioCosto" = r."Precio"
      FROM unnest(${ids}::bigint[], ${precios}::text[]::numeric[]) AS r("ArticuloId", "Precio")
      WHERE a."Id" = r."ArticuloId" AND a."TenantId" = ${tenantId}`;
  }

  if (listas.length > 0) {
    const ids = listas.map((r) => r.articuloId);
    const listaIds = listas.map((r) => r.listaPrecioId!);
    const precios = listas.map((r) => r.precioNuevo.toFixed(2));
    // Vacío = sin porcentaje guardado: conserva el que tiene la lista.
    const porcentajes = listas.map((r) => r.porcentajeNuevo?.toFixed(2) ?? "");
    await tx.$executeRaw`
      UPDATE "PrecioLista" AS p
      SET "PrecioFinal" = r."Precio",
          "PorcentajeGanancia" = COALESCE(NULLIF(r."Porcentaje", '')::numeric, p."PorcentajeGanancia")
      FROM unnest(${ids}::bigint[], ${listaIds}::bigint[], ${precios}::text[]::numeric[], ${porcentajes}::text[])
        AS r("ArticuloId", "ListaPrecioId", "Precio", "Porcentaje")
      WHERE p."ArticuloId" = r."ArticuloId"
        AND p."ListaPrecioId" = r."ListaPrecioId"
        AND p."TenantId" = ${tenantId}`;
  }
}

const centavos = (importe: Prisma.Decimal) => Math.round(Number(importe) * 100);

async function resumir(
  db: Prisma.TransactionClient,
  tenantId: bigint,
  cambioId: bigint,
): Promise<ResumenCambio> {
  const [fila] = await db.$queryRaw<ResumenCambio[]>`
    SELECT
      (COUNT(DISTINCT "ArticuloId") FILTER (WHERE "Resultado" IN ('APLICADO', 'HABIA_CAMBIADO')))::int AS "articulosActualizados",
      (COUNT(DISTINCT "ArticuloId") FILTER (WHERE "Resultado" = 'HABIA_CAMBIADO'))::int AS "habiaCambiado",
      (COUNT(DISTINCT "ArticuloId") FILTER (WHERE "Resultado" = 'OMITIDO'))::int AS "omitidos"
    FROM "CambioPrecioDetalle"
    WHERE "CambioId" = ${cambioId} AND "TenantId" = ${tenantId}`;
  return fila;
}

/** Aplica un lote. Devuelve el resultado final, o `null` si puede quedar algo pendiente. */
async function aplicarLote(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  cambioId: bigint,
): Promise<ResultadoAplicarCambio | null> {
  await configurarTimeoutLocks(tx);

  const [cambio] = await tx.$queryRaw<
    { Estado: string; FechaInicioAplicacion: Date | null }[]
  >`
    SELECT "Estado"::text AS "Estado", "FechaInicioAplicacion" FROM "CambioPrecio"
    WHERE "Id" = ${cambioId} AND "TenantId" = ${tenantId}
    FOR UPDATE`;
  if (!cambio) throw createError.notFound("El cambio de precios no existe");
  if (cambio.Estado === "CANCELADO") {
    throw createError.conflict("El cambio de precios está cancelado");
  }
  if (cambio.Estado === "APLICADO") {
    return {
      estado: "APLICADO",
      terminadoAhora: false,
      ...(await resumir(tx, tenantId, cambioId)),
    };
  }

  // Corta por artículo, no por renglón: su costo y sus listas cambian juntos.
  const lote = await tx.$queryRaw<
    {
      Id: bigint;
      ArticuloId: bigint;
      ListaPrecioId: bigint | null;
      PrecioAnterior: Prisma.Decimal;
      PrecioNuevo: Prisma.Decimal;
      PorcentajeNuevo: Prisma.Decimal | null;
    }[]
  >`
    SELECT "Id", "ArticuloId", "ListaPrecioId", "PrecioAnterior", "PrecioNuevo", "PorcentajeNuevo"
    FROM "CambioPrecioDetalle"
    WHERE "CambioId" = ${cambioId} AND "TenantId" = ${tenantId} AND "AplicadoEn" IS NULL
      AND "ArticuloId" <= (
        SELECT MAX(t."ArticuloId") FROM (
          SELECT "ArticuloId" FROM "CambioPrecioDetalle"
          WHERE "CambioId" = ${cambioId} AND "TenantId" = ${tenantId} AND "AplicadoEn" IS NULL
          ORDER BY "ArticuloId" LIMIT ${RENGLONES_POR_LOTE}
        ) AS t
      )
    ORDER BY "ArticuloId", "Id"`;

  const ahora = new Date();

  if (lote.length > 0) {
    const articuloIds = [...new Set(lote.map((r) => r.ArticuloId))];
    const articulos = new Map(
      (await bloquearArticulos(tx, tenantId, articuloIds)).map((a) => [a.Id, a]),
    );

    // Se leen después del bloqueo y se bloquean, para comparar con lo vigente.
    const precios = new Map<string, Prisma.Decimal>();
    if (lote.some((r) => r.ListaPrecioId !== null)) {
      const filas = await tx.$queryRaw<
        { ArticuloId: bigint; ListaPrecioId: bigint; PrecioFinal: Prisma.Decimal }[]
      >`
        SELECT p."ArticuloId", p."ListaPrecioId", p."PrecioFinal"
        FROM "PrecioLista" AS p
        JOIN "ListaPrecio" AS l ON l."Id" = p."ListaPrecioId"
        WHERE p."ArticuloId" = ANY(${articuloIds}::bigint[])
          AND p."TenantId" = ${tenantId} AND l."TenantId" = ${tenantId}
          AND l."Activa" AND NOT l."EstaEliminado"
        ORDER BY p."ArticuloId", p."ListaPrecioId"
        FOR NO KEY UPDATE OF p`;
      for (const f of filas) {
        precios.set(`${f.ArticuloId}-${f.ListaPrecioId}`, f.PrecioFinal);
      }
    }

    const aEscribir: RenglonAEscribir[] = [];
    const porResultado = new Map<ResultadoCambioPrecio, bigint[]>();
    for (const r of lote) {
      const articulo = articulos.get(r.ArticuloId);
      const actual =
        !articulo || articulo.EstaEliminado
          ? undefined
          : r.ListaPrecioId === null
            ? articulo.PrecioCosto
            : precios.get(`${r.ArticuloId}-${r.ListaPrecioId}`);

      let resultado: ResultadoCambioPrecio = "OMITIDO";
      if (actual !== undefined) {
        resultado =
          centavos(actual) === centavos(r.PrecioAnterior) ? "APLICADO" : "HABIA_CAMBIADO";
        aEscribir.push({
          articuloId: r.ArticuloId,
          listaPrecioId: r.ListaPrecioId,
          precioNuevo: Number(r.PrecioNuevo),
          porcentajeNuevo: r.PorcentajeNuevo === null ? null : Number(r.PorcentajeNuevo),
        });
      }
      porResultado.set(resultado, [...(porResultado.get(resultado) ?? []), r.Id]);
    }

    await escribirRenglones(tx, tenantId, aEscribir);
    for (const [Resultado, ids] of porResultado) {
      await tx.cambioPrecioDetalle.updateMany({
        where: { Id: { in: ids }, CambioId: cambioId, TenantId: tenantId },
        data: { AplicadoEn: ahora, Resultado },
      });
    }
  }

  // Un lote incompleto se llevó todo lo pendiente: se cierra en la misma transacción.
  const terminado = lote.length < RENGLONES_POR_LOTE;
  const resumen = terminado ? await resumir(tx, tenantId, cambioId) : null;
  if (resumen || !cambio.FechaInicioAplicacion) {
    await tx.cambioPrecio.updateMany({
      where: { Id: cambioId, TenantId: tenantId },
      data: {
        ...(!cambio.FechaInicioAplicacion && { FechaInicioAplicacion: ahora }),
        ...(resumen && {
          Estado: "APLICADO" as const,
          FechaAplicacion: ahora,
          Omitidos: resumen.omitidos,
          HabiaCambiado: resumen.habiaCambiado,
        }),
      },
    });
  }
  return resumen && { estado: "APLICADO", terminadoAhora: true, ...resumen };
}

/** El lote es una sola transacción: si choca con otra operación, se repite entero. */
async function aplicarLoteConReintentos(tenantId: bigint, cambioId: bigint) {
  for (let intento = 1; ; intento++) {
    try {
      return await prisma.$transaction(
        (tx) => aplicarLote(tx, tenantId, cambioId),
        OPCIONES_TRANSACCION,
      );
    } catch (error) {
      if (intento >= INTENTOS_POR_LOTE || !isConcurrencyError(error)) throw error;
      await new Promise((listo) => setTimeout(listo, ESPERA_REINTENTO_MS * intento));
    }
  }
}

/**
 * Aplica un cambio programado hasta terminarlo o hasta que pase `hasta`. Corta
 * solo entre lotes (siempre hace al menos uno) y la próxima llamada sigue con lo
 * que falta. No mira `VigenteDesde`: eso lo decide quien llama.
 */
export async function aplicarCambio({
  tenantId,
  cambioId,
  hasta,
}: {
  tenantId: number | bigint;
  cambioId: number | bigint;
  hasta?: Date;
}): Promise<ResultadoAplicarCambio> {
  const tenant = BigInt(tenantId);
  const cambio = BigInt(cambioId);

  for (;;) {
    const final = await aplicarLoteConReintentos(tenant, cambio);
    if (final) return final;
    if (hasta && Date.now() >= hasta.getTime()) {
      return {
        estado: "INCOMPLETO",
        terminadoAhora: false,
        ...(await resumir(prisma, tenant, cambio)),
      };
    }
  }
}
