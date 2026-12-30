/**
 * Agregar artículos a un pedido enviado y sin facturar (SPEC-CALLE-002 D12, PD6, PQ3).
 *
 * Lo agregado entra como renglones nuevos con el precio de hoy; los que ya estaban conservan el
 * suyo. Solo se reserva lo agregado. Si el pedido ya estaba aceptado y con el agregado tendría un
 * motivo de revisión, no se cambia nada: se carga como un pedido aparte.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { redondear2 } from "@/lib/marketplace/importes";
import { createError } from "@/lib/errors/types";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { bloquearArticulosParaReserva } from "@/lib/stock/disponible";
import {
  armarRenglones,
  contextoInterno,
  lanzarErrorDePedido,
  revisionDe,
  totalDeRenglones,
  type ErrorPedido,
  type Evaluacion,
  type RenglonEntrada,
  type YaEnPedido,
} from "./carrito";
import {
  controlarTotalVisto,
  detallesDelPedido,
  estadoEnFrase,
  renglonesCreados,
  reservarRenglones,
  usosDePromocion,
  validacionDe,
} from "./crearPedido";
import { exigirSinEntregar, registrarEventoPedido } from "./estado";
import { formatearNumeroPedido, formatearPesos } from "./numero";
import { leerSituacionCliente } from "./revision";
import { descontarTope } from "./topePromocion";

type Tx = Prisma.TransactionClient;

/** Motivo en `details` del 409: la pantalla ofrece cargarlo como un pedido aparte. */
export const MOTIVO_PEDIDO_APARTE = "PEDIDO_APARTE";

export interface AgregarParams {
  proveedorTenantId: bigint;
  pedidoId: bigint;
  /** El preventista que agrega: cuenta lo que lleva en su carga (PQ1). */
  usuarioId: bigint;
  renglones: readonly RenglonEntrada[];
}

const SELECT_PEDIDO = {
  Id: true,
  NumeroPedido: true,
  Estado: true,
  EntregadoEnCalle: true,
  Origen: true,
  Total: true,
  CondicionPago: true,
  DepositoId: true,
  PersonaClienteId: true,
  ReservaVencida: true,
  ComprobanteVentaId: true,
  Detalles: { select: { ArticuloId: true, CantidadPedida: true, PromocionId: true } },
} satisfies Prisma.PedidoB2BSelect;

type PedidoLeido = Prisma.PedidoB2BGetPayload<{ select: typeof SELECT_PEDIDO }>;

async function leerPedidoAbierto(tx: Tx, p: AgregarParams): Promise<PedidoLeido> {
  const pedido = await tx.pedidoB2B.findFirst({
    where: { Id: p.pedidoId, ProveedorTenantId: p.proveedorTenantId },
    select: SELECT_PEDIDO,
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");
  if (pedido.ComprobanteVentaId === null) exigirSinEntregar(pedido);
  const abierto = pedido.Estado === "EN_REVISION" || pedido.Estado === "PENDIENTE";
  if (!abierto || pedido.ComprobanteVentaId !== null) {
    throw createError.conflict(
      `El pedido está ${estadoEnFrase(pedido.Estado)}: ya no se le puede agregar`,
      { estado: pedido.Estado },
    );
  }
  if (pedido.Origen !== "MARKETPLACE" && pedido.Origen !== "PREVENTISTA") {
    throw createError.conflict("Este pedido lo cargó la administración: hacé uno aparte");
  }
  return pedido;
}

/** Lo que el pedido ya lleva de cada artículo y con qué promociones. */
function loQueYaLleva(pedido: PedidoLeido): Map<number, YaEnPedido> {
  const mapa = new Map<number, { cantidad: number; porPromocion: Map<number, number> }>();
  for (const d of pedido.Detalles) {
    const previo = mapa.get(Number(d.ArticuloId)) ?? { cantidad: 0, porPromocion: new Map() };
    const cantidad = Number(d.CantidadPedida);
    previo.cantidad = redondearCantidad(previo.cantidad + cantidad);
    if (d.PromocionId !== null) {
      const promo = Number(d.PromocionId);
      previo.porPromocion.set(
        promo,
        redondearCantidad((previo.porPromocion.get(promo) ?? 0) + cantidad),
      );
    }
    mapa.set(Number(d.ArticuloId), previo);
  }
  return mapa;
}

/** Evalúa lo agregado: `total` es solo lo nuevo, y la revisión mira el pedido entero. */
async function evaluarAgregado(tx: Tx, pedido: PedidoLeido, p: AgregarParams, ahora: Date) {
  const base = await contextoInterno(tx, {
    proveedorTenantId: p.proveedorTenantId,
    clienteId: pedido.PersonaClienteId,
  });
  // El depósito es el del pedido, aunque el perfil haya cambiado después
  const contexto = {
    ...base,
    perfil: { ...base.perfil, depositoId: Number(pedido.DepositoId) },
  };
  const armados = await armarRenglones(tx, {
    contexto,
    renglones: p.renglones,
    modo: "PREVENTISTA",
    preventistaUsuarioId: p.usuarioId,
    ahora,
    yaEnPedido: loQueYaLleva(pedido),
  });
  const total = totalDeRenglones(armados);
  const totalPedido = redondear2(Number(pedido.Total) + total);

  const leida = await leerSituacionCliente(tx, p.proveedorTenantId, pedido.PersonaClienteId);
  // Un pendiente a cuenta corriente ya está en "en curso": sin restarlo se contaría dos veces
  const yaContado = pedido.Estado === "PENDIENTE" && pedido.CondicionPago === "CTA_CTE";
  const situacion = yaContado
    ? { ...leida, enCursoCtaCte: redondear2(leida.enCursoCtaCte - Number(pedido.Total)) }
    : leida;
  const revision = revisionDe({
    contexto,
    situacion,
    condicionPago: pedido.CondicionPago,
    total: totalPedido,
  });

  const errores: ErrorPedido[] = armados.flatMap((r) =>
    r.error ? [{ codigo: r.error.codigo, texto: r.error.texto, articuloId: r.articuloId }] : [],
  );
  if (pedido.CondicionPago === "CTA_CTE" && !contexto.cliente.activarCtaCte) {
    errores.push({
      codigo: "CTA_CTE_NO_ACTIVA",
      texto: "El cliente no tiene la cuenta corriente activa",
    });
  }
  if (errores.length === 0 && pedido.Estado === "PENDIENTE" && revision.motivo) {
    errores.push({
      codigo: MOTIVO_PEDIDO_APARTE,
      texto:
        revision.motivo === "SUPERA_CREDITO"
          ? "Con esto supera el crédito"
          : `Este pedido ya está aceptado y lo que agregás necesita revisión: ${revision.detalle}`,
    });
  }
  const evaluacion: Evaluacion = {
    armados,
    total,
    montoMinimo: 0,
    faltante: 0,
    errores,
    revision,
    situacion,
  };
  return { contexto, evaluacion, totalPedido };
}

/** Lo que pasaría al agregar, sin guardar nada. `total` es solo lo agregado. */
export async function validarAgregado(tx: Tx, p: AgregarParams) {
  const pedido = await leerPedidoAbierto(tx, p);
  const { contexto, evaluacion, totalPedido } = await evaluarAgregado(tx, pedido, p, new Date());
  return {
    ...validacionDe(contexto, evaluacion),
    detalleRevision: evaluacion.revision.detalle,
    totalPedido,
  };
}

/** Agrega los renglones dentro de la transacción del llamador. */
export async function agregarAlPedido(
  tx: Tx,
  p: AgregarParams & { totalVisto?: number },
) {
  const ahora = new Date();
  // Primero el perfil, como el alta de un pedido: dos a la vez no pasan juntos el crédito (R5)
  await tx.$queryRaw`SELECT "TenantId" FROM "PerfilProveedor" WHERE "TenantId" = ${p.proveedorTenantId} FOR NO KEY UPDATE`;
  await tx.$queryRaw`SELECT "Id" FROM "PedidoB2B" WHERE "Id" = ${p.pedidoId} AND "ProveedorTenantId" = ${p.proveedorTenantId} FOR UPDATE`;
  const pedido = await leerPedidoAbierto(tx, p);
  const { contexto, evaluacion, totalPedido } = await evaluarAgregado(tx, pedido, p, ahora);

  controlarTotalVisto(evaluacion, p.totalVisto);
  if (evaluacion.errores[0]?.codigo === MOTIVO_PEDIDO_APARTE) {
    throw createError.conflict(evaluacion.errores[0].texto, { motivo: MOTIVO_PEDIDO_APARTE });
  }
  if (evaluacion.errores.length > 0) lanzarErrorDePedido(evaluacion.errores);

  const { armados, revision } = evaluacion;
  // En revisión no hay reserva. Con la reserva vencida tampoco se reserva una parte: "Volver a
  // reservar" toma el pedido entero, y lo reservado acá quedaría contado dos veces
  const reserva = pedido.Estado === "PENDIENTE" && !pedido.ReservaVencida;
  let reservados = new Map<number, number>();
  if (reserva) {
    reservados = await reservarRenglones(tx, {
      proveedorTenantId: contexto.proveedorTenantId,
      depositoId: contexto.perfil.depositoId,
      armados,
    });
  } else {
    await bloquearArticulosParaReserva(
      tx,
      p.proveedorTenantId,
      armados.map((r) => r.articuloId),
    );
  }

  await tx.detallePedidoB2B.createMany({
    data: detallesDelPedido(armados, reservados).map((d) => ({ ...d, PedidoId: pedido.Id })),
  });
  await tx.pedidoB2B.update({
    where: { Id: pedido.Id },
    data: {
      Total: totalPedido,
      // Si el motivo original ya no se cumple, igual decide la administración: queda el que estaba
      ...(pedido.Estado === "EN_REVISION" &&
        revision.motivo && {
          MotivoRevision: revision.motivo,
          DetalleRevision: revision.detalle,
        }),
    },
  });
  await registrarEventoPedido(tx, {
    pedidoId: pedido.Id,
    tenantId: p.proveedorTenantId,
    accion: "AGREGAR",
    usuarioId: p.usuarioId,
    detalle: `Se agregó por ${formatearPesos(evaluacion.total)}: ${armados
      .map((r) => `${r.cantidad} de ${r.descripcion}`)
      .join(", ")}`,
  });
  await descontarTope(tx, {
    proveedorTenantId: p.proveedorTenantId,
    usos: usosDePromocion(armados),
  });

  return {
    pedido: {
      id: Number(pedido.Id),
      numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
      estado: pedido.Estado,
      enRevision: pedido.Estado === "EN_REVISION",
      detalleRevision: pedido.Estado === "EN_REVISION" ? revision.detalle : null,
      agregado: evaluacion.total,
      total: totalPedido,
      hayAReponer: reserva && renglonesCreados(armados, reservados).some((r) => r.aReponer > 0),
    },
    contexto,
  };
}
