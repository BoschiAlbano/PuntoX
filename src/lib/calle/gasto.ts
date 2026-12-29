/**
 * Gastos a rendir: nafta, peajes (SPEC-CALLE-003 D9, PQ4). Salen del efectivo que la persona tiene
 * en la mano, y se convierten en un gasto de la caja al recibir la rendición.
 */
import prisma from "@/DB/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { formatearPesos } from "@/lib/pedidos/numero";
import type { GastoCalleInput } from "@/lib/validations/calle.schema";
import type { ContextoCalle } from "./contexto";
import { conFoto } from "./foto";
import { unaSolaVez } from "./operacion";
import { bloquearRendicionAbierta, contenidoDe, leerContenido, loEsperado } from "./rendicion";

const vigentes = (tenantId: bigint) => ({ TenantId: tenantId, EstaEliminado: false });

/** Los conceptos de gasto del comercio, para elegir. */
export async function conceptosDeGasto(ctx: ContextoCalle) {
  const conceptos = await prisma.conceptoGastos.findMany({
    where: vigentes(ctx.tenantId),
    orderBy: { Descripcion: "asc" },
    select: { Id: true, Descripcion: true },
  });
  return conceptos.map((c) => ({ id: Number(c.Id), nombre: c.Descripcion }));
}

export async function registrarGastoCalle(
  ctx: ContextoCalle,
  input: GastoCalleInput,
  foto: File | null,
) {
  const { respuesta, repetida } = await conFoto(ctx.tenantId, foto, (fotoPath) =>
    prisma.$transaction(async (tx) => {
      await configurarTimeoutLocks(tx);
      const envio = {
        clave: input.clave,
        tipo: "GASTO",
        contenido: [input.conceptoId, input.monto, input.descripcion ?? null],
      };
      const hecho = await unaSolaVez(tx, ctx, envio, async () => {
        const concepto = await tx.conceptoGastos.count({
          where: { ...vigentes(ctx.tenantId), Id: BigInt(input.conceptoId) },
        });
        if (concepto === 0) throw createError.validation("Elegí un concepto de la lista");
        const abierta = await bloquearRendicionAbierta(tx, ctx);
        const tiene = abierta
          ? loEsperado(contenidoDe(await leerContenido(tx, abierta.id))).efectivo
          : 0;
        if (!abierta || input.monto > tiene) {
          throw createError.validation(
            `Tenés ${formatearPesos(Math.max(tiene, 0))} en efectivo. Si pusiste plata tuya, pedí en la oficina que carguen el gasto`,
            { motivo: "SIN_EFECTIVO" },
          );
        }
        const gasto = await tx.gastoCalle.create({
          data: {
            TenantId: ctx.tenantId,
            RendicionId: abierta.id,
            ConceptoId: BigInt(input.conceptoId),
            Monto: input.monto,
            Descripcion: input.descripcion ?? null,
            FotoPath: fotoPath,
          },
          select: { Id: true },
        });
        return { id: Number(gasto.Id), monto: input.monto };
      });
      return { ...hecho, fotoUsada: !hecho.repetida };
    }),
  );
  return { ...respuesta, repetida };
}
