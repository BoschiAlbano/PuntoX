/**
 * Validación y guardado de las líneas de pago (SPEC-PAGO-001 PD7). Todos los
 * flujos que registran un pago pasan por acá, dentro de su transacción.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { createError } from "@/lib/errors/types";
import { assertReferenciasFinancieras } from "@/lib/tenant/pertenencia";
import {
  REGLAS_PAGO,
  mediosHabilitados,
  problemasDeLinea,
  textoMedio,
  type LineaPago,
  type OperacionPago,
} from "./medios";

type DbValidar = Pick<
  Prisma.TransactionClient,
  "configuracion" | "tarjeta" | "plataformaPago" | "cheque"
>;
type DbGuardar = Pick<Prisma.TransactionClient, "formaPago" | "formaPago_Tarjeta">;

/** Una línea ya validada: lleva el nombre de la plataforma que se guarda con el pago. */
export interface LineaPagoValidada extends LineaPago {
  plataformaNombre?: string;
}

interface OpcionesValidacion {
  tenantId: bigint;
  operacion: OperacionPago;
  /** Medios que valen aunque estén deshabilitados, porque el dinero ya se movió (PD9). */
  mediosPermitidos?: readonly number[];
  /**
   * Al editar, los pagos que ya tenía: se pueden conservar con su medio, su tarjeta y
   * su plataforma (con el nombre de entonces) aunque hoy estén deshabilitados, y sin
   * crédito o débito si no lo tenían.
   */
  anteriores?: readonly LineaPagoValidada[];
}

const idsDe = (valores: (number | null | undefined)[]): bigint[] =>
  [...new Set(valores.filter((v): v is number => v != null))].map((v) => BigInt(v));

/**
 * Controla las líneas antes de la primera escritura: reglas de la operación,
 * medios habilitados y que la tarjeta, la plataforma y el cheque sean del comercio.
 * Lanza 400. Una referencia ajena y una desactivada dan el mismo mensaje.
 */
export async function validarLineasDePago(
  db: DbValidar,
  lineas: readonly LineaPago[],
  { tenantId, operacion, mediosPermitidos = [], anteriores = [] }: OpcionesValidacion,
): Promise<LineaPagoValidada[]> {
  if (lineas.length === 0) return [];

  // Cuántas líneas con tarjeta pueden seguir sin crédito o débito
  let sinSubtipo = anteriores.filter(
    (l) => l.tipoPago === TIPO_PAGO.TARJETA && !l.tipoTarjeta,
  ).length;
  for (const linea of lineas) {
    const conserva = linea.tipoPago === TIPO_PAGO.TARJETA && !linea.tipoTarjeta && sinSubtipo > 0;
    if (conserva) sinSubtipo--;
    const exigirSubtipo = !conserva;
    const [problema] = problemasDeLinea(linea, operacion, { exigirSubtipo });
    if (problema) throw createError.validation(problema.mensaje);
  }

  const activas = { TenantId: tenantId, EstaEliminado: false };

  if (!REGLAS_PAGO[operacion].aceptaDeshabilitado) {
    const config = await db.configuracion.findFirst({
      where: activas,
      orderBy: { Id: "desc" },
      select: { MediosPagoHabilitados: true },
    });
    const validos = [...mediosHabilitados(config?.MediosPagoHabilitados), ...mediosPermitidos, ...anteriores.map((l) => l.tipoPago)];
    const rechazada = lineas.find((l) => !validos.includes(l.tipoPago));
    if (rechazada) {
      throw createError.validation(
        `${textoMedio(rechazada.tipoPago)} no está habilitado en este comercio`,
      );
    }
  }

  const tarjetasAnteriores = anteriores.map((l) => l.tarjetaId);
  const tarjetaIds = idsDe(
    lineas.map((l) => l.tarjetaId).filter((id) => !tarjetasAnteriores.includes(id)),
  );
  if (tarjetaIds.length > 0) {
    const propias = await db.tarjeta.count({ where: { ...activas, Id: { in: tarjetaIds } } });
    if (propias !== tarjetaIds.length) throw createError.validation("Tarjeta no válida para este comercio");
  }

  const chequeIds = lineas.map((l) => l.chequeId);
  if (idsDe(chequeIds).length > 0) await assertReferenciasFinancieras(tenantId, { chequeIds }, db);

  const nombres = new Map<number, string>();
  for (const { plataformaPagoId, plataformaNombre } of anteriores) {
    if (plataformaPagoId != null && plataformaNombre) nombres.set(plataformaPagoId, plataformaNombre);
  }
  const plataformaIds = idsDe(lineas.map((l) => l.plataformaPagoId)).filter(
    (id) => !nombres.has(Number(id)),
  );
  if (plataformaIds.length > 0) {
    const plataformas = await db.plataformaPago.findMany({
      where: { ...activas, Id: { in: plataformaIds } },
      select: { Id: true, Nombre: true },
    });
    for (const p of plataformas) nombres.set(Number(p.Id), p.Nombre);
  }
  return lineas.map((linea) => {
    if (linea.plataformaPagoId == null) return linea;
    const plataformaNombre = nombres.get(linea.plataformaPagoId);
    if (!plataformaNombre) throw createError.validation("Plataforma no válida para este comercio");
    return { ...linea, plataformaNombre };
  });
}

/** Lo que se lee del detalle de la tarjeta. Nunca el número: hay pagos viejos que podrían tenerlo. */
export const DETALLE_TARJETA = {
  select: {
    TarjetaId: true,
    CuponPago: true,
    CantidadCuotas: true,
    Tarjeta: { select: { Descripcion: true } },
  },
} as const;

/** Columnas de `FormaPago` de una línea. El crédito o débito y la plataforma, solo si los tiene. */
export function datosFormaPago(linea: LineaPagoValidada, tenantId: bigint) {
  return {
    TenantId: tenantId,
    TipoPago: linea.tipoPago,
    Monto: linea.monto,
    EstaEliminado: false,
    ...(linea.tipoTarjeta ? { TipoTarjeta: linea.tipoTarjeta } : {}),
    ...(linea.plataformaPagoId != null && linea.plataformaNombre
      ? {
          PlataformaPagoId: BigInt(linea.plataformaPagoId),
          PlataformaNombre: linea.plataformaNombre,
        }
      : {}),
  };
}

/**
 * Guarda una línea: un `FormaPago` por línea, sin juntar las del mismo medio. El
 * detalle de la tarjeta se crea solo si hay algo que guardar (PD3); el número de
 * tarjeta no se guarda nunca.
 */
export async function guardarLineaDePago(
  tx: DbGuardar,
  linea: LineaPagoValidada,
  destino: { tenantId: bigint } & ({ comprobanteId: bigint } | { gastoId: bigint }),
): Promise<{ Id: bigint }> {
  const formaPago = await tx.formaPago.create({
    data: {
      ...datosFormaPago(linea, destino.tenantId),
      ...("comprobanteId" in destino
        ? { ComprobanteId: destino.comprobanteId }
        : { GastoId: destino.gastoId }),
    },
  });

  const tieneDetalle = linea.tarjetaId != null || !!linea.cuponPago || linea.cantidadCuotas != null;
  if (linea.tipoPago === TIPO_PAGO.TARJETA && tieneDetalle) {
    await tx.formaPago_Tarjeta.create({
      data: {
        Id: formaPago.Id,
        TarjetaId: linea.tarjetaId != null ? BigInt(linea.tarjetaId) : null,
        CuponPago: linea.cuponPago || null,
        CantidadCuotas: linea.cantidadCuotas ?? null,
      },
    });
  }
  return formaPago;
}
