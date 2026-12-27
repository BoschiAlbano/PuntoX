/**
 * Pantalla de recepción de la tienda (SPEC-PROV-009, PD4, D2): lo que ve quien abre "Confirmar
 * recepción" de un pedido. Arma, sin escribir nada:
 *
 * - arriba, la factura del proveedor, las NC (emitidas y por emitir), el estado de pago y el pago
 *   sugerido (D8);
 * - un renglón por cada renglón facturado, con lo facturado, entregado y recibido, el artículo
 *   de la tienda y el factor (D3, D4), las unidades que entran (R2), el costo nuevo (D5), los
 *   precios nuevos por lista (D6) y los avisos de costo (D17, R12);
 * - el conteo guardado (D15), si puede confirmar (R7, `CAJA-3`) y el aviso de compra parecida (D19).
 *
 * Los datos del proveedor salen solo de `lectura.ts` (`TIENDA-1`); lo demás es de la tienda.
 */
import type { Prisma } from "../../../../prisma/generated/prisma";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { permisoDeDominio } from "@/lib/caja/autorizacionCaja";
import { consultarSesionCaja, nombreResponsable } from "@/lib/caja/sesionCaja";
import { formatearPesos } from "@/lib/pedidos/numero";
import { redondear2 } from "../importes";
import { redondearCantidad } from "@/lib/stock/cantidad";
import {
  avisosDeCosto,
  cantidadDiferencia,
  costoPorUnidad,
  cubiertoPorRenglon,
  ESTADOS_RECIBIBLES,
  factorSugerido,
  facturadoPorArticulo,
  pagoSugerido,
  precioDelPedido,
  repartirFacturado,
  resolverAsociacion,
  unidadesQueEntran,
  type AvisoCosto,
  type AvisoPrecio,
  type FacturadoDelArticulo,
  type PagoSugerido,
  type ResultadoAsociacion,
} from "./calculos";
import { diaYMes, observacionDeLaCompra, preciosNuevosDeLista, type PrecioNuevoDeLista } from "./comun";
import {
  buscarCompraParecida,
  leerFacturaDelPedido,
  type CobroLeido,
  type FacturaLeida,
  type LecturaFactura,
  type NotaCreditoLeida,
  type NcPorEmitirLeida,
  type PedidoRecepcionLeido,
} from "./lectura";

type Db = Prisma.TransactionClient;

/** Días hacia atrás en los que se busca una compra del mismo total (D19). */
const DIAS_COMPRA_PARECIDA = 30;

export interface PantallaRecepcionParams {
  /** Comercio de la sesión (nunca del body). */
  tiendaTenantId: bigint | number;
  usuarioId: bigint | number;
  /** Sucursal activa de la sesión. */
  sucursalId: bigint | number;
  pedidoId: bigint | number;
  /** Solo para los tests: "ahora". */
  ahora?: Date;
}

export interface ArticuloTiendaPantalla {
  id: number;
  codigo: number;
  descripcion: string;
  codigoBarra: string;
  /** `PrecioCosto` actual. */
  precioCosto: number;
  precios: { listaPrecioId: number; lista: string; porcentajeGanancia: number; precioActual: number }[];
}

export interface RenglonPantalla {
  detalleId: number;
  articuloProveedor: {
    id: number;
    codigo: number;
    descripcion: string;
    codigoBarra: string;
    /** El código de barras lo inventó el sistema del proveedor: no sirve para asociar ni para crear el artículo (D3, D20). */
    codigoBarraGenerado: boolean;
    /** Alícuota de IVA de este renglón en la factura (21, 10.5…); `null` si no hay factura. Sirve para precargar "Crear artículo" (D20). */
    ivaPorcentaje: number | null;
    unidadVenta: { nombre: string; unidades: number };
  };
  /** En unidades del proveedor (cajas). */
  facturado: number;
  /** `null` todavía no se marcó la entrega. */
  entregado: number | null;
  /** Lo contado, o por defecto lo entregado (en reparto, lo facturado). */
  recibido: number;
  /** `true` si la tienda ya guardó el conteo de este renglón. */
  contado: boolean;
  /** Hasta cuánto se puede recibir (R8): lo entregado o, en reparto, lo facturado. */
  tope: number;
  /** Lo recibido es menos que el tope: hay que elegir un motivo. */
  pideMotivo: boolean;
  motivo: string | null;
  comentario: string | null;
  /** Lo que ya cubre una NC o devolución del proveedor (D10), en unidades del proveedor. */
  cubiertoPorNc: number;
  /** Lo que se informaría como diferencia (D10); 0 en reparto. */
  diferencia: number;
  /** `ASOCIACION`, `CODIGO_BARRAS` (sugerida) o `SIN_ASOCIAR` (D3). */
  asociacion: ResultadoAsociacion["origen"];
  articuloTienda: ArticuloTiendaPantalla | null;
  /** El factor con el que viene el renglón: el guardado o el sugerido (D4). */
  factor: number;
  factorSugerido: number;
  /** Lo que entra al stock de la tienda: recibido × factor (R2). */
  unidadesQueEntran: number;
  /** Subtotal facturado de este renglón, con el descuento prorrateado, y precio de la caja facturada. */
  subtotalFacturado: number;
  precioFacturado: number;
  /** Precio por caja del pedido (D17); con dos renglones del artículo, el promedio. */
  precioPedido: number;
  costoActual: number | null;
  /** D5. */
  costoNuevo: number;
  /** D6: el precio nuevo de cada lista con su porcentaje actual. */
  preciosNuevos: (PrecioNuevoDeLista & { lista: string })[];
  avisoCosto: AvisoCosto | null;
  avisoPrecio: AvisoPrecio | null;
}

export interface PantallaRecepcion {
  pedido: {
    id: number;
    estado: PedidoRecepcionLeido["estado"];
    enReparto: boolean;
    sucursalEntrega: { id: number; nombre: string } | null;
    recepcionConfirmada: boolean;
    fechaRecepcion: Date | null;
    comprobanteCompraId: number | null;
    estadoDiferencia: PedidoRecepcionLeido["estadoDiferencia"];
    comentarioRechazo: string | null;
  };
  /** El `Proveedor` local de la tienda (D7); `null` si todavía no existe (se crea al confirmar). */
  proveedor: { tenantId: number; local: { id: number; razonSocial: string } | null };
  factura: Pick<
    FacturaLeida,
    "id" | "tipoTexto" | "letra" | "esFiscal" | "numeroTexto" | "fecha" | "total"
  > | null;
  /** Cómo va a quedar la observación de la compra (D19, `TIENDA-7`). */
  observacionCompra: string | null;
  notasCredito: Pick<
    NotaCreditoLeida,
    "id" | "origen" | "esDevolucion" | "tipoTexto" | "numeroTexto" | "fecha" | "total"
  >[];
  ncPorEmitir: Pick<NcPorEmitirLeida, "id" | "esDevolucion" | "anulacion" | "esperaArca">[];
  estadoPago: LecturaFactura["estadoPago"];
  cobros: Pick<CobroLeido, "fecha" | "medio" | "tipoPago" | "monto">[];
  /** D8: por medio, y el resto a cuenta corriente. */
  pagoSugerido: PagoSugerido;
  /** `TIENDA-6`: el saldo según el proveedor. */
  saldoSegunProveedor: number;
  renglones: RenglonPantalla[];
  resumen: {
    renglones: number;
    sinAsociar: number;
    unidadesQueEntran: number;
    /** D17 (R12): artículos que suben o bajan más del 10 %, y los facturados a otro precio. */
    suben: number;
    bajan: number;
    preciosDistintos: number;
    /** "3 artículos suben más del 10 %"; `null` si ninguno sube. */
    textoSuben: string | null;
  };
  /** D15: lo que ya guardó la tienda. */
  conteo: { guardado: boolean; fecha: Date | null };
  /** Se puede confirmar con compra (R7, `CAJA-3`); si no, `motivoNoPuedeConfirmar` dice por qué. */
  puedeConfirmar: boolean;
  motivoNoPuedeConfirmar: string | null;
  /** D19: "Marcar como recibido sin cargar la compra" (no pide caja). */
  puedeMarcarRecibido: boolean;
  /** D15: se puede contar y guardar el conteo (sin caja). */
  puedeContar: boolean;
  /** D19: "Ya cargaste una compra de Distribuidora Norte por $36.000 el 05/12". */
  compraParecida: { compraId: number; texto: string } | null;
}

/** "1 artículo sube más del 10 %" / "3 artículos suben más del 10 %". */
function textoSuben(cantidad: number): string | null {
  if (cantidad === 0) return null;
  return cantidad === 1
    ? "1 artículo sube más del 10 %"
    : `${cantidad} artículos suben más del 10 %`;
}

/** Cuántos artículos distintos del proveedor hay (dos renglones del mismo cuentan una vez). */
const contarArticulos = (renglones: readonly RenglonPantalla[]): number =>
  new Set(renglones.map((r) => r.articuloProveedor.id)).size;

/** Arma la pantalla de recepción del pedido. 404 si no es de la tienda (R4). */
export async function armarPantallaRecepcion(
  tx: Db,
  params: PantallaRecepcionParams,
): Promise<PantallaRecepcion> {
  const tiendaTenantId = BigInt(params.tiendaTenantId);
  const lectura = await leerFacturaDelPedido(tx, params);
  const { pedido, factura } = lectura;
  const proveedorTenantId = BigInt(pedido.proveedorTenantId);
  const enReparto = pedido.estado === "EN_REPARTO";

  const [proveedorLocal, sucursalEntrega] = await Promise.all([
    tx.proveedor.findFirst({
      where: { TenantId: tiendaTenantId, ProveedorTenantId: proveedorTenantId, EstaEliminado: false },
      select: { Id: true, RazonSocial: true },
    }),
    pedido.sucursalEntregaId === null
      ? null
      : tx.sucursal.findFirst({
          where: { Id: BigInt(pedido.sucursalEntregaId), TenantId: tiendaTenantId },
          select: { Id: true, Nombre: true },
        }),
  ]);

  // --- Asociaciones (D3): la guardada, el código de barras, o sin asociar ----------------
  const recibibles = pedido.renglones.filter((r) => r.cantidadFacturada > 0);
  const asociaciones = recibibles.length
    ? await tx.asociacionArticuloProveedor.findMany({
        where: {
          TenantId: tiendaTenantId,
          ProveedorTenantId: proveedorTenantId,
          ArticuloProveedorId: { in: recibibles.map((r) => BigInt(r.articuloId)) },
        },
        select: { ArticuloProveedorId: true, ArticuloId: true, Factor: true },
      })
    : [];
  const guardada = new Map(asociaciones.map((a) => [Number(a.ArticuloProveedorId), a]));

  const codigos = [
    ...new Set(
      recibibles
        .filter((r) => !guardada.has(r.articuloId) && r.codigoBarra.trim() && !r.codigoBarraGenerado)
        .map((r) => r.codigoBarra.trim()),
    ),
  ];
  const conMismoCodigo = codigos.length
    ? await tx.articulo.findMany({
        where: {
          TenantId: tiendaTenantId,
          EstaEliminado: false,
          EsCombo: false,
          CodigoBarra: { in: codigos },
        },
        select: { Id: true, CodigoBarra: true },
      })
    : [];
  const articulosConCodigo = conMismoCodigo.map((a) => ({ id: Number(a.Id), codigoBarra: a.CodigoBarra }));

  const resueltas = new Map<number, ResultadoAsociacion>(
    recibibles.map((r) => {
      const g = guardada.get(r.articuloId);
      return [
        r.detalleId,
        resolverAsociacion({
          asociacion: g ? { articuloId: Number(g.ArticuloId), factor: Number(g.Factor) } : null,
          codigoBarra: r.codigoBarra,
          codigoBarraGenerado: r.codigoBarraGenerado,
          articulosTienda: articulosConCodigo,
        }),
      ];
    }),
  );

  // --- Los artículos de la tienda con su costo y precios ---------------------------------
  const idsArticulos = [
    ...new Set([...resueltas.values()].flatMap((a) => (a.articuloId === null ? [] : [a.articuloId]))),
  ];
  const articulosDb = idsArticulos.length
    ? await tx.articulo.findMany({
        where: {
          Id: { in: idsArticulos.map((id) => BigInt(id)) },
          TenantId: tiendaTenantId,
          EstaEliminado: false,
          EsCombo: false,
        },
        select: {
          Id: true,
          Codigo: true,
          Descripcion: true,
          CodigoBarra: true,
          PrecioCosto: true,
          Precios: {
            orderBy: { ListaPrecioId: "asc" },
            select: {
              ListaPrecioId: true,
              PorcentajeGanancia: true,
              PrecioFinal: true,
              ListaPrecio: { select: { Nombre: true, EstaEliminado: true } },
            },
          },
        },
      })
    : [];
  const articulosTienda = new Map<number, ArticuloTiendaPantalla>(
    articulosDb.map((a) => [
      Number(a.Id),
      {
        id: Number(a.Id),
        codigo: a.Codigo,
        descripcion: a.Descripcion,
        codigoBarra: a.CodigoBarra,
        precioCosto: Number(a.PrecioCosto),
        precios: a.Precios.filter((p) => !p.ListaPrecio.EstaEliminado).map((p) => ({
          listaPrecioId: Number(p.ListaPrecioId),
          lista: p.ListaPrecio.Nombre,
          porcentajeGanancia: Number(p.PorcentajeGanancia),
          precioActual: Number(p.PrecioFinal),
        })),
      },
    ]),
  );

  // --- Renglones ---------------------------------------------------------------------------
  const facturado = factura ? facturadoPorArticulo(factura.renglones) : new Map<number, FacturadoDelArticulo>();
  const partes = repartirFacturado(recibibles, facturado);
  const cubierto = cubiertoPorRenglon({
    renglones: recibibles,
    notasCredito: lectura.notasCredito,
    porEmitir: lectura.ncPorEmitir,
  });
  const renglones: RenglonPantalla[] = recibibles.map((r) => {
    const enFactura: FacturadoDelArticulo = facturado.get(r.articuloId) ?? {
      cantidad: r.cantidadFacturada,
      subtotal: redondear2(r.precioUnitario * r.cantidadFacturada),
      subtotalConDescuento: redondear2(r.precioUnitario * r.cantidadFacturada),
      precioUnitario: r.precioUnitario,
    };
    const resuelta = resueltas.get(r.detalleId) as ResultadoAsociacion;
    // Una asociación a un artículo que ya no sirve (baja o combo) se trata como sin asociar
    const articulo = resuelta.articuloId === null ? null : (articulosTienda.get(resuelta.articuloId) ?? null);
    const g = guardada.get(r.articuloId);
    const sugerido = factorSugerido({
      factorAsociacion: g ? Number(g.Factor) : null,
      unidadesPorBulto: r.unidadVenta.unidades,
    });
    const factor = resuelta.origen === "ASOCIACION" ? (resuelta.factor as number) : sugerido;

    const contado = r.cantidadRecibida !== null;
    const recibido = contado
      ? (r.cantidadRecibida as number)
      : enReparto
        ? r.cantidadFacturada
        : (r.cantidadEntregada ?? r.cantidadFacturada);
    const tope = redondearCantidad(enReparto ? r.cantidadFacturada : (r.cantidadEntregada ?? r.cantidadFacturada));
    const cubiertoPorNc = cubierto.get(r.detalleId) ?? 0;
    const precioPedido = precioDelPedido(recibibles, r.articuloId);
    const costoNuevo = costoPorUnidad({
      subtotalFacturado: enFactura.subtotalConDescuento,
      cantidadFacturada: enFactura.cantidad,
      factor,
    });
    const costoActual = articulo ? articulo.precioCosto : null;
    const avisos = avisosDeCosto({
      costoNuevo,
      costoActual,
      precioPedido,
      precioFacturado: factura ? enFactura.precioUnitario : null,
    });

    return {
      detalleId: r.detalleId,
      articuloProveedor: {
        id: r.articuloId,
        codigo: r.codigo,
        descripcion: r.descripcion,
        codigoBarra: r.codigoBarra,
        codigoBarraGenerado: r.codigoBarraGenerado,
        ivaPorcentaje: factura?.renglones.find((x) => x.articuloId === r.articuloId)?.iva ?? null,
        unidadVenta: r.unidadVenta,
      },
      facturado: r.cantidadFacturada,
      entregado: r.cantidadEntregada,
      recibido,
      contado,
      tope,
      pideMotivo: redondearCantidad(recibido) < tope,
      motivo: r.motivo,
      comentario: r.comentario,
      cubiertoPorNc,
      diferencia: cantidadDiferencia({
        estadoPedido: pedido.estado,
        cantidadFacturada: r.cantidadFacturada,
        cubiertoPorNc,
        cantidadRecibida: recibido,
      }),
      asociacion: articulo ? resuelta.origen : "SIN_ASOCIAR",
      articuloTienda: articulo,
      factor,
      factorSugerido: sugerido,
      unidadesQueEntran: unidadesQueEntran(recibido, factor),
      subtotalFacturado: (partes.get(r.detalleId) ?? enFactura).subtotalConDescuento,
      precioFacturado: enFactura.precioUnitario,
      precioPedido,
      costoActual,
      costoNuevo,
      preciosNuevos: articulo
        ? preciosNuevosDeLista({ costo: costoNuevo, precios: articulo.precios }).map((p) => ({
            ...p,
            lista: articulo.precios.find((x) => x.listaPrecioId === p.listaPrecioId)?.lista ?? "",
          }))
        : [],
      avisoCosto: avisos.costo,
      avisoPrecio: avisos.precio,
    };
  });

  const suben = contarArticulos(renglones.filter((r) => r.avisoCosto?.tipo === "SUBE"));

  // --- Puede confirmar (R7, CAJA-3) ----------------------------------------------------------
  const estadoOk = (ESTADOS_RECIBIBLES as readonly string[]).includes(pedido.estado);
  let motivoNoPuedeConfirmar: string | null = null;
  if (!estadoOk) motivoNoPuedeConfirmar = "Este pedido todavía no se puede recibir";
  else if (pedido.recepcionConfirmada) motivoNoPuedeConfirmar = "Este pedido ya se recibió";
  else if (!factura) motivoNoPuedeConfirmar = "El pedido todavía no tiene factura";
  else if (pedido.sucursalEntregaId === null) motivoNoPuedeConfirmar = "El pedido no tiene sucursal de entrega";
  else if (BigInt(pedido.sucursalEntregaId) !== BigInt(params.sucursalId)) {
    motivoNoPuedeConfirmar = `Cambiá a la sucursal ${sucursalEntrega?.Nombre ?? "de entrega"} para recibir este pedido`;
  }
  const sucursalOk = motivoNoPuedeConfirmar === null;
  const puedeMarcarRecibido = sucursalOk;

  if (sucursalOk) {
    const nombreSucursal = sucursalEntrega?.Nombre ?? "la sucursal de entrega";
    const sesion = await consultarSesionCaja(tx, {
      tenantId: tiendaTenantId,
      usuarioId: BigInt(params.usuarioId),
      sucursalId: BigInt(pedido.sucursalEntregaId as number),
    });
    if (!sesion.caja) {
      motivoNoPuedeConfirmar = `Lo confirma quien tenga la caja abierta en ${nombreSucursal}`;
    } else if (!sesion.capacidades.operar) {
      motivoNoPuedeConfirmar = `La caja de ${nombreSucursal} está a cargo de ${nombreResponsable(sesion.caja) ?? "otro usuario"}: lo confirma quien la tiene`;
    } else if (!permisoDeDominio(sesion.autorizacion, SET_PERMISSIONS.COMPRAS)) {
      motivoNoPuedeConfirmar = "No tenés permiso para registrar compras";
    }
  }

  // --- Compra parecida (D19) ----------------------------------------------------------------
  let compraParecida: PantallaRecepcion["compraParecida"] = null;
  if (proveedorLocal && factura && !pedido.recepcionConfirmada) {
    const ahora = params.ahora ?? new Date();
    const desde = new Date(ahora.getTime() - DIAS_COMPRA_PARECIDA * 24 * 60 * 60 * 1000);
    const compra = await buscarCompraParecida(tx, {
      tiendaTenantId,
      proveedorLocalId: proveedorLocal.Id,
      pedidoId: params.pedidoId,
      total: factura.total,
      desde,
    });
    if (compra) {
      compraParecida = {
        compraId: compra.id,
        texto: `Ya cargaste una compra de ${proveedorLocal.RazonSocial} por ${formatearPesos(compra.total)} el ${diaYMes(compra.fecha)}`,
      };
    }
  }

  return {
    pedido: {
      id: pedido.id,
      estado: pedido.estado,
      enReparto,
      sucursalEntrega: sucursalEntrega
        ? { id: Number(sucursalEntrega.Id), nombre: sucursalEntrega.Nombre }
        : null,
      recepcionConfirmada: pedido.recepcionConfirmada,
      fechaRecepcion: pedido.fechaRecepcion,
      comprobanteCompraId: pedido.comprobanteCompraId,
      estadoDiferencia: pedido.estadoDiferencia,
      comentarioRechazo: pedido.comentarioRechazo,
    },
    proveedor: {
      tenantId: pedido.proveedorTenantId,
      local: proveedorLocal
        ? { id: Number(proveedorLocal.Id), razonSocial: proveedorLocal.RazonSocial }
        : null,
    },
    factura: factura
      ? {
          id: factura.id,
          tipoTexto: factura.tipoTexto,
          letra: factura.letra,
          esFiscal: factura.esFiscal,
          numeroTexto: factura.numeroTexto,
          fecha: factura.fecha,
          total: factura.total,
        }
      : null,
    observacionCompra: factura
      ? observacionDeLaCompra(factura, proveedorLocal?.RazonSocial ?? "el proveedor")
      : null,
    notasCredito: lectura.notasCredito.map((n) => ({
      id: n.id,
      origen: n.origen,
      esDevolucion: n.esDevolucion,
      tipoTexto: n.tipoTexto,
      numeroTexto: n.numeroTexto,
      fecha: n.fecha,
      total: n.total,
    })),
    ncPorEmitir: lectura.ncPorEmitir.map((n) => ({
      id: n.id,
      esDevolucion: n.esDevolucion,
      anulacion: n.anulacion,
      esperaArca: n.esperaArca,
    })),
    estadoPago: lectura.estadoPago,
    cobros: lectura.cobros.map((c) => ({ fecha: c.fecha, medio: c.medio, tipoPago: c.tipoPago, monto: c.monto })),
    pagoSugerido: pagoSugerido(factura?.total ?? 0, lectura.cobros),
    saldoSegunProveedor: lectura.saldoTienda,
    renglones,
    resumen: {
      renglones: renglones.length,
      sinAsociar: renglones.filter((r) => r.asociacion === "SIN_ASOCIAR").length,
      unidadesQueEntran: redondearCantidad(renglones.reduce((s, r) => s + r.unidadesQueEntran, 0)),
      suben,
      bajan: contarArticulos(renglones.filter((r) => r.avisoCosto?.tipo === "BAJA")),
      preciosDistintos: contarArticulos(renglones.filter((r) => r.avisoPrecio !== null)),
      textoSuben: textoSuben(suben),
    },
    conteo: { guardado: pedido.recepcionContada, fecha: pedido.fechaConteo },
    puedeConfirmar: motivoNoPuedeConfirmar === null,
    motivoNoPuedeConfirmar,
    puedeMarcarRecibido,
    puedeContar: estadoOk && !pedido.recepcionConfirmada && factura !== null,
    compraParecida,
  };
}
