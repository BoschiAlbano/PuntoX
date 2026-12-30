/**
 * Las paradas del repartidor (SPEC-CALLE-003 D5, D6, PD5, PD11). Las reglas de la entrega son las
 * de la oficina (`marcarParada()`), con el modo de la calle: nunca usa una caja.
 */
import prisma from "@/DB/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import {
  marcarParadaEnTx,
  montoACobrarEnParada,
  OPCIONES_TX,
  prepararMarca,
} from "@/lib/entregas/parada";
import { createError } from "@/lib/errors/types";
import { avisarDiferenciaInformadaEnParada } from "@/lib/marketplace/recepcion/avisos";
import type { MarcarParadaCalleInput, MontoParadaInput } from "@/lib/validations/calle.schema";
import { miCarga, paradaMia } from "./cargas";
import { registrarCobroARendir } from "./cobro";
import type { ContextoCalle } from "./contexto";
import { conFoto } from "./foto";
import { unaSolaVez } from "./operacion";

const pideComprobante = async (tenantId: bigint) =>
  (
    await prisma.perfilProveedor.findUnique({
      where: { TenantId: tenantId },
      select: { PedirComprobanteEntrega: true },
    })
  )?.PedirComprobanteEntrega ?? false;

/** Una parada suya, con lo que hace falta para marcarla y cobrarla. */
export async function miParada(ctx: ContextoCalle, id: number) {
  const { Id, RepartoId } = await paradaMia(prisma, ctx, id);
  const [hoja, pedirComprobante] = await Promise.all([
    miCarga(ctx, Number(RepartoId)),
    pideComprobante(ctx.tenantId),
  ]);
  const parada = hoja.paradas.find((p) => p.paradaId === Number(Id));
  if (!parada) throw createError.notFound("La parada no es de tus cargas");
  const { id: cargaId, numero, estado } = hoja.carga;
  return { ...parada, carga: { id: cargaId, numero, estado }, pedirComprobante };
}

export type MiParada = Awaited<ReturnType<typeof miParada>>;

/** Lo que hay que cobrar con esas cantidades, sin guardar nada. */
export async function montoDeMiParada(ctx: ContextoCalle, id: number, input: MontoParadaInput) {
  const { PedidoId } = await paradaMia(prisma, ctx, id);
  if (input.resultado === "NO_ENTREGADO") return { debe: 0, notaCredito: 0, aCobrar: 0 };
  return montoACobrarEnParada(prisma, {
    tenantId: ctx.tenantId,
    pedidoId: PedidoId,
    resultado: input.resultado,
    renglones: input.renglones,
  });
}

/** Marca la parada. Reintentar con la misma clave devuelve lo que ya se hizo (D17). */
export async function marcarMiParada(
  ctx: ContextoCalle,
  id: number,
  { clave, ...input }: MarcarParadaCalleInput,
  foto: File | null,
) {
  // Antes de subir la foto: nada de esto necesita bloqueos
  const { Id: paradaId } = await paradaMia(prisma, ctx, id);
  if (input.resultado !== "NO_ENTREGADO" && !foto && (await pideComprobante(ctx.tenantId))) {
    throw createError.validation("Sacá una foto del remito firmado o pedí la firma");
  }
  const params = { tenantId: ctx.tenantId, usuarioId: ctx.usuarioId, paradaId, ...input };
  const arcaHabilitada = await prepararMarca(params);

  const { respuesta, repetida } = await conFoto(ctx.tenantId, foto, (comprobantePath) =>
    prisma.$transaction(async (tx) => {
      await configurarTimeoutLocks(tx);
      const hecho = await unaSolaVez(
        tx,
        ctx,
        { clave, tipo: "PARADA", contenido: [Number(paradaId), input] },
        async () => {
          await paradaMia(tx, ctx, id);
          return marcarParadaEnTx(tx, {
            ...params,
            arcaHabilitada,
            calle: {
              comprobantePath,
              cobrar: (tx, cobro) =>
                registrarCobroARendir(tx, {
                  tenantId: ctx.tenantId,
                  usuarioId: ctx.usuarioId,
                  sucursalId: ctx.deposito.id,
                  ...cobro,
                }),
            },
          });
        },
      );
      return { ...hecho, fotoUsada: !hecho.repetida };
    }, OPCIONES_TX),
  );
  if (respuesta.diferenciaInformada && !repetida) {
    try {
      await avisarDiferenciaInformadaEnParada({ pedidoId: respuesta.pedidoId });
    } catch (error) {
      console.error("[calle] No se pudo avisar la diferencia informada:", error);
    }
  }
  return { ...respuesta, repetida };
}
