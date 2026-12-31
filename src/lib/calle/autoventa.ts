/**
 * Autoventa (SPEC-CALLE-004): vender lo que lleva en la carga a un cliente que no había pedido. Es
 * un pedido que nace entregado (T3), con su remito y, si cobra, su recibo a rendir. No factura ni
 * toca la caja (R5): el stock sigue reservado para el pedido hasta que la caja lo facture.
 *
 * Orden de bloqueos: clave → perfil → carga → artículos → stock → remito → rendición → recibo.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { crearRemitoEntrega } from "@/lib/comprobantes/remitoEntrega";
import { estadoDeClientes, hoyArgentina } from "@/lib/cuentaCorriente";
import { aCentavos, validarCobro, type CobroEntrega } from "@/lib/entregas/parada";
import { AppErrorClass, createError, ErrorCode } from "@/lib/errors/types";
import { redondear2 } from "@/lib/marketplace/importes";
import {
  contextoInterno,
  type ContextoPedido,
  type Evaluacion,
  type RenglonEntrada,
} from "@/lib/pedidos/carrito";
import {
  crearPedidoAutoventa,
  enTransaccion,
  evaluarAutoventa,
  validacionDe,
} from "@/lib/pedidos/crearPedido";
import { formatearPesos } from "@/lib/pedidos/numero";
import { SIN_FACTURAR } from "@/lib/pedidos/revision";
import { clientesDeCartera, filtrosDePersona } from "@/lib/preventa/cartera";
import type { AutoventaInput, ValidarAutoventaInput } from "@/lib/validations/calle.schema";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { articulosParaPedido, filtroDeBusqueda, MAXIMO_RESULTADOS } from "./articulos";
import { bloquearCargaAbierta } from "./cargaPreventista";
import { empleadoDe } from "./cargas";
import { registrarCobroARendir } from "./cobro";
import { condicionesAutoventa } from "./condiciones";
import { tienePermiso, type ContextoCalle } from "./contexto";
import { detalleDeEntrega, moverALaReserva } from "./entrega";
import { quedaEnCarga } from "./loQueLleva";
import { unaSolaVez } from "./operacion";
import { avisar, nombrePropio, renglonesEnOrden } from "./pedido";
import { marcarVisitaConPedido } from "./visita";

type Tx = Prisma.TransactionClient;

export const MENSAJE_AUTOVENTA_APAGADA =
  "La venta desde el vehículo está apagada. El administrador la prende en Perfil comercial";
export const MOTIVO_AUTOVENTA_APAGADA = "AUTOVENTA_APAGADA";
const SIN_CARGA = "No tenés una carga abierta";

/** Lo del perfil que decide la venta; 403 con la opción apagada (R10). */
export async function perfilDeAutoventa(db: Tx, ctx: ContextoCalle) {
  const perfil = await db.perfilProveedor.findUnique({
    where: { TenantId: ctx.tenantId },
    select: { Autoventa: true, PreventistaCobra: true, DiasToleranciaDeudaVencida: true },
  });
  if (!perfil?.Autoventa) {
    throw createError.forbidden(MENSAJE_AUTOVENTA_APAGADA, { motivo: MOTIVO_AUTOVENTA_APAGADA });
  }
  // "Los preventistas pueden cobrar" no limita al repartidor ni a quien solo tiene autoventa
  const soloPreventista =
    tienePermiso(ctx, "calle_preventa:set") && !tienePermiso(ctx, "calle_reparto:set");
  return {
    tolerancia: perfil.DiasToleranciaDeudaVencida,
    puedeCobrar: soloPreventista ? perfil.PreventistaCobra : true,
  };
}

type PerfilDeAutoventa = Awaited<ReturnType<typeof perfilDeAutoventa>>;

/** Cualquier cliente activo del comercio, no solo los de su cartera (D4); si no, 404. */
async function clienteDelComercio(db: Tx, ctx: ContextoCalle, id: number) {
  const persona = await db.persona.findFirst({
    where: { ...clientesDeCartera(ctx.tenantId), Id: BigInt(id) },
    select: {
      Id: true,
      Persona_Cliente: {
        select: { Cartera: { select: { AltaRevisada: true, PreventistaUsuarioId: true } } },
      },
    },
  });
  if (!persona) throw createError.notFound("Cliente no encontrado");
  const cartera = persona.Persona_Cliente?.Cartera;
  return {
    id: persona.Id,
    altaRevisada: cartera?.AltaRevisada ?? true,
    esDeMiCartera: cartera?.PreventistaUsuarioId === ctx.usuarioId,
  };
}

type Cliente = Awaited<ReturnType<typeof clienteDelComercio>>;

/** 404 si alguno no es del comercio (R9). */
async function exigirArticulos(db: Tx, ctx: ContextoCalle, renglones: readonly RenglonEntrada[]) {
  const ids = renglones.map((r) => BigInt(r.articuloId));
  const propios = await db.articulo.count({ where: { TenantId: ctx.tenantId, Id: { in: ids } } });
  if (propios !== ids.length) throw createError.notFound("Uno de los artículos no existe");
}

const condicionesPara = (
  perfil: PerfilDeAutoventa,
  cliente: Cliente,
  { cliente: c, vinculo }: ContextoPedido,
  { situacion }: Evaluacion,
  total?: number,
) =>
  condicionesAutoventa({
    suspendido: vinculo?.estado === "SUSPENDIDO",
    cuentaActiva: c.activarCtaCte,
    tieneLimite: c.tieneLimiteCompra,
    limite: c.montoMaximoCtaCte,
    estadoCta: situacion.estadoCta,
    enCurso: situacion.enCursoCtaCte,
    tolerancia: perfil.tolerancia,
    altaRevisada: cliente.altaRevisada,
    puedeCobrar: perfil.puedeCobrar,
    total,
  });

/** Precios, total, lo que queda en la carga y cómo se puede cobrar, sin guardar nada. */
export async function validarAutoventa(ctx: ContextoCalle, input: ValidarAutoventaInput) {
  const perfil = await perfilDeAutoventa(prisma, ctx);
  const cliente = await clienteDelComercio(prisma, ctx, input.clienteId);
  await exigirArticulos(prisma, ctx, input.renglones);
  const { contexto, evaluacion } = await evaluarAutoventa(prisma, {
    proveedorTenantId: ctx.tenantId,
    usuarioId: ctx.usuarioId,
    clienteId: cliente.id,
    renglones: input.renglones,
    condicionPago: "CTA_CTE",
  });
  const { puedeGuardar, errores, renglones, total } = validacionDe(contexto, evaluacion);
  return {
    puedeGuardar,
    errores,
    renglones,
    total,
    cliente: { id: input.clienteId, nombre: contexto.cliente.nombre },
    condiciones: condicionesPara(perfil, cliente, contexto, evaluacion, total),
  };
}

export type ValidacionAutoventa = Awaited<ReturnType<typeof validarAutoventa>>;

/** El total que vio el vendedor tiene que ser el de ahora: ya puede haber cobrado. */
function controlarTotal(total: number, totalVisto: number) {
  if (aCentavos(total) === aCentavos(totalVisto)) return;
  throw new AppErrorClass(
    ErrorCode.PRECIOS_CAMBIARON,
    `Cambiaron los precios o una promoción: el total ahora es ${formatearPesos(total)}. Revisalo y volvé a confirmar`,
    409,
    { totalVisto, total },
  );
}

/** D7, R3, R4: la condición se permite y, al contado, se cobra todo. */
function controlarPago(
  p: { condicion: AutoventaInput["condicion"]; cobro?: CobroEntrega; total: number },
  condiciones: ReturnType<typeof condicionesAutoventa>,
) {
  const permitida = p.condicion === "CTA_CTE" ? condiciones.ctaCte : condiciones.contado;
  if (!permitida) {
    throw createError.validation(condiciones.motivo!, { codigo: "CONDICION_NO_PERMITIDA", condiciones });
  }
  if (p.cobro) {
    if (!condiciones.contado) {
      throw createError.forbidden("Los preventistas no pueden cobrar en este comercio");
    }
    validarCobro(p.cobro, "CONTRA_ENTREGA");
  }
  const falta = aCentavos(p.total) - aCentavos(p.cobro?.monto ?? 0);
  if (p.condicion === "CONTADO" && falta > 0) {
    throw createError.validation(`Faltan ${formatearPesos(falta / 100)} para el total`, {
      codigo: "FALTA_COBRAR",
      falta: falta / 100,
    });
  }
}

/** Registra la venta una sola vez. Reintentar con la misma clave devuelve la misma (R7). */
export async function registrarAutoventa(ctx: ContextoCalle, input: AutoventaInput) {
  const cobro: CobroEntrega | undefined = input.cobro;
  let contexto: ContextoPedido | null = null;
  const { respuesta, repetida } = await enTransaccion(prisma, async (tx) =>
    unaSolaVez(
      tx,
      ctx,
      {
        clave: input.clave,
        tipo: "AUTOVENTA",
        contenido: [
          input.clienteId,
          renglonesEnOrden(input.renglones),
          input.condicion,
          cobro?.formasPago.map((f) => [f.tipoPago, f.monto]) ?? null,
          input.quierePapeles,
        ],
      },
      async () => {
        // El perfil primero: dos ventas a la vez no usan el mismo crédito, ni se cruza con apagarla
        await tx.$queryRaw`SELECT "TenantId" FROM "PerfilProveedor" WHERE "TenantId" = ${ctx.tenantId} FOR NO KEY UPDATE`;
        const perfil = await perfilDeAutoventa(tx, ctx);
        const cliente = await clienteDelComercio(tx, ctx, input.clienteId);
        const carga = await bloquearCargaAbierta(tx, ctx.tenantId, ctx.usuarioId);
        if (!carga) throw createError.validation(SIN_CARGA);
        await exigirArticulos(tx, ctx, input.renglones);

        let remito = { numero: 0, total: 0 };
        const creado = await crearPedidoAutoventa(
          tx,
          {
            proveedorTenantId: ctx.tenantId,
            usuarioId: ctx.usuarioId,
            clienteId: cliente.id,
            renglones: input.renglones,
            condicionPago: input.condicion === "CONTADO" ? "CONTRA_ENTREGA" : "CTA_CTE",
          },
          async (c, evaluacion) => {
            const { armados, total } = evaluacion;
            controlarTotal(total, input.totalVisto);
            controlarPago(
              { condicion: input.condicion, cobro, total },
              condicionesPara(perfil, cliente, c, evaluacion, total),
            );
            const articulos = armados.map((r) => ({
              articuloId: BigInt(r.articuloId),
              descripcion: r.descripcion,
              // Lo que no controla stock no sale de la carga ni queda reservado
              entregada: r.articulo?.descuentaStock ? r.cantidad : 0,
              reservadaAntes: 0,
            }));
            await moverALaReserva(tx, {
              tenantId: ctx.tenantId,
              depositoId: carga.sucursalId,
              cargaId: carga.id,
              articulos,
            });
            const emitido = await crearRemitoEntrega(tx, {
              tenantId: ctx.tenantId,
              usuarioId: ctx.usuarioId,
              empleadoId: await empleadoDe(tx, ctx),
              sucursalId: carga.sucursalId,
              clienteId: cliente.id,
              renglones: armados.flatMap((r) =>
                r.tramos.map((t) => ({
                  articuloId: BigInt(r.articuloId),
                  cantidad: t.cantidad,
                  precioUnitario: t.precioUnitario,
                })),
              ),
            });
            remito = emitido;
            return {
              reservados: new Map(articulos.map((a) => [Number(a.articuloId), a.entregada])),
              datos: {
                CargaPreventistaId: carga.id,
                RemitoComprobanteId: emitido.comprobanteId,
                PapelesPendientes: input.quierePapeles,
              },
              detalle: detalleDeEntrega(emitido.numero, armados),
            };
          },
        );
        contexto = creado.contexto;
        const { id, numeroTexto, total } = creado.pedido;
        const recibo = cobro
          ? await registrarCobroARendir(tx, {
              tenantId: ctx.tenantId,
              usuarioId: ctx.usuarioId,
              sucursalId: ctx.deposito.id,
              clienteId: cliente.id,
              cobro,
              pedidoId: BigInt(id),
              // Lo que supera el total es otro recibo, a cuenta (R4)
              esperaHasta: total,
            })
          : null;
        if (cliente.esDeMiCartera) {
          await marcarVisitaConPedido(tx, ctx, {
            clienteId: cliente.id,
            pedidoId: BigInt(id),
            ubicacion: input.ubicacion,
          });
        }
        return {
          pedidoId: id,
          numeroTexto,
          cliente: creado.contexto.cliente.nombre,
          total,
          remitoNumero: remito.numero,
          cobro: recibo,
        };
      },
    ),
  );

  if (!repetida && contexto) {
    const c: ContextoPedido = contexto;
    const vendedor = await nombrePropio(ctx);
    const total = formatearPesos(respuesta.total);
    const cobrado = respuesta.cobro
      ? redondear2(respuesta.cobro.aplicado + respuesta.cobro.excedente)
      : 0;
    await avisar(ctx, c, respuesta.pedidoId, {
      proveedor: {
        tipo: "INFO",
        titulo: `Autoventa ${respuesta.numeroTexto}: falta facturarla`,
        mensaje: `${vendedor} le vendió a ${respuesta.cliente} por ${total}${
          cobrado > 0 ? ` y cobró ${formatearPesos(cobrado)}` : ", a cuenta corriente"
        }`,
      },
      tienda: {
        tipo: "INFO",
        titulo: `Compra ${respuesta.numeroTexto} entregada en el momento`,
        mensaje: `${vendedor}, de ${c.proveedorNombre}, te vendió y entregó mercadería por ${total}. Falta la factura`,
      },
    });
  }
  return { ...respuesta, repetida };
}

export type AutoventaRegistrada = Awaited<ReturnType<typeof registrarAutoventa>>;

/* ------------------------------ Artículos ------------------------------ */

/**
 * Lo que puede vender: lo que le queda en la carga y lo que no controla stock, con el precio del
 * cliente. Sin carga abierta, `carga: null`.
 */
export async function articulosDeAutoventa(ctx: ContextoCalle, clienteId: number, q: string) {
  await perfilDeAutoventa(prisma, ctx);
  const cliente = await clienteDelComercio(prisma, ctx, clienteId);
  const carga = await prisma.cargaPreventista.findFirst({
    where: { TenantId: ctx.tenantId, PreventistaUsuarioId: ctx.usuarioId, Estado: "ABIERTA" },
    select: {
      Id: true,
      Numero: true,
      Renglones: { select: { ArticuloId: true, CantidadSalida: true, CantidadEntregada: true } },
    },
  });
  if (!carga) return { carga: null, articulos: [], exactoId: null };

  const conAlgo = carga.Renglones.filter((r) => quedaEnCarga(r) > 0).map((r) => r.ArticuloId);
  const buscar = (where: Prisma.ArticuloWhereInput, take?: number) =>
    prisma.articulo.findMany({
      where: {
        TenantId: ctx.tenantId,
        EstaEliminado: false,
        TipoVenta: "UNIDAD",
        EsCombo: false,
        ...where,
        ...(q && { OR: filtroDeBusqueda(q) }),
      },
      orderBy: [{ Descripcion: "asc" }, { Id: "asc" }],
      take,
      select: { Id: true, CodigoBarra: true },
    });
  const [llevados, sinStock, contexto] = await Promise.all([
    conAlgo.length ? buscar({ Id: { in: conAlgo } }) : [],
    buscar({ DescuentaStock: false, Id: { notIn: conAlgo } }, MAXIMO_RESULTADOS),
    contextoInterno(prisma, { proveedorTenantId: ctx.tenantId, clienteId: cliente.id }),
  ]);
  const encontrados = [...llevados, ...sinStock];
  const exacto = encontrados.find((a) => q !== "" && a.CodigoBarra === q);
  return {
    carga: { id: Number(carga.Id), numero: carga.Numero },
    articulos: await articulosParaPedido(
      ctx,
      contexto,
      encontrados.map((a) => ({ articuloId: Number(a.Id), cantidad: 1 })),
      "AUTOVENTA",
    ),
    exactoId: exacto ? Number(exacto.Id) : null,
  };
}

/* ------------------------------ Clientes ------------------------------ */

const SELECT_CLIENTE = {
  Id: true,
  Nombre: true,
  Apellido: true,
  Direccion: true,
  Telefono: true,
  Localidad: { select: { Descripcion: true } },
  Persona_Cliente: {
    select: {
      ActivarCtaCte: true,
      TieneLimiteCompra: true,
      MontoMaximoCtaCte: true,
      Cartera: { select: { AltaRevisada: true } },
    },
  },
} satisfies Prisma.PersonaSelect;

/** Los clientes con su deuda y cómo se les puede vender: una consulta por dato, no por cliente. */
async function clientesParaVender(db: Tx, ctx: ContextoCalle, where: Prisma.PersonaWhereInput, pagina = {}) {
  const perfil = await perfilDeAutoventa(db, ctx);
  const personas = await db.persona.findMany({
    where,
    orderBy: [{ Nombre: "asc" }, { Apellido: "asc" }, { Id: "asc" }],
    ...pagina,
    select: SELECT_CLIENTE,
  });
  const ids = personas.map((p) => p.Id);
  if (ids.length === 0) return [];
  const [estados, enCurso, suspendidos] = await Promise.all([
    estadoDeClientes(db, ctx.tenantId, ids, hoyArgentina()),
    db.pedidoB2B.groupBy({
      by: ["PersonaClienteId"],
      where: {
        ProveedorTenantId: ctx.tenantId,
        PersonaClienteId: { in: ids },
        ...SIN_FACTURAR,
      },
      _sum: { Total: true },
    }),
    db.vinculoComercial.findMany({
      where: { ProveedorTenantId: ctx.tenantId, PersonaClienteId: { in: ids }, Estado: "SUSPENDIDO" },
      select: { PersonaClienteId: true },
    }),
  ]);
  return personas.map((p) => {
    const estado = estados.get(p.Id.toString());
    const c = p.Persona_Cliente!;
    const altaRevisada = c.Cartera?.AltaRevisada ?? true;
    const vencido = estado?.vencido ?? 0;
    return {
      id: Number(p.Id),
      nombre: nombreCliente(p),
      direccion: p.Direccion,
      localidad: p.Localidad.Descripcion,
      telefono: p.Telefono,
      sinRevisar: !altaRevisada,
      vencido,
      condiciones: condicionesAutoventa({
        suspendido: suspendidos.some((v) => v.PersonaClienteId === p.Id),
        cuentaActiva: c.ActivarCtaCte,
        tieneLimite: c.TieneLimiteCompra,
        limite: Number(c.MontoMaximoCtaCte),
        estadoCta: { saldo: estado?.saldo ?? 0, vencido, diasAtraso: estado?.diasAtraso ?? 0 },
        enCurso: Number(enCurso.find((x) => x.PersonaClienteId === p.Id)?._sum.Total ?? 0),
        tolerancia: perfil.tolerancia,
        altaRevisada,
        puedeCobrar: perfil.puedeCobrar,
      }),
    };
  });
}

export type ClienteParaVender = Awaited<ReturnType<typeof clientesParaVender>>[number];

/** Busca entre todos los clientes activos del comercio (D4). */
export async function buscarClientesAutoventa(
  ctx: ContextoCalle,
  f: { q?: string; page: number; limit: number },
) {
  const where = filtrosDePersona(ctx.tenantId, { q: f.q });
  const [total, filas] = await Promise.all([
    prisma.persona.count({ where }),
    clientesParaVender(prisma, ctx, where, { skip: (f.page - 1) * f.limit, take: f.limit }),
  ]);
  return { total, filas };
}

/** Uno solo, para seguir con la venta; `null` si está dado de baja. */
export async function clienteParaVender(db: Tx, ctx: ContextoCalle, id: bigint) {
  const [cliente] = await clientesParaVender(db, ctx, { ...clientesDeCartera(ctx.tenantId), Id: id });
  return cliente ?? null;
}
