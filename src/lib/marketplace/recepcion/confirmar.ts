/**
 * "Confirmar recepción" de la tienda (SPEC-PROV-009, PD6, D7 a D10, D19, R1 a R8).
 *
 * Quien tiene la caja de la sucursal de entrega confirma el pedido: se crea la compra con
 * `crearCompra()` (stock = recibido × factor, costo de D5, listas de precios, formas de pago),
 * las NC de la entrega pasan a ser NC de proveedor, se guardan las asociaciones y los campos de
 * recepción del pedido y queda el evento `RECEPCION_CONFIRMADA`. Todo en UNA transacción.
 *
 * Cómo se arma la transacción: `crearCompra()` abre la suya y toma antes que nada el lock de la
 * caja (`CAJA-3`). Entonces esta función lee y valida todo AFUERA (sin escribir) para fallar
 * rápido, y repite el bloqueo y la validación ADENTRO, en el gancho `alConfirmar` (misma
 * transacción que la compra y el stock): `SELECT … FOR UPDATE` del pedido de la tienda, relectura y
 * comparación con lo que se calculó afuera (si el proveedor tocó el pedido en el medio, 409) y
 * actualización condicional `RecepcionConfirmada = false` (R3). Si cualquier paso falla, no queda
 * ni la compra ni el stock ni la NC.
 *
 * "Marcar como recibido sin cargar la compra" (D19, `soloMarcarRecibido`): solo los campos del
 * pedido y el evento; no crea compra ni NC, no mueve stock ni caja y no exige caja.
 *
 * El vínculo NO se mira: se confirma con cualquier estado del vínculo (`VINC-3`). Los avisos al
 * proveedor los manda la T10 con lo que devuelve esta función; acá no se notifica nada.
 */
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../../prisma/generated/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { crearCompra, type DatosCompraParams } from "@/lib/compras/crearCompra";
import { crearNotaCreditoProveedor } from "@/lib/compras/notaCreditoProveedor";
import { createError } from "@/lib/errors/types";
import type { LineaPago } from "@/lib/pagos/medios";
import { resolverProveedorLocal } from "@/lib/vinculos/proveedorLocal";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { repartirTotal, unidadesQueEntran, type MotivoRecepcion } from "./calculos";
import {
  bloquearPedidoDeLaTienda,
  costoDelItem,
  exigirEstadoRecibible,
  exigirSinConfirmar,
  guardarAsociaciones,
  guardarRenglonesContados,
  observacionDeLaCompra,
  prepararRenglones,
  preciosNuevosDeLista,
  registrarEventoDeLaTienda,
  validarArticulosTienda,
  type ArticuloTiendaValidado,
  type ItemRecepcion,
  type PreparacionRecepcion,
  type RenglonEntrada,
} from "./comun";
import { leerFacturaDelPedido } from "./lectura";
import { mediosDeLosCobros, observacionNcProveedor } from "./pendientes";

type Db = Prisma.TransactionClient;

export interface ConfirmarRecepcionParams {
  /** Comercio de la sesión (nunca del body). */
  tiendaTenantId: bigint | number;
  usuarioId: bigint | number;
  empleadoId: bigint | number;
  /** Sucursal activa de la sesión: tiene que ser la de entrega del pedido (R7). */
  sucursalId: bigint | number;
  pedidoId: bigint | number;
  /** Un renglón por cada renglón facturado. Con `soloMarcarRecibido` es opcional. */
  renglones: readonly RenglonEntrada[];
  /** Cómo se paga la compra (D8): tienen que sumar el total de la factura. */
  formasPago: readonly Pick<LineaPago, "tipoPago" | "monto" | "tipoTarjeta">[];
  /** D19: marca el pedido como recibido sin crear la compra ni mover stock ni caja. */
  soloMarcarRecibido?: boolean;
}

/** Una diferencia informada al proveedor (D10). */
export interface DiferenciaInformada {
  detalleId: number;
  /** Artículo del proveedor. */
  articuloProveedorId: number;
  descripcion: string;
  /** En unidades del proveedor. */
  cantidad: number;
  motivo: MotivoRecepcion;
}

/** Lo que necesita quien llama (los avisos de la T10 y la respuesta de la ruta). */
export interface ResultadoConfirmacion {
  pedidoId: number;
  proveedorTenantId: number;
  /** Compra de la tienda; `null` con `soloMarcarRecibido`. */
  compraId: number | null;
  /** NC de proveedor creadas desde las NC de la entrega, en el orden en que se emitieron. */
  notasCreditoIds: number[];
  /** El pedido quedó con "Diferencia informada" (D10): hay que avisarle al proveedor. */
  diferenciaInformada: boolean;
  diferencias: DiferenciaInformada[];
  soloMarcarRecibido: boolean;
}

// ---------------------------------------------------------------------------
// Preparación (lecturas y validaciones, sin escribir)
// ---------------------------------------------------------------------------

interface Preparado extends PreparacionRecepcion {
  articulos: Map<number, ArticuloTiendaValidado>;
}

const centavos = (monto: number) => Math.round(monto * 100);

/** R7: la sucursal activa es la de entrega; si no, 400 con el nombre de la sucursal. */
async function exigirSucursalDeEntrega(
  db: Pick<Db, "sucursal">,
  entregaId: number | null,
  params: Pick<ConfirmarRecepcionParams, "tiendaTenantId" | "sucursalId">,
): Promise<void> {
  if (entregaId === null) throw createError.validation("El pedido no tiene sucursal de entrega");
  if (BigInt(entregaId) === BigInt(params.sucursalId)) return;
  const sucursal = await db.sucursal.findFirst({
    where: { Id: BigInt(entregaId), TenantId: BigInt(params.tiendaTenantId) },
    select: { Nombre: true },
  });
  throw createError.validation(
    `Cambiá a la sucursal ${sucursal?.Nombre ?? "de entrega"} para recibir este pedido`,
  );
}

/**
 * Lee el pedido y valida todo lo que se puede validar sin escribir (D1, D3, R3, R5, R7, R8).
 * `conRenglones: false` (marcar como recibido) acepta que no haya conteo.
 */
async function preparar(
  db: Db,
  params: ConfirmarRecepcionParams,
  opciones: { conCompra: boolean },
): Promise<Preparado> {
  const lectura = await leerFacturaDelPedido(db, params);
  exigirEstadoRecibible(lectura);
  exigirSinConfirmar(lectura);
  await exigirSucursalDeEntrega(db, lectura.pedido.sucursalEntregaId, params);
  const factura = lectura.factura;
  if (!factura) throw createError.conflict("El pedido todavía no tiene factura");

  const sinConteo = !opciones.conCompra && params.renglones.length === 0;
  const items = sinConteo
    ? []
    : prepararRenglones(lectura, factura, params.renglones, { exigirAsociacion: opciones.conCompra });

  const articulos = opciones.conCompra
    ? await validarArticulosTienda(
        db,
        params.tiendaTenantId,
        items.flatMap((i) => (i.articuloId === null ? [] : [i.articuloId])),
      )
    : new Map<number, ArticuloTiendaValidado>();
  return { lectura, factura, items, articulos };
}

/** Las formas de pago son válidas y suman el total de la factura (D8, R6). */
function validarFormasPago(formasPago: ConfirmarRecepcionParams["formasPago"], total: number): void {
  if (formasPago.length === 0) throw createError.validation("Elegí cómo se paga la compra");
  const tipos: number[] = Object.values(TIPO_PAGO);
  for (const f of formasPago) {
    if (!tipos.includes(f.tipoPago)) throw createError.validation("Medio de pago inválido");
    if (!Number.isFinite(f.monto) || f.monto <= 0) {
      throw createError.validation("Cada forma de pago tiene que ser mayor a cero");
    }
  }
  const suma = formasPago.reduce((s, f) => s + centavos(f.monto), 0);
  if (Math.abs(suma - centavos(total)) > 1) {
    throw createError.validation(
      `Las formas de pago ($${suma / 100}) tienen que sumar el total de la factura ($${total})`,
    );
  }
}

/** Datos de la compra (D7): cantidad facturada × factor, costo de D5 y stock por lo recibido (R2). */
function armarDatosCompra(
  prep: Preparado,
  proveedorId: number,
  formasPago: ConfirmarRecepcionParams["formasPago"],
): DatosCompraParams {
  // R6: los subtotales suman el total de la factura; el centavo que sobra va al último renglón
  const subtotales = repartirTotal(
    prep.items.map((i) => i.facturado.subtotalConDescuento),
    prep.factura.total,
  );
  return {
    proveedorId,
    fecha: new Date().toISOString(),
    formasPago: formasPago.map((f) => ({
      tipoPago: f.tipoPago,
      monto: f.monto,
      ...(f.tipoTarjeta ? { tipoTarjeta: f.tipoTarjeta } : {}),
    })),
    detalles: prep.items.map((item, i) => {
      const articulo = prep.articulos.get(item.articuloId as number) as ArticuloTiendaValidado;
      const factor = item.factor as number;
      const costo = costoDelItem(item);
      return {
        articuloId: articulo.id,
        codigo: String(articulo.codigo),
        descripcion: articulo.descripcion,
        cantidad: redondearCantidad(item.facturado.cantidad * factor),
        costoUnitario: costo,
        subtotal: subtotales[i],
        preciosListaActualizados: preciosNuevosDeLista({
          costo,
          precios: articulo.precios,
          elegidos: item.preciosLista,
        }).map((p) => ({
          ListaPrecioId: p.listaPrecioId,
          PorcentajeGanancia: p.porcentajeGanancia,
          PrecioFinal: p.precioFinal,
        })),
        cantidadStock: unidadesQueEntran(item.recibido, factor),
      };
    }),
  };
}

/** Huella de lo que condiciona la compra: si cambia entre afuera y adentro, el proveedor tocó el pedido. */
function huella(prep: Preparado, datos: DatosCompraParams | null): string {
  return JSON.stringify({
    estado: prep.lectura.pedido.estado,
    factura: [prep.factura.id, prep.factura.total],
    nc: prep.lectura.notasCredito.map((n) => [n.id, n.total]),
    porEmitir: prep.lectura.ncPorEmitir.map((n) => n.id),
    detalles:
      datos?.detalles.map((d) => [d.articuloId, d.cantidad, d.costoUnitario, d.subtotal, d.cantidadStock]) ?? null,
  });
}

// ---------------------------------------------------------------------------
// Lo que se escribe (siempre dentro de la transacción)
// ---------------------------------------------------------------------------

const ETIQUETA_MOTIVO: Record<MotivoRecepcion, string> = {
  FALTANTE: "faltante",
  ROTURA: "rotura",
  VENCIDO: "vencido",
  ERROR_PEDIDO: "error de pedido",
  OTRO: "otro motivo",
};

function diferenciasDe(items: readonly ItemRecepcion[]): DiferenciaInformada[] {
  return items
    .filter((i) => i.diferencia > 0 && i.motivo !== null)
    .map((i) => ({
      detalleId: i.detalle.detalleId,
      articuloProveedorId: i.detalle.articuloId,
      descripcion: i.detalle.descripcion,
      cantidad: i.diferencia,
      motivo: i.motivo as MotivoRecepcion,
    }));
}

/**
 * Campos de recepción del pedido, renglones contados y eventos (misma transacción que la compra).
 * Devuelve las diferencias informadas. El estado del pedido no cambia (la recepción son campos).
 */
async function cerrarPedido(
  tx: Db,
  params: ConfirmarRecepcionParams,
  prep: Preparado,
  compraId: bigint | null,
): Promise<DiferenciaInformada[]> {
  // D10: solo con el pedido entregado y por lo que no cubre una NC (en reparto no hay diferencia)
  const diferencias = prep.lectura.pedido.estado === "EN_REPARTO" ? [] : diferenciasDe(prep.items);
  const hayDiferencia = diferencias.length > 0;

  await guardarRenglonesContados(tx, params.pedidoId, prep.items);

  // R3: actualización condicional; si otra confirmación llegó primero, 0 filas
  const { count } = await tx.pedidoB2B.updateMany({
    where: {
      Id: BigInt(params.pedidoId),
      TiendaTenantId: BigInt(params.tiendaTenantId),
      RecepcionConfirmada: false,
    },
    data: {
      RecepcionConfirmada: true,
      FechaRecepcion: new Date(),
      UsuarioRecepcionId: BigInt(params.usuarioId),
      ...(compraId !== null ? { ComprobanteCompraId: compraId } : {}),
      ...(hayDiferencia ? { EstadoDiferencia: "INFORMADA" as const } : {}),
    },
  });
  if (count === 0) throw createError.conflict("Este pedido ya se recibió");

  await registrarEventoDeLaTienda(tx, {
    tiendaTenantId: params.tiendaTenantId,
    pedidoId: params.pedidoId,
    accion: "RECEPCION_CONFIRMADA",
    usuarioId: params.usuarioId,
    detalle: compraId === null ? "La tienda marcó el pedido como recibido" : "La tienda confirmó la recepción",
  });
  if (hayDiferencia) {
    const texto = diferencias
      .map((d) => `${d.descripcion}: ${d.cantidad} (${ETIQUETA_MOTIVO[d.motivo]})`)
      .join("; ");
    await registrarEventoDeLaTienda(tx, {
      tiendaTenantId: params.tiendaTenantId,
      pedidoId: params.pedidoId,
      accion: "DIFERENCIA_INFORMADA",
      usuarioId: params.usuarioId,
      detalle: `La tienda informó una diferencia: ${texto}`,
    });
  }
  return diferencias;
}

/**
 * D9: cada NC o devolución que el proveedor ya emitió en la entrega pasa a ser una NC de
 * proveedor de la tienda, en unidades de la tienda (cantidad × factor) y con el monto de la NC.
 * No mueve stock. Su observación lleva `[nc:ID]` para saber qué NC ya se registró (R11).
 */
async function crearNotasCredito(
  tx: Db,
  params: ConfirmarRecepcionParams,
  prep: Preparado,
  compra: { id: bigint; proveedorLocalId: number; proveedorNombre: string },
): Promise<number[]> {
  const porArticuloProveedor = new Map(
    prep.items.map((i) => [i.detalle.articuloId, { articuloId: i.articuloId as number, factor: i.factor as number }]),
  );
  const ids: number[] = [];
  for (const nc of prep.lectura.notasCredito) {
    if (nc.total <= 0) continue;
    const renglones = nc.renglones.filter((r) => r.articuloId !== null);
    const subtotales = repartirTotal(
      renglones.map((r) => r.subtotalConDescuento),
      nc.total,
    );
    const creada = await crearNotaCreditoProveedor({
      tx,
      tenantId: params.tiendaTenantId,
      usuarioId: BigInt(params.usuarioId),
      empleadoId: BigInt(params.empleadoId),
      sucursalId: BigInt(params.sucursalId),
      proveedorId: compra.proveedorLocalId,
      compraOrigenId: compra.id,
      pedidoB2BId: params.pedidoId,
      observacion: observacionNcProveedor({
        numero: nc.numeroTexto,
        proveedor: compra.proveedorNombre,
        ncId: nc.id,
      }),
      renglones: renglones.map((r, i) => {
        const asociado = porArticuloProveedor.get(r.articuloId as number);
        if (!asociado) {
          throw createError.validation(
            `La nota de crédito ${nc.numeroTexto} tiene un artículo que no está en el pedido`,
          );
        }
        return {
          articuloId: asociado.articuloId,
          cantidad: redondearCantidad(r.cantidad * asociado.factor),
          subtotal: subtotales[i],
        };
      }),
      total: nc.total,
      fecha: nc.fecha,
    });
    ids.push(Number(creada.Id));
  }
  return ids;
}

// ---------------------------------------------------------------------------
// Confirmar
// ---------------------------------------------------------------------------

/** El `Proveedor` local del comercio proveedor (D7, E4): existente, o lo asocia o crea (spec 6). */
async function proveedorLocalDe(
  tiendaTenantId: bigint | number,
  proveedorTenantId: number,
): Promise<{ id: number; nombre: string }> {
  const buscar = () =>
    prisma.proveedor.findFirst({
      where: {
        TenantId: BigInt(tiendaTenantId),
        ProveedorTenantId: BigInt(proveedorTenantId),
        EstaEliminado: false,
      },
      select: { Id: true, RazonSocial: true },
    });
  let proveedor = await buscar();
  if (!proveedor) {
    await resolverProveedorLocal(prisma, {
      tiendaTenantId,
      proveedorTenantId,
      eleccion: { crear: {} },
    });
    proveedor = await buscar();
  }
  if (!proveedor) throw createError.notFound("Proveedor no encontrado");
  return { id: Number(proveedor.Id), nombre: proveedor.RazonSocial };
}

/**
 * Confirma la recepción del pedido (D7 a D10) o, con `soloMarcarRecibido`, lo marca como recibido
 * sin cargar la compra (D19).
 *
 * Errores: 404 (pedido de otra tienda), 409 (estado, ya recibido, el pedido cambió, caja
 * cerrada o ajena), 400 (sucursal equivocada, renglón sin asociar, lo recibido, formas de pago,
 * artículo inválido) y el error de caja de siempre si no hay caja abierta usable (403/409).
 */
export async function confirmarRecepcion(params: ConfirmarRecepcionParams): Promise<ResultadoConfirmacion> {
  if (params.soloMarcarRecibido) return marcarComoRecibido(params);

  // Afuera: se lee y se valida todo sin escribir
  const prep = await preparar(prisma, params, { conCompra: true });
  validarFormasPago(params.formasPago, prep.factura.total);
  const proveedor = await proveedorLocalDe(params.tiendaTenantId, prep.lectura.pedido.proveedorTenantId);
  const datos = armarDatosCompra(prep, proveedor.id, params.formasPago);
  const huellaAfuera = huella(prep, datos);

  const salida: { resultado?: ResultadoConfirmacion } = {};
  await crearCompra({
    tenantId: params.tiendaTenantId,
    usuarioId: BigInt(params.usuarioId),
    empleadoId: BigInt(params.empleadoId),
    sucursalId: BigInt(params.sucursalId),
    datos,
    operacionPago: "RECEPCION",
    // El proveedor ya cobró con estos medios: valen aunque la tienda los tenga deshabilitados
    mediosPermitidos: mediosDeLosCobros(prep.lectura.cobros),
    pedidoB2BId: params.pedidoId,
    observacion: observacionDeLaCompra(prep.factura, proveedor.nombre),
    alConfirmar: async (tx, comprobante) => {
      // Adentro (misma transacción que la compra y el stock): bloquea y vuelve a validar
      await bloquearPedidoDeLaTienda(tx, params);
      const adentro = await preparar(tx, params, { conCompra: true });
      const datosAdentro = armarDatosCompra(adentro, proveedor.id, params.formasPago);
      if (huella(adentro, datosAdentro) !== huellaAfuera) {
        throw createError.conflict(
          "El pedido cambió mientras lo confirmabas: abrilo de nuevo y revisá los números",
        );
      }

      const notasCreditoIds = await crearNotasCredito(tx, params, adentro, {
        id: comprobante.Id,
        proveedorLocalId: proveedor.id,
        proveedorNombre: proveedor.nombre,
      });
      await guardarAsociaciones(tx, {
        tiendaTenantId: params.tiendaTenantId,
        proveedorTenantId: adentro.lectura.pedido.proveedorTenantId,
        items: adentro.items,
      });
      const diferencias = await cerrarPedido(tx, params, adentro, comprobante.Id);

      salida.resultado = {
        pedidoId: Number(params.pedidoId),
        proveedorTenantId: adentro.lectura.pedido.proveedorTenantId,
        compraId: Number(comprobante.Id),
        notasCreditoIds,
        diferenciaInformada: diferencias.length > 0,
        diferencias,
        soloMarcarRecibido: false,
      };
    },
  });
  if (!salida.resultado) throw createError.internal("La recepción no se pudo completar");
  return salida.resultado;
}

/**
 * D19: marca el pedido como recibido sin cargar la compra. Solo campos del pedido y evento: no
 * hay compra, NC, stock, costos ni caja, y por eso no se exige caja. Si viene el conteo, se
 * valida igual (R8) y se guarda lo recibido; no se tocan las asociaciones.
 */
async function marcarComoRecibido(params: ConfirmarRecepcionParams): Promise<ResultadoConfirmacion> {
  return prisma.$transaction(
    async (tx) => {
      await configurarTimeoutLocks(tx);
      await bloquearPedidoDeLaTienda(tx, params);
      const prep = await preparar(tx, params, { conCompra: false });
      const diferencias = await cerrarPedido(tx, params, prep, null);
      return {
        pedidoId: Number(params.pedidoId),
        proveedorTenantId: prep.lectura.pedido.proveedorTenantId,
        compraId: null,
        notasCreditoIds: [],
        diferenciaInformada: diferencias.length > 0,
        diferencias,
        soloMarcarRecibido: true,
      };
    },
    { timeout: 30000 },
  );
}
