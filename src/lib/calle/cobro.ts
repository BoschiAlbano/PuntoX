/**
 * Cobros a rendir (SPEC-CALLE-003 D3, D7, D14, D16, R2). El recibo sale en el momento y baja la
 * deuda; la plata queda en la rendición de quien cobró y no toca ninguna caja hasta recibirla.
 *
 * Orden de bloqueos: rendición → numeración de recibos. Recibir (`recibir.ts`) suma la caja antes.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import {
  estadoCuentaCorriente,
  hoyArgentina,
  leerMovimientosCtaCte,
  TIPOS_DEBE_CTA_CTE,
} from "@/lib/cuentaCorriente";
import { crearOReutilizarEnlace } from "@/lib/comprobantes/enlaces";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import {
  aCentavos,
  repartirFormasPago,
  validarCobro,
  type CobroEntrega,
  type FormaPagoEntrega,
  type ResultadoEntrega,
} from "@/lib/entregas/parada";
import { createError } from "@/lib/errors/types";
import {
  numeroDeLaFactura,
  SELECT_COMPROBANTE_PEDIDO,
  tipoDeLaFactura,
} from "@/lib/pedidos/facturaDelPedido";
import { emitirReciboARendir } from "@/lib/services/comprobantes";
import { bloquearContador, getNextNumeroComprobante } from "@/lib/services/contadores";
import type { CobroCalleInput } from "@/lib/validations/calle.schema";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { empleadoDe, esDeMisParadas } from "./cargas";
import { clienteDeMiCartera, tienePermiso, type ContextoCalle } from "./contexto";
import { unaSolaVez } from "./operacion";
import { bloquearRendicionAbierta } from "./rendicion";

type Tx = Prisma.TransactionClient;

const RECIBO = TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE;

async function estadoDelCliente(db: Tx, tenantId: bigint, clienteId: bigint) {
  const movimientos = await leerMovimientosCtaCte(db, tenantId, [clienteId]);
  return estadoCuentaCorriente(movimientos.get(clienteId.toString()) ?? [], hoyArgentina());
}

/**
 * Registra un cobro en la rendición de la persona, que se abre si no tenía. A la factura elegida se
 * aplica hasta lo que debe, menos `ncPorEmitir`; el resto sale en otro recibo, a cuenta (R4). Con
 * `esperaHasta`, hasta ese importe el recibo espera la factura de `pedidoId` (D14) y el resto sale
 * sin pedido (`CTA-7`).
 */
export async function registrarCobroARendir(
  tx: Tx,
  p: {
    tenantId: bigint;
    usuarioId: bigint;
    /** Dónde se rinde, si hay que abrir la rendición */
    sucursalId: bigint;
    clienteId: bigint;
    cobro: CobroEntrega;
    facturaId?: bigint;
    ncPorEmitir?: number;
    pedidoId?: bigint;
    esperaHasta?: number;
  },
): Promise<NonNullable<ResultadoEntrega["cobro"]>> {
  const rendicion = (await bloquearRendicionAbierta(tx, {
    ...p,
    abrir: { sucursalId: p.sucursalId },
  }))!;
  // R4: espera a los demás cobros antes de leer lo que debe la factura
  await bloquearContador(tx, p.tenantId, RECIBO);
  const empleadoId = await empleadoDe(tx, p);

  const monto = aCentavos(p.cobro.monto);
  let aplicado = p.esperaHasta === undefined ? 0 : Math.min(monto, aCentavos(p.esperaHasta));
  if (p.facturaId !== undefined) {
    const estado = await estadoDelCliente(tx, p.tenantId, p.clienteId);
    const factura = estado.estadosPago.find((e) => e.comprobanteId === Number(p.facturaId));
    const debe = aCentavos(factura?.pendiente ?? 0) - aCentavos(p.ncPorEmitir ?? 0);
    aplicado = Math.min(monto, Math.max(debe, 0));
  }
  const [deLaFactura, resto] = repartirFormasPago(p.cobro.formasPago, aplicado);

  const emitir = async (
    formasPago: FormaPagoEntrega[],
    total: number,
    destino: { pedidoId?: bigint; facturaImputadaId?: bigint; esperaFactura?: boolean },
  ) => {
    if (total <= 0) return null;
    const numero = await getNextNumeroComprobante(p.tenantId, RECIBO, rendicion.sucursalId, tx);
    const recibo = await emitirReciboARendir(tx, {
      tenantId: p.tenantId,
      usuarioId: p.usuarioId,
      empleadoId,
      sucursalId: rendicion.sucursalId,
      clienteId: p.clienteId,
      rendicionId: rendicion.id,
      monto: total / 100,
      formasPago,
      numero,
      ...destino,
    });
    return Number(recibo.Id);
  };
  const espera = p.esperaHasta !== undefined;
  return {
    aplicadoId: await emitir(deLaFactura, aplicado, {
      pedidoId: p.pedidoId,
      facturaImputadaId: p.facturaId,
      esperaFactura: espera || undefined,
    }),
    aplicado: aplicado / 100,
    excedenteId: await emitir(resto, monto - aplicado, {
      pedidoId: espera ? undefined : p.pedidoId,
      facturaImputadaId: undefined,
    }),
    excedente: (monto - aplicado) / 100,
  };
}

/* ------------------------------ Desde la ficha o la parada ------------------------------ */

const MENSAJE_NO_COBRA = "Los preventistas no pueden cobrar en este comercio";

/**
 * A quién le puede cobrar (D7): el repartidor, a los clientes de sus paradas del día; el
 * preventista, a su cartera, si el comercio lo permite. Un cliente ajeno, 404.
 */
async function clienteQuePuedoCobrar(db: Tx, ctx: ContextoCalle, id: number): Promise<bigint> {
  if (tienePermiso(ctx, "calle_reparto:set") && (await esDeMisParadas(db, ctx, BigInt(id)))) {
    return BigInt(id);
  }
  if (!tienePermiso(ctx, "calle_preventa:set")) {
    throw createError.notFound("El cliente no es de tus paradas de hoy");
  }
  const clienteId = await clienteDeMiCartera(db, ctx, id);
  const perfil = await db.perfilProveedor.findUnique({
    where: { TenantId: ctx.tenantId },
    select: { PreventistaCobra: true },
  });
  if (!perfil?.PreventistaCobra) throw createError.forbidden(MENSAJE_NO_COBRA);
  return clienteId;
}

/** Lo que debe un cliente, factura por factura, para elegir a cuál se aplica el cobro. */
export async function cuentaParaCobrar(ctx: ContextoCalle, id: number) {
  const clienteId = await clienteQuePuedoCobrar(prisma, ctx, id);
  const [estado, persona] = await Promise.all([
    estadoDelCliente(prisma, ctx.tenantId, clienteId),
    prisma.persona.findUniqueOrThrow({
      where: { Id: clienteId },
      select: { Nombre: true, Apellido: true },
    }),
  ]);
  const comprobantes = await prisma.comprobante.findMany({
    where: {
      TenantId: ctx.tenantId,
      Id: { in: estado.pendientes.map((p) => BigInt(p.comprobanteId)) },
    },
    select: SELECT_COMPROBANTE_PEDIDO,
  });
  const porId = new Map(comprobantes.map((c) => [Number(c.Id), c]));
  return {
    cliente: { id, nombre: nombreCliente(persona) },
    saldo: estado.saldo,
    facturas: estado.pendientes.flatMap((p) => {
      const c = porId.get(p.comprobanteId);
      return c
        ? [
            {
              id: p.comprobanteId,
              texto: `${tipoDeLaFactura(c)} ${numeroDeLaFactura(c)}`,
              fecha: c.Fecha,
              vencimiento: p.vencimiento,
              vencida: p.vencida,
              pendiente: p.pendiente,
            },
          ]
        : [];
    }),
  };
}

export type CuentaParaCobrar = Awaited<ReturnType<typeof cuentaParaCobrar>>;

/** Cobra una deuda (D7). Reintentar con la misma clave devuelve el mismo recibo (D17). */
export async function cobrarDeuda(ctx: ContextoCalle, input: CobroCalleInput) {
  const cobro: CobroEntrega = input.cobro;
  validarCobro(cobro, "CTA_CTE");
  return prisma.$transaction(
    async (tx) => {
      await configurarTimeoutLocks(tx);
      const { respuesta, repetida } = await unaSolaVez(
        tx,
        ctx,
        {
          clave: input.clave,
          tipo: "COBRO",
          contenido: [
            input.clienteId,
            input.facturaId ?? null,
            cobro.formasPago.map((f) => [f.tipoPago, f.monto]),
          ],
        },
        async () => {
          const clienteId = await clienteQuePuedoCobrar(tx, ctx, input.clienteId);
          if (input.facturaId !== undefined) {
            const factura = await tx.comprobante.count({
              where: {
                Id: BigInt(input.facturaId),
                TenantId: ctx.tenantId,
                EstaEliminado: false,
                TipoComprobante: { in: TIPOS_DEBE_CTA_CTE },
                FormaPago: { some: { FormaPago_CtaCte: { ClienteId: clienteId } } },
              },
            });
            if (factura === 0) throw createError.validation("La factura elegida no es de este cliente");
          }
          return registrarCobroARendir(tx, {
            tenantId: ctx.tenantId,
            usuarioId: ctx.usuarioId,
            sucursalId: ctx.deposito.id,
            clienteId,
            cobro,
            facturaId: input.facturaId === undefined ? undefined : BigInt(input.facturaId),
          });
        },
      );
      return { ...respuesta, repetida };
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}

/** Link público de un recibo que cobró esta persona (D8). El de otro responde 404. */
export async function enlaceDeMiRecibo(ctx: ContextoCalle, id: number): Promise<{ ruta: string }> {
  const suyo = await prisma.comprobante_CuentaCorriente.count({
    where: {
      Id: BigInt(id),
      RendicionCalle: { TenantId: ctx.tenantId, UsuarioId: ctx.usuarioId },
      Comprobante: { TenantId: ctx.tenantId, EstaEliminado: false },
    },
  });
  if (suyo === 0) throw createError.notFound("Recibo no encontrado");
  const { token } = await crearOReutilizarEnlace(BigInt(id), ctx.tenantId, ctx.usuarioId);
  return { ruta: `/c/${token}` };
}
