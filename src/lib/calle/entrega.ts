/**
 * "Entregado en el momento" (SPEC-CALLE-002 D9, D14, D15, D18, D19, R9, R10): el preventista entrega
 * de su carga un pedido sin facturar, con su remito y, si cobra, su recibo a rendir. El stock no
 * baja acá: lo entregado queda reservado para el pedido hasta que la caja lo facture.
 *
 * Orden de bloqueos: perfil → pedido → carga → artículos → stock → remito → rendición → recibo.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { anularRemitoEntrega, crearRemitoEntrega } from "@/lib/comprobantes/remitoEntrega";
import { crearOReutilizarEnlace } from "@/lib/comprobantes/enlaces";
import { cobradoDelPedido, resolverCobrosDelPedido } from "@/lib/cuentaCorriente/cobrosEnEspera";
import { validarCobro, type CobroEntrega } from "@/lib/entregas/parada";
import { createError } from "@/lib/errors/types";
import { redondear2 } from "@/lib/marketplace/importes";
import { notificarAdministradores, notificarUsuarios } from "@/lib/notificaciones/notificar";
import { enTransaccion } from "@/lib/pedidos/crearPedido";
import { registrarEventoPedido, textoEstado, transicionarPedido } from "@/lib/pedidos/estado";
import { formatearNumeroPedido, formatearPesos } from "@/lib/pedidos/numero";
import { devolverTope } from "@/lib/pedidos/topePromocion";
import { calcularReservaVenceEn } from "@/lib/pedidos/vencimiento";
import { nombreDeUsuario, SELECT_NOMBRE_USUARIO } from "@/lib/preventa/preventistas";
import { milesimas, redondearCantidad, textoCantidad } from "@/lib/stock/cantidad";
import { bloquearArticulosParaReserva, reservarHasta } from "@/lib/stock/disponible";
import { pasarALaReserva, volverALaCalle } from "@/lib/stock/enCalle";
import type { EntregarPedidoInput } from "@/lib/validations/calle.schema";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import {
  bloquearCargaAbierta,
  exigirDeposito,
  MENSAJE_ENTREGA_APAGADA,
  type Oficina,
} from "./cargaPreventista";
import { empleadoDe } from "./cargas";
import { registrarCobroARendir } from "./cobro";
import { clienteDeMiCartera, type ContextoCalle } from "./contexto";
import { quedaEnCarga, textoNoAlcanzaLaCarga } from "./loQueLleva";
import { unaSolaVez } from "./operacion";

type Tx = Prisma.TransactionClient;

/** Suma cantidades por artículo: un pedido puede tener dos renglones del mismo. */
function porArticulo<T extends { ArticuloId: bigint }>(filas: T[], cantidad: (f: T) => number) {
  const mapa = new Map<bigint, number>();
  for (const f of filas) {
    mapa.set(f.ArticuloId, redondearCantidad((mapa.get(f.ArticuloId) ?? 0) + cantidad(f)));
  }
  return mapa;
}

const SELECT_PEDIDO = {
  Id: true,
  NumeroPedido: true,
  Estado: true,
  Origen: true,
  TiendaTenantId: true,
  CondicionPago: true,
  DepositoId: true,
  PersonaClienteId: true,
  ComprobanteVentaId: true,
  EntregadoEnCalle: true,
  CargaPreventistaId: true,
  RemitoComprobanteId: true,
  EntregadoPorUsuarioId: true,
  PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
  Detalles: {
    orderBy: [{ ArticuloId: "asc" }, { Id: "asc" }],
    select: {
      Id: true,
      ArticuloId: true,
      DescripcionSnapshot: true,
      CantidadPedida: true,
      CantidadReservada: true,
      CantidadEntregada: true,
      PrecioUnitario: true,
      Articulo: { select: { DescuentaStock: true } },
    },
  },
} satisfies Prisma.PedidoB2BSelect;

/** Bloquea y lee el pedido del comercio; 404 si no es suyo. */
async function bloquearPedido(tx: Tx, tenantId: bigint, id: number) {
  const pedidoId = BigInt(id);
  await tx.$queryRaw`SELECT "Id" FROM "PedidoB2B" WHERE "Id" = ${pedidoId} AND "ProveedorTenantId" = ${tenantId} FOR UPDATE`;
  const pedido = await tx.pedidoB2B.findFirst({
    where: { Id: pedidoId, ProveedorTenantId: tenantId },
    select: SELECT_PEDIDO,
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");
  return pedido;
}

type Pedido = Awaited<ReturnType<typeof bloquearPedido>>;

/** Lo entregado de cada renglón: vienen todos, y ninguno supera lo pedido. */
function loEntregado(pedido: Pedido, input: EntregarPedidoInput) {
  const cantidades = new Map(input.renglones.map((r) => [BigInt(r.detalleId), r.cantidad]));
  const renglones = pedido.Detalles.map((d) => {
    const entregada = cantidades.get(d.Id);
    if (entregada === undefined) {
      throw createError.conflict("El pedido cambió: volvé a abrirlo para entregarlo");
    }
    if (milesimas(entregada) > milesimas(Number(d.CantidadPedida))) {
      throw createError.validation(
        `El pedido tiene ${textoCantidad(Number(d.CantidadPedida))} de ${d.DescripcionSnapshot}: para entregar más, agregalo primero`,
      );
    }
    return { ...d, entregada };
  });
  if (cantidades.size !== renglones.length) {
    throw createError.conflict("El pedido cambió: volvé a abrirlo para entregarlo");
  }
  if (!renglones.some((r) => r.entregada > 0)) throw createError.validation("Indicá qué entregaste");
  return renglones;
}

/** Lo que sale de la carga de un artículo. */
export interface SaleDeLaCarga {
  articuloId: bigint;
  descripcion: string;
  /** Cero si no controla stock: se entrega sin estar en la carga */
  entregada: number;
  /** Lo que el pedido ya tenía guardado en el depósito */
  reservadaAntes: number;
}

/**
 * Descuenta de la carga lo entregado y lo pasa a la reserva del pedido, en lugar de lo que tenía
 * guardado en el depósito (`STOCK-9`). La usan la entrega en el momento y la autoventa.
 */
export async function moverALaReserva(
  tx: Tx,
  p: { tenantId: bigint; depositoId: bigint; cargaId: bigint; articulos: SaleDeLaCarga[] },
) {
  const { cargaId, articulos } = p;
  const ids = articulos.map((a) => a.articuloId);
  await bloquearArticulosParaReserva(tx, p.tenantId, ids);

  const deLaCarga = new Map(
    (
      await tx.cargaPreventistaRenglon.findMany({
        where: { CargaId: cargaId, ArticuloId: { in: ids } },
        select: { Id: true, ArticuloId: true, CantidadSalida: true, CantidadEntregada: true },
      })
    ).map((r) => [r.ArticuloId, r]),
  );
  for (const { articuloId, descripcion, entregada: cantidad } of articulos) {
    if (cantidad <= 0) continue;
    const fila = deLaCarga.get(articuloId);
    const queda = fila ? quedaEnCarga(fila) : 0;
    if (!fila || milesimas(cantidad) > milesimas(queda)) {
      throw createError.validation(textoNoAlcanzaLaCarga(queda, descripcion), {
        codigo: "NO_ALCANZA_LA_CARGA",
        articuloId: Number(articuloId),
        queda,
      });
    }
    // Con la carga bloqueada no cambia; la condición es la garantía de que se descuenta una vez (R9)
    const { count } = await tx.cargaPreventistaRenglon.updateMany({
      where: { Id: fila.Id, CantidadEntregada: fila.CantidadEntregada },
      data: { CantidadEntregada: { increment: cantidad } },
    });
    if (count === 0) throw createError.conflict("Tu carga cambió: volvé a intentar");
  }

  await pasarALaReserva(tx, {
    tenantId: p.tenantId,
    sucursalId: p.depositoId,
    renglones: articulos.map(({ articuloId, entregada, reservadaAntes }) => ({
      articuloId,
      entregada,
      reservadaAntes,
    })),
  });
}

/** "Remito de entrega N.º 52: 3 de Gaseosa", para el historial del pedido. */
export const detalleDeEntrega = (
  numeroRemito: number,
  renglones: { cantidad: number; descripcion: string }[],
) =>
  `Remito de entrega N.º ${numeroRemito}: ${renglones
    .filter((r) => r.cantidad > 0)
    .map((r) => `${textoCantidad(r.cantidad)} de ${r.descripcion}`)
    .join(", ")}`;

/** Qué se puede cobrar por lo entregado (D18, PQ2). Lanza si no corresponde. */
function controlarCobro(p: {
  cobro: CobroEntrega | undefined;
  anticipado: boolean;
  puedeCobrar: boolean;
  aCobrar: number;
}) {
  if (p.cobro) {
    if (!p.puedeCobrar) {
      throw createError.forbidden("Los preventistas no pueden cobrar en este comercio");
    }
    // El medio y el monto; un anticipado sí se cobra acá, porque todavía no pasó por la caja
    validarCobro(p.cobro, "CONTRA_ENTREGA");
  }
  if (!p.anticipado || milesimas(p.cobro?.monto ?? 0) >= milesimas(p.aCobrar)) return;
  throw createError.validation(
    p.puedeCobrar
      ? `Este pedido se paga antes de recibirlo: cobrá ${formatearPesos(p.aCobrar)} para entregarlo`
      : "Este pedido se paga antes de recibirlo y los preventistas no cobran: lo factura la caja",
  );
}

/** Entrega el pedido una sola vez. Reintentar con la misma clave devuelve la misma entrega (R9). */
export async function entregarPedido(ctx: ContextoCalle, id: number, input: EntregarPedidoInput) {
  const cobro: CobroEntrega | undefined = input.cobro;
  const { respuesta, repetida } = await enTransaccion(prisma, async (tx) =>
    unaSolaVez(
      tx,
      ctx,
      {
        clave: input.clave,
        tipo: "ENTREGA",
        contenido: [
          id,
          [...input.renglones]
            .sort((a, b) => a.detalleId - b.detalleId)
            .map((r) => [r.detalleId, r.cantidad]),
          cobro?.formasPago.map((f) => [f.tipoPago, f.monto]) ?? null,
          input.quierePapeles,
        ],
      },
      async () => {
        // El perfil primero, como al agregar: abrir la rendición lo usa para numerarla
        await tx.$queryRaw`SELECT "TenantId" FROM "PerfilProveedor" WHERE "TenantId" = ${ctx.tenantId} FOR NO KEY UPDATE`;
        const perfil = await tx.perfilProveedor.findUnique({
          where: { TenantId: ctx.tenantId },
          select: { EntregaEnCalle: true, PreventistaCobra: true },
        });
        const pedido = await bloquearPedido(tx, ctx.tenantId, id);
        const clienteId = await clienteDeMiCartera(tx, ctx, pedido.PersonaClienteId);
        if (!perfil?.EntregaEnCalle) throw createError.forbidden(MENSAJE_ENTREGA_APAGADA);
        if (pedido.EntregadoEnCalle) throw createError.conflict("Ya estaba entregado");
        if (pedido.Estado !== "PENDIENTE") {
          throw createError.conflict(
            `No se puede entregar: el pedido está ${textoEstado(pedido.Estado).toLowerCase()}`,
            { estado: pedido.Estado },
          );
        }
        const carga = await bloquearCargaAbierta(tx, ctx.tenantId, ctx.usuarioId);
        if (!carga) throw createError.validation("No tenés una carga abierta");
        if (carga.sucursalId !== pedido.DepositoId) {
          throw createError.validation("El pedido sale de otro depósito: no se puede entregar con tu carga");
        }

        const renglones = loEntregado(pedido, input);
        // Lo que no controla stock no sale de la carga ni queda reservado
        const sale = (r: (typeof renglones)[number]) => (r.Articulo.DescuentaStock ? r.entregada : 0);
        const reservadaAntes = porArticulo(renglones, (r) => Number(r.CantidadReservada));
        await moverALaReserva(tx, {
          tenantId: ctx.tenantId,
          depositoId: pedido.DepositoId,
          cargaId: carga.id,
          articulos: [...porArticulo(renglones, sale)].map(([articuloId, entregada]) => ({
            articuloId,
            descripcion: renglones.find((r) => r.ArticuloId === articuloId)!.DescripcionSnapshot,
            entregada,
            reservadaAntes: reservadaAntes.get(articuloId) ?? 0,
          })),
        });
        for (const r of renglones) {
          await tx.detallePedidoB2B.update({
            where: { Id: r.Id },
            data: { CantidadEntregada: r.entregada, CantidadReservada: sale(r) },
          });
        }

        const remito = await crearRemitoEntrega(tx, {
          tenantId: ctx.tenantId,
          usuarioId: ctx.usuarioId,
          empleadoId: await empleadoDe(tx, ctx),
          sucursalId: pedido.DepositoId,
          clienteId,
          renglones: renglones.map((r) => ({
            articuloId: r.ArticuloId,
            cantidad: r.entregada,
            precioUnitario: Number(r.PrecioUnitario),
          })),
        });

        const yaCobrado = await cobradoDelPedido(tx, { tenantId: ctx.tenantId, pedidoId: pedido.Id });
        const aCobrar = Math.max(redondear2(remito.total - yaCobrado), 0);
        controlarCobro({
          cobro,
          anticipado: pedido.CondicionPago === "ANTICIPADO",
          puedeCobrar: perfil.PreventistaCobra,
          aCobrar,
        });
        const recibo = cobro
          ? await registrarCobroARendir(tx, {
              tenantId: ctx.tenantId,
              usuarioId: ctx.usuarioId,
              sucursalId: ctx.deposito.id,
              clienteId,
              cobro,
              pedidoId: pedido.Id,
              esperaHasta: aCobrar,
            })
          : null;

        // Condicional: aunque algo no hubiera tomado el bloqueo, se entrega una sola vez
        const { count } = await tx.pedidoB2B.updateMany({
          where: {
            Id: pedido.Id,
            ProveedorTenantId: ctx.tenantId,
            Estado: "PENDIENTE",
            EntregadoEnCalle: false,
          },
          data: {
            EntregadoEnCalle: true,
            FechaEntregaCalle: new Date(),
            EntregadoPorUsuarioId: ctx.usuarioId,
            CargaPreventistaId: carga.id,
            RemitoComprobanteId: remito.comprobanteId,
            PapelesPendientes: input.quierePapeles,
            FechaPapelesEntregados: null,
            // Ya no es una promesa: la reserva sigue hasta que se facture (`STOCK-7`)
            ReservaVencida: false,
            ReservaVenceEn: null,
          },
        });
        if (count === 0) throw createError.conflict("El pedido cambió: volvé a abrirlo");
        await registrarEventoPedido(tx, {
          pedidoId: pedido.Id,
          tenantId: ctx.tenantId,
          accion: "ENTREGADO_EN_CALLE",
          usuarioId: ctx.usuarioId,
          comprobanteId: remito.comprobanteId,
          detalle: detalleDeEntrega(
            remito.numero,
            renglones.map((r) => ({ cantidad: r.entregada, descripcion: r.DescripcionSnapshot })),
          ),
        });
        return {
          pedidoId: id,
          numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
          cliente: nombreCliente(pedido.PersonaCliente.Persona),
          total: remito.total,
          remitoNumero: remito.numero,
          cobro: recibo,
        };
      },
    ),
  );

  if (!repetida) {
    const usuario = await prisma.usuario
      .findUnique({ where: { Id: ctx.usuarioId }, select: SELECT_NOMBRE_USUARIO })
      .catch(() => null);
    const cobrado = respuesta.cobro ? respuesta.cobro.aplicado + respuesta.cobro.excedente : 0;
    await notificarAdministradores(ctx.tenantId, {
      tipo: "INFO",
      titulo: `Pedido ${respuesta.numeroTexto} entregado: falta facturarlo`,
      mensaje: `${usuario ? nombreDeUsuario(usuario) : "El preventista"} se lo entregó a ${respuesta.cliente} por ${formatearPesos(respuesta.total)}${
        cobrado > 0 ? ` y cobró ${formatearPesos(cobrado)}` : ""
      }`,
      accionUrl: `/portal-proveedor/pedidos/${id}`,
      entidadTipo: "PEDIDO_B2B",
      entidadId: String(id),
    });
  }
  return { ...respuesta, repetida };
}

/* ------------------------------ Papeles y links ------------------------------ */

/** Un pedido entregado que tomó, que entregó o de su cartera; si no, 404. */
async function pedidoEntregado(ctx: ContextoCalle, id: number) {
  const pedido = await prisma.pedidoB2B.findFirst({
    where: { Id: BigInt(id), ProveedorTenantId: ctx.tenantId, EntregadoEnCalle: true },
    select: {
      Id: true,
      PersonaClienteId: true,
      EntregadoPorUsuarioId: true,
      RemitoComprobanteId: true,
      ComprobanteVentaId: true,
    },
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");
  if (pedido.EntregadoPorUsuarioId !== ctx.usuarioId) {
    await clienteDeMiCartera(prisma, ctx, pedido.PersonaClienteId);
  }
  return pedido;
}

/** "Papeles entregados" (D15). Tocarlo dos veces no hace nada más. */
export async function marcarPapelesEntregados(ctx: ContextoCalle, id: number) {
  const pedido = await pedidoEntregado(ctx, id);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.pedidoB2B.updateMany({
      where: { Id: pedido.Id, ProveedorTenantId: ctx.tenantId, PapelesPendientes: true },
      data: { PapelesPendientes: false, FechaPapelesEntregados: new Date() },
    });
    if (count === 0) return;
    await registrarEventoPedido(tx, {
      pedidoId: pedido.Id,
      tenantId: ctx.tenantId,
      accion: "PAPELES_ENTREGADOS",
      usuarioId: ctx.usuarioId,
    });
  });
  return { pedidoId: id, papelesPendientes: false };
}

/** Link público del remito de entrega o de la factura, para compartirlo o imprimirlo (D14, D15). */
export async function enlaceDeEntrega(
  ctx: ContextoCalle,
  id: number,
  papel: "REMITO" | "FACTURA",
): Promise<{ ruta: string }> {
  const pedido = await pedidoEntregado(ctx, id);
  const comprobanteId = papel === "REMITO" ? pedido.RemitoComprobanteId : pedido.ComprobanteVentaId;
  if (comprobanteId === null) throw createError.conflict("La caja todavía no facturó este pedido");
  const { token } = await crearOReutilizarEnlace(comprobanteId, ctx.tenantId, ctx.usuarioId);
  return { ruta: `/c/${token}` };
}

/* ------------------------------ Deshacer ------------------------------ */

/**
 * "Deshacer entrega" (D19, T10), desde la oficina: lo entregado vuelve a la carga, el pedido vuelve a
 * reservar lo que haya en el depósito y el remito se anula. Lo que cobró sigue esperando la factura.
 * Una autoventa se cancela: antes de la venta no había pedido (SPEC-CALLE-004 D10).
 */
export async function deshacerEntrega(o: Oficina, input: { id: number; pedidoId: number }) {
  const cargaId = BigInt(input.id);
  const { avisarA, tiendaTenantId, ...respuesta } = await enTransaccion(prisma, async (tx) => {
    const pedido = await bloquearPedido(tx, o.tenantId, input.pedidoId);
    if (pedido.CargaPreventistaId !== cargaId) {
      throw createError.notFound("Esa entrega no es de esta carga");
    }
    if (pedido.ComprobanteVentaId !== null || pedido.Estado !== "PENDIENTE") {
      throw createError.conflict(
        "El pedido ya se facturó: se corrige con una nota de crédito o una devolución",
      );
    }
    if (!pedido.EntregadoEnCalle) throw createError.conflict("El pedido no está entregado");
    await tx.$queryRaw`SELECT "Id" FROM "CargaPreventista" WHERE "Id" = ${cargaId} AND "TenantId" = ${o.tenantId} FOR UPDATE`;
    const carga = await tx.cargaPreventista.findFirstOrThrow({
      where: { Id: cargaId, TenantId: o.tenantId },
      select: { Estado: true, SucursalId: true, Sucursal: { select: { Nombre: true } } },
    });
    if (carga.Estado !== "ABIERTA") {
      throw createError.conflict(
        "Ya se registró la vuelta de esa carga: facturá el pedido y corregilo con una nota de crédito o una devolución",
      );
    }
    exigirDeposito(o, { id: carga.SucursalId, nombre: carga.Sucursal.Nombre });

    await bloquearArticulosParaReserva(
      tx,
      o.tenantId,
      pedido.Detalles.map((d) => d.ArticuloId),
    );
    // Lo reservado de un pedido entregado es lo que salió de la carga
    const vuelve = [...porArticulo(pedido.Detalles, (d) => Number(d.CantidadReservada))]
      .filter(([, cantidad]) => cantidad > 0)
      .map(([articuloId, cantidad]) => ({ articuloId, cantidad }));
    for (const { articuloId, cantidad } of vuelve) {
      const { count } = await tx.cargaPreventistaRenglon.updateMany({
        where: { CargaId: cargaId, ArticuloId: articuloId, CantidadEntregada: { gte: cantidad } },
        data: { CantidadEntregada: { decrement: cantidad } },
      });
      if (count === 0) throw createError.conflict("La carga cambió: volvé a intentar");
    }
    await volverALaCalle(tx, { tenantId: o.tenantId, sucursalId: pedido.DepositoId, renglones: vuelve });

    const esAutoventa = pedido.Origen === "AUTOVENTA";
    const sinReserva: string[] = [];
    if (esAutoventa) {
      await tx.detallePedidoB2B.updateMany({
        where: { PedidoId: pedido.Id },
        data: { CantidadReservada: 0, CantidadEntregada: null },
      });
    }
    for (const d of esAutoventa ? [] : pedido.Detalles) {
      const pedida = Number(d.CantidadPedida);
      const reservada = await reservarHasta(tx, {
        tenantId: o.tenantId,
        articuloId: d.ArticuloId,
        sucursalId: pedido.DepositoId,
        cantidad: pedida,
      });
      await tx.detallePedidoB2B.update({
        where: { Id: d.Id },
        data: { CantidadReservada: reservada, CantidadEntregada: null },
      });
      const falta = redondearCantidad(pedida - reservada);
      if (falta > 0 && d.Articulo.DescuentaStock) {
        sinReserva.push(`${textoCantidad(falta)} de ${d.DescripcionSnapshot}`);
      }
    }

    if (pedido.RemitoComprobanteId !== null) {
      await anularRemitoEntrega(tx, {
        tenantId: o.tenantId,
        comprobanteId: pedido.RemitoComprobanteId,
      });
    }
    const ahora = new Date();
    await transicionarPedido(tx, {
      pedidoId: pedido.Id,
      tenantId: o.tenantId,
      tenantLado: "PROVEEDOR",
      accion: "DESHACER_ENTREGA",
      usuarioId: o.usuarioId,
      comprobanteId: pedido.RemitoComprobanteId,
      detalle: esAutoventa
        ? "Se deshizo la autoventa"
        : `Se deshizo la entrega en el momento${
            sinReserva.length > 0 ? `. Sin reserva (a reponer): ${sinReserva.join(", ")}` : ""
          }`,
      datos: {
        EntregadoEnCalle: false,
        FechaEntregaCalle: null,
        EntregadoPorUsuarioId: null,
        CargaPreventistaId: null,
        RemitoComprobanteId: null,
        PapelesPendientes: false,
        FechaPapelesEntregados: null,
        FechaReserva: esAutoventa ? null : ahora,
        ReservaVenceEn: esAutoventa ? null : await calcularReservaVenceEn(tx, o.tenantId, ahora),
        ReservaVencida: false,
      },
    });
    if (esAutoventa) {
      await devolverTope(tx, { proveedorTenantId: o.tenantId, pedidoId: pedido.Id });
      // La plata sigue a rendir: si se la devolvieron al cliente, el cajero anula el cobro
      await resolverCobrosDelPedido(tx, {
        tenantId: o.tenantId,
        pedidoId: pedido.Id,
        facturaId: null,
      });
    }
    return {
      id: input.id,
      pedidoId: input.pedidoId,
      numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
      cancelado: esAutoventa,
      sinReserva,
      tiendaTenantId: esAutoventa ? pedido.TiendaTenantId : null,
      avisarA: pedido.EntregadoPorUsuarioId,
    };
  });

  if (avisarA !== null) {
    await notificarUsuarios(o.tenantId, [avisarA], {
      tipo: "WARNING",
      titulo: respuesta.cancelado
        ? `Se deshizo la autoventa ${respuesta.numeroTexto}`
        : `Se deshizo la entrega del pedido ${respuesta.numeroTexto}`,
      mensaje: "La mercadería vuelve a estar en tu carga y el remito quedó anulado",
      accionUrl: `/calle/pedidos/${input.pedidoId}`,
      entidadTipo: "PEDIDO_B2B",
      entidadId: String(input.pedidoId),
    });
  }
  if (tiendaTenantId !== null) {
    await notificarAdministradores(tiendaTenantId, {
      tipo: "WARNING",
      titulo: `Compra ${respuesta.numeroTexto} cancelada`,
      mensaje: "El proveedor deshizo la venta y anuló el remito de entrega",
      accionUrl: `/compras/marketplace/pedidos/${input.pedidoId}`,
      entidadTipo: "PEDIDO_B2B",
      entidadId: String(input.pedidoId),
    });
  }
  return respuesta;
}
