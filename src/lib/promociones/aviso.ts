/**
 * Aviso de una promoción a los seguidores: su comunicado `PROMOCION` (SPEC-PROV-013: D11, PD12).
 *
 * `sincronizarAviso()` corre en la transacción que guarda la promoción; `completarAviso()`
 * (`comunicados/aviso.ts`) va después de confirmarla y manda el que es para hoy. Uno enviado o
 * retirado no se toca más.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { comoAviso, SELECT_AVISO, type AvisoGuardado } from "@/lib/comunicados/aviso";
import {
  DIAS_MAX_PROGRAMAR,
  devolverABorradorEnTx,
  programarEnTx,
} from "@/lib/comunicados/comunicados";
import { createError } from "@/lib/errors/types";
import type { EstadoPromocion } from "@/lib/marketplace/promociones";
import { fechaArgentina, fechaDbAString, sumarDias } from "@/lib/utils/rangoFechas";
import { ARTICULOS_COMUNICADO_MAX } from "@/lib/validations/comunicados.schema";

type Tx = Prisma.TransactionClient;

/** Lo que el aviso cuenta de la promoción. */
export type PromocionAvisada = Pick<
  Prisma.PromocionProveedorGetPayload<object>,
  "Nombre" | "Tipo" | "FechaDesde" | "FechaHasta" | "Audiencia" | "AudienciaRefIds"
> & { Porcentaje: Prisma.Decimal | number | null; articuloIds: bigint[] };

/** El comunicado que le corresponde a la promoción. Enlaza hasta 20 artículos y dice el total. */
export function contenidoAviso(p: PromocionAvisada) {
  const total = p.articuloIds.length;
  const rebaja =
    p.Tipo === "PORCENTAJE"
      ? `${Number(p.Porcentaje).toLocaleString("es-AR")} %`
      : total === 1
        ? "Precio especial"
        : "Precios especiales";
  const [desde, hasta] = [p.FechaDesde, p.FechaHasta].map((f) => {
    const [, mes, dia] = fechaDbAString(f).split("-");
    return `${dia}/${mes}`;
  });
  const vigencia = desde === hasta ? `solo el ${desde}` : `del ${desde} al ${hasta}`;
  return {
    Tipo: "PROMOCION" as const,
    Titulo: p.Nombre,
    Mensaje: `${rebaja} en ${total} ${total === 1 ? "artículo" : "artículos"}, ${vigencia}.`,
    ArticuloIds: p.articuloIds.slice(0, ARTICULOS_COMUNICADO_MAX),
    Audiencia: p.Audiencia,
    AudienciaRefIds: p.AudienciaRefIds,
  };
}

type Contenido = Omit<ReturnType<typeof contenidoAviso>, "Tipo">;

/** Lo que cambió en la promoción, sin pisar lo que el proveedor editó a mano en Comunicados. */
function cambiosDeContenido(actual: Contenido, antes: Contenido, despues: Contenido) {
  const cambios: Partial<Contenido> = {};
  const texto = (v: unknown) => String(v);
  if (actual.Titulo === antes.Titulo) cambios.Titulo = despues.Titulo;
  if (actual.Mensaje === antes.Mensaje) cambios.Mensaje = despues.Mensaje;
  if (texto(actual.ArticuloIds) === texto(antes.ArticuloIds)) cambios.ArticuloIds = despues.ArticuloIds;
  // Van juntas: las referencias dependen de la audiencia
  if (
    actual.Audiencia === antes.Audiencia &&
    texto(actual.AudienciaRefIds) === texto(antes.AudienciaRefIds)
  ) {
    cambios.Audiencia = despues.Audiencia;
    cambios.AudienciaRefIds = despues.AudienciaRefIds;
  }
  return cambios;
}

/** 400 o 409 si el proveedor eligió un día en el que no se puede avisar. */
function controlarDia(dia: string, hasta: string, estado: EstadoPromocion, hoy: string): void {
  if (dia < hoy || dia > sumarDias(hoy, DIAS_MAX_PROGRAMAR)) {
    throw createError.validation(
      `El aviso tiene que salir entre hoy y ${DIAS_MAX_PROGRAMAR} días para adelante`,
    );
  }
  if (dia > hasta) {
    throw createError.validation("El aviso no puede salir después del último día de la promoción");
  }
  if (estado !== "PROGRAMADA" && estado !== "VIGENTE") {
    throw createError.conflict("Solo se puede avisar de una promoción programada o vigente");
  }
}

/**
 * Deja el aviso como corresponde después de guardar la promoción. Pide tener tomado el lock de
 * comunicados del proveedor (lo hace `enTransaccion`). Sin cupo ese día lanza 429 y se deshace todo.
 *
 * `avisarEl`: el día elegido; `null` para no avisar (el programado vuelve a borrador). Sin definir,
 * el programado sigue: se mueve si cambió el inicio y vuelve a borrador si la promoción termina antes.
 */
export async function sincronizarAviso(
  tx: Tx,
  p: {
    proveedorTenantId: bigint;
    usuarioId?: bigint;
    promocionId: bigint;
    comunicadoId: bigint | null;
    estado: EstadoPromocion;
    antes: PromocionAvisada;
    despues: PromocionAvisada;
    avisarEl?: string | null;
  },
  ahora: Date,
): Promise<AvisoGuardado | null> {
  const { proveedorTenantId: TenantId, avisarEl } = p;
  const hoy = fechaArgentina(ahora);
  const previo =
    p.comunicadoId === null
      ? null
      : await tx.comunicadoProveedor.findFirst({
          where: { Id: p.comunicadoId, TenantId },
          select: {
            ...SELECT_AVISO,
            Titulo: true,
            Mensaje: true,
            ArticuloIds: true,
            Audiencia: true,
            AudienciaRefIds: true,
          },
        });
  if (previo && (previo.Estado === "ENVIADO" || previo.Estado === "RETIRADO")) {
    return { ...comoAviso(previo), enviarAhora: false };
  }

  const diaActual = previo && comoAviso(previo).fecha;
  const [desdeAntes, desde, hasta] = [p.antes.FechaDesde, p.despues.FechaDesde, p.despues.FechaHasta].map(
    fechaDbAString,
  );
  let dia = diaActual;
  if (avisarEl !== undefined) {
    dia = avisarEl;
    if (dia !== null && dia !== diaActual) controlarDia(dia, hasta, p.estado, hoy);
  } else if (diaActual !== null && desde !== desdeAntes) {
    dia = desde;
  }
  // Un aviso posterior al último día anunciaría algo terminado
  if (dia !== null && dia > hasta) dia = null;

  let Id: bigint;
  if (previo) {
    Id = previo.Id;
    await tx.comunicadoProveedor.updateMany({
      where: { Id, TenantId },
      data: cambiosDeContenido(previo, contenidoAviso(p.antes), contenidoAviso(p.despues)),
    });
  } else {
    if (dia === null) return null;
    ({ Id } = await tx.comunicadoProveedor.create({
      data: { ...contenidoAviso(p.despues), TenantId, UsuarioCreadorId: p.usuarioId },
      select: { Id: true },
    }));
    await tx.promocionProveedor.update({
      where: { Id: p.promocionId, TenantId },
      data: { ComunicadoId: Id },
      select: { Id: true },
    });
  }

  if (dia !== diaActual) {
    if (dia === null) await devolverABorradorEnTx(tx, { Id, TenantId });
    else await programarEnTx(tx, { Id, TenantId }, dia, ahora);
  }
  return {
    comunicadoId: Number(Id),
    estado: dia === null ? "BORRADOR" : "PROGRAMADO",
    fecha: dia,
    enviarAhora: dia === hoy && dia !== diaActual,
  };
}
