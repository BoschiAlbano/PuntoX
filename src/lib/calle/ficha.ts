/**
 * Ficha del cliente en la calle (SPEC-CALLE-002 D4): datos, cuenta, historial y promociones que
 * le tocan. Solo clientes de la cartera del usuario (R1).
 */
import prisma from "@/DB/prisma";
import { hoyArgentina } from "@/lib/cuentaCorriente";
import { AppErrorClass } from "@/lib/errors/types";
import { promocionesPorProveedor } from "@/lib/marketplace/promocionesVigentes";
import { condicionesPermitidas, contextoInterno, type ContextoPedido } from "@/lib/pedidos/carrito";
import { textoEstado } from "@/lib/pedidos/estado";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import { creditoDisponible, leerSituacionCliente } from "@/lib/pedidos/revision";
import { listarCartera } from "@/lib/preventa/cartera";
import { SELECT_NOMBRE_USUARIO, nombreDeUsuario } from "@/lib/preventa/preventistas";
import { fechaDbAString } from "@/lib/utils/rangoFechas";
import {
  numeroDeLaFactura,
  SELECT_COMPROBANTE_PEDIDO,
  tipoDeLaFactura,
} from "@/lib/pedidos/facturaDelPedido";
import { clienteDeMiCartera, type ContextoCalle } from "./contexto";
import { pedidosPreviosDe } from "./ruta";

const VISITAS_EN_FICHA = 5;
/** Artículos que se nombran de cada promoción; del resto se dice cuántos son. */
const ARTICULOS_POR_PROMOCION = 5;

/** Promociones vigentes para este cliente, con algunos de sus artículos. */
async function promocionesDelCliente(ctx: ContextoCalle, contexto: ContextoPedido) {
  const porArticulo = (
    await promocionesPorProveedor(prisma, {
      proveedores: [
        {
          proveedorTenantId: ctx.tenantId,
          cliente: {
            personaClienteId: contexto.personaClienteId,
            listaId: contexto.lista.Id,
            sucursalVinculoId: contexto.vinculo?.sucursalEntregaId ?? null,
          },
        },
      ],
    })
  ).get(Number(ctx.tenantId));

  const promos = new Map<
    number,
    {
      id: number;
      nombre: string;
      hasta: string;
      porcentaje: number | null;
      articulos: { id: number; precioEspecial: number | null }[];
    }
  >();
  for (const [articuloId, { promociones }] of porArticulo ?? []) {
    for (const p of promociones) {
      const promo = promos.get(p.id) ?? {
        id: p.id,
        nombre: p.nombre,
        hasta: p.fechaHasta,
        porcentaje: p.porcentaje === null ? null : Number(p.porcentaje),
        articulos: [],
      };
      promo.articulos.push({
        id: articuloId,
        precioEspecial: p.precioEspecial === null ? null : Number(p.precioEspecial),
      });
      promos.set(p.id, promo);
    }
  }
  const lista = [...promos.values()].map((p) => ({
    ...p,
    articulos: p.articulos.slice(0, ARTICULOS_POR_PROMOCION),
    otrosArticulos: Math.max(p.articulos.length - ARTICULOS_POR_PROMOCION, 0),
  }));
  const ids = [...new Set(lista.flatMap((p) => p.articulos.map((a) => a.id)))];
  const articulos = ids.length
    ? await prisma.articulo.findMany({
        where: { TenantId: ctx.tenantId, Id: { in: ids.map(BigInt) } },
        select: { Id: true, Descripcion: true },
      })
    : [];
  const nombres = new Map(articulos.map((a) => [Number(a.Id), a.Descripcion]));
  return lista.map((p) => ({
    ...p,
    articulos: p.articulos.map((a) => ({ ...a, descripcion: nombres.get(a.id) ?? "Artículo" })),
  }));
}

export async function leerFicha(ctx: ContextoCalle, id: number) {
  const clienteId = await clienteDeMiCartera(prisma, ctx, id);
  const hoy = hoyArgentina();
  const delCliente = { ProveedorTenantId: ctx.tenantId, PersonaClienteId: clienteId };

  const [cartera, cliente, situacion, pedido, visitas, previos, contexto, perfil, papeles] = await Promise.all([
    listarCartera(ctx.tenantId, { Id: id, page: 1, limit: 1 }),
    prisma.persona_Cliente.findUniqueOrThrow({
      where: { Id: clienteId },
      select: { ActivarCtaCte: true, TieneLimiteCompra: true, MontoMaximoCtaCte: true },
    }),
    leerSituacionCliente(prisma, ctx.tenantId, clienteId, hoy),
    prisma.pedidoB2B.findFirst({
      where: delCliente,
      orderBy: { Id: "desc" },
      select: { Id: true, NumeroPedido: true, Estado: true, Total: true, FechaCreacion: true },
    }),
    prisma.visita.findMany({
      where: { TenantId: ctx.tenantId, PersonaClienteId: clienteId },
      orderBy: { FechaHora: "desc" },
      take: VISITAS_EN_FICHA,
      select: {
        Id: true,
        Fecha: true,
        FechaHora: true,
        Resultado: true,
        MotivoSinPedido: true,
        Notas: true,
        PreventistaUsuarioId: true,
        FotoPath: true,
        Preventista: { select: SELECT_NOMBRE_USUARIO },
      },
    }),
    pedidosPreviosDe(prisma, ctx.tenantId, [clienteId], hoy),
    // Sin lista de precios no se le puede vender, pero la ficha se ve igual y dice por qué
    contextoInterno(prisma, { proveedorTenantId: ctx.tenantId, clienteId }).catch((e: unknown) => {
      if (e instanceof AppErrorClass && e.statusCode === 409) return e.message;
      throw e;
    }),
    prisma.perfilProveedor.findUnique({
      where: { TenantId: ctx.tenantId },
      select: { PreventistaCobra: true },
    }),
    prisma.pedidoB2B.findMany({
      where: { ...delCliente, EntregadoEnCalle: true, PapelesPendientes: true },
      orderBy: { Id: "asc" },
      select: {
        Id: true,
        NumeroPedido: true,
        RemitoEntrega: { select: { Numero: true } },
        AvisoFacturaPendiente: true,
        ComprobanteVenta: { select: SELECT_COMPROBANTE_PEDIDO },
      },
    }),
  ]);
  const fila = cartera.filas[0];
  const pedible = typeof contexto === "string" ? null : contexto;
  const { estadoCta, enCursoCtaCte } = situacion;
  const deHoy = visitas.find(
    (v) => fechaDbAString(v.Fecha) === hoy && v.PreventistaUsuarioId === ctx.usuarioId,
  );

  return {
    id,
    nombre: fila.nombre,
    documento: fila.documento,
    direccion: fila.direccion,
    localidad: fila.localidad.nombre,
    telefono: fila.telefono,
    linkMaps: fila.linkMaps,
    /** Para avisar "estás a 1,2 km" antes de guardar la visita (D6) */
    ubicacion:
      fila.latitud !== null && fila.longitud !== null
        ? { latitud: fila.latitud, longitud: fila.longitud }
        : null,
    horarioAtencion: fila.horarioAtencion,
    observaciones: fila.observaciones,
    vinculo: fila.vinculo,
    cuenta: {
      activa: cliente.ActivarCtaCte,
      saldo: estadoCta.saldo,
      vencido: estadoCta.vencido,
      diasAtraso: estadoCta.diasAtraso,
      /** `null`: sin cuenta corriente o sin límite */
      creditoDisponible:
        cliente.ActivarCtaCte && cliente.TieneLimiteCompra
          ? creditoDisponible({
              limite: cliente.MontoMaximoCtaCte,
              saldo: estadoCta.saldo,
              enCursoCtaCte,
            })
          : null,
      condicionesPago: pedible ? condicionesPermitidas(pedible) : [],
    },
    /** "Los preventistas pueden cobrar" (SPEC-CALLE-003 D7) */
    puedeCobrar: perfil?.PreventistaCobra ?? false,
    /** Por qué no se le puede tomar un pedido; `null` si se puede */
    motivoSinPedido: typeof contexto === "string" ? contexto : null,
    ultimoPedido: pedido && {
      id: Number(pedido.Id),
      numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
      estadoTexto: textoEstado(pedido.Estado),
      total: Number(pedido.Total),
      fecha: pedido.FechaCreacion,
    },
    /** "Llevar en papel" (SPEC-CALLE-002 D15): el remito y, cuando esté lista, la factura */
    papeles: papeles.map((p) => ({
      pedidoId: Number(p.Id),
      numeroTexto: formatearNumeroPedido(p.NumeroPedido),
      remitoNumero: p.RemitoEntrega?.Numero ?? null,
      factura:
        p.ComprobanteVenta && !p.AvisoFacturaPendiente
          ? `${tipoDeLaFactura(p.ComprobanteVenta)} ${numeroDeLaFactura(p.ComprobanteVenta)}`
          : null,
    })),
    pedidosPrevios: previos.get(id) ?? [],
    visitas: visitas.map((v) => ({
      id: Number(v.Id),
      fechaHora: v.FechaHora,
      resultado: v.Resultado,
      motivo: v.MotivoSinPedido,
      notas: v.Notas,
      preventista: nombreDeUsuario(v.Preventista),
    })),
    /** La de hoy, para seguir editándola */
    visitaDeHoy: deHoy
      ? {
          resultado: deHoy.Resultado,
          motivo: deHoy.MotivoSinPedido,
          notas: deHoy.Notas,
          tieneFoto: deHoy.FotoPath !== null,
        }
      : null,
    promociones: pedible ? await promocionesDelCliente(ctx, pedible) : [],
  };
}

export type FichaCliente = Awaited<ReturnType<typeof leerFicha>>;
