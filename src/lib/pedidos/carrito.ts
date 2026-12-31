/**
 * Carrito de la tienda y armado de los renglones de un pedido B2B
 * (SPEC-PROV-005, D3 a D6, D11, D13, D17, D22, D23, R2, PD5).
 *
 * Todo se calcula en el servidor (R2): del body solo llegan artículos, cantidades y
 * elecciones. El precio sale de la lista de la tienda con la misma resolución que el
 * catálogo (`precioTienda.ts`), el disponible de `src/lib/stock/disponible.ts` y la
 * deuda de la cuenta corriente de la spec 3.
 *
 * SPEC-PROV-013 (PD5): las promociones se aplican acá con `calcularTramos()`. Un renglón armado
 * sigue siendo uno por artículo, con uno o dos tramos de precio adentro.
 *
 * - `validarCarrito()`: lo que ve la tienda en cada cambio del carrito. No guarda nada.
 * - `contextoTienda()` / `contextoInterno()` / `armarRenglones()` / `evaluarPedido()`:
 *   las piezas que comparten `validarCarrito`, `enviarPedido` y `crearPedidoInterno`.
 */
import type {
  CondicionPagoPedido,
  FormaEntregaPedido,
  Prisma,
} from "../../../prisma/generated/prisma";
import { AppErrorClass, createError, ErrorCode } from "@/lib/errors/types";
import {
  cambiosDeClientes,
  type CambioPrecioItem,
  type ProximoCambio,
} from "@/lib/marketplace/cambiosDePrecio";
import { redondear2 } from "@/lib/marketplace/importes";
import { loQueLleva, textoNoAlcanzaLaCarga } from "@/lib/calle/loQueLleva";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { preciosDeLista, resolverListaCliente, type ListaTienda } from "@/lib/marketplace/precioTienda";
import { calcularTramos, type TramoPrecio } from "@/lib/marketplace/promociones";
import {
  promocionesDeCliente,
  type PromocionesDeArticulo,
} from "@/lib/marketplace/promocionesVigentes";
import { pluralUnidad } from "@/lib/marketplace/stock";
import { fechaParaPedido } from "@/lib/reparto/contexto";
import { textoCarrito, type TipoFechaEntrega } from "@/lib/reparto/fechaEntrega";
import { disponibleParaVenta } from "@/lib/stock/disponible";
import { estadoSuscripcion, suscripcionBloqueada } from "@/lib/suscripcion/vencimiento";
import { puedePedir, type EstadoVinculo } from "@/lib/vinculos/estados";
import { nombreCliente } from "@/lib/vinculos/nombreCliente";
import { perfilPublicoProveedor } from "@/lib/vinculos/perfiles";
import { formatearPesos } from "./numero";
import {
  leerEstadoCuenta,
  leerSituacionCliente,
  motivosRevision,
  type ResultadoRevision,
  type SituacionCliente,
} from "./revision";

/** Cliente de Prisma (o de una transacción) con lo que usa el armado del pedido. */
export type DbCarrito = Pick<
  Prisma.TransactionClient,
  | "vinculoComercial"
  | "perfilProveedor"
  | "persona_Cliente"
  | "listaPrecio"
  | "precioLista"
  | "articulo"
  | "articuloStock"
  | "sucursal"
  | "comprobante"
  | "pedidoB2B"
  | "configuracion"
  // SPEC-PROV-007: la fecha de entrega lee la localidad, las zonas y las fechas sin reparto
  | "persona"
  | "zonaReparto"
  | "fechaSinReparto"
  // SPEC-PROV-013: promociones que le tocan al cliente
  | "promocionProveedor"
  | "promocionCantidad"
  | "zonaRepartoLocalidad"
  // SPEC-PREC-001: próximo cambio de precio en la lista del cliente
  | "cambioPrecioDetalle"
  // SPEC-CALLE-002 PQ1: lo que el preventista lleva en su carga
  | "cargaPreventistaRenglon"
>;

/** Código del error de D5 (`400`, con el mínimo y lo que falta en `details`). */
export const CODIGO_MONTO_MINIMO = ErrorCode.MONTO_MINIMO_NO_ALCANZADO;

/** Tope de renglones por pedido. */
export const MAXIMO_RENGLONES = 500;

export type CodigoErrorRenglon =
  | "CANTIDAD_INVALIDA"
  | "MINIMO"
  | "MULTIPLO"
  | "SIN_STOCK"
  | "NO_DISPONIBLE"
  | "SIN_PRECIO";

export interface ErrorRenglon {
  codigo: CodigoErrorRenglon;
  texto: string;
}

/** Un problema que impide enviar o guardar el pedido. */
export interface ErrorPedido {
  codigo: string;
  texto: string;
  articuloId?: number;
  detalles?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Textos y cuentas de un renglón (puras)
// ---------------------------------------------------------------------------

/** "1 caja" / "6 cajas": la unidad de venta según la cantidad. */
function unidadSegun(cantidad: number, nombreUnidad: string): string {
  return cantidad === 1 ? nombreUnidad.trim().toLowerCase() || "unidad" : pluralUnidad(nombreUnidad);
}

/**
 * D23: texto cuando el stock no alcanza. Con `EXACTO`, "Quedan 3 cajas de Coca-Cola";
 * con `RANGO`, sin número (`TIENDA-1`): "No hay stock suficiente de Coca-Cola para esa cantidad".
 */
export function textoStockInsuficiente(params: {
  mostrarStock: "EXACTO" | "RANGO";
  disponible: number;
  descripcion: string;
  nombreUnidad: string;
}): string {
  const { mostrarStock, disponible, descripcion, nombreUnidad } = params;
  if (mostrarStock === "RANGO") {
    return `No hay stock suficiente de ${descripcion} para esa cantidad`;
  }
  const quedan = Math.max(Math.floor(disponible), 0);
  const verbo = quedan === 1 ? "Queda" : "Quedan";
  return `${verbo} ${quedan} ${unidadSegun(quedan, nombreUnidad)} de ${descripcion}`;
}

export interface EntradaRenglon {
  cantidad: number;
  descripcion: string;
  unidad: { nombre: string; unidades: number };
  cantidadMinima: number;
  multiploVenta: number;
  mostrarStock: "EXACTO" | "RANGO";
  permitePedirSinStock: boolean;
  /** `Stock - CantidadReservada` del depósito; `null` si el artículo no descuenta stock (`STOCK-11`). */
  disponible: number | null;
  /** Lo que el preventista lleva en su carga: lo que no hay en el depósito puede salir de ahí (SPEC-CALLE-002 PQ1). */
  enCarga?: number;
}

export interface EvaluacionRenglon {
  error: ErrorRenglon | null;
  /** Lo que se puede reservar hoy (D4); 0 si el artículo no descuenta stock. */
  reservable: number;
  /** Lo que quedaría sin reserva, "a reponer" (si se puede pedir sin stock o lo lleva el preventista). */
  aReponer: number;
}

/**
 * D4: controla un renglón. Orden de los errores: cantidad válida, mínimo, múltiplo y
 * stock. Con un artículo que descuenta stock y no alcanza, es error salvo que la
 * publicación permita pedir sin stock o el preventista lo lleve encima: ahí se reserva lo que hay y el resto queda "a reponer".
 */
export function evaluarRenglon(entrada: EntradaRenglon): EvaluacionRenglon {
  const { cantidad, unidad } = entrada;
  const sinReserva = (error: ErrorRenglon): EvaluacionRenglon => ({ error, reservable: 0, aReponer: 0 });

  if (!Number.isInteger(cantidad) || cantidad < 1) {
    return sinReserva({
      codigo: "CANTIDAD_INVALIDA",
      texto: "La cantidad tiene que ser un número entero mayor a 0",
    });
  }
  if (cantidad < entrada.cantidadMinima) {
    return sinReserva({
      codigo: "MINIMO",
      texto: `El mínimo es de ${entrada.cantidadMinima} ${unidadSegun(entrada.cantidadMinima, unidad.nombre)}`,
    });
  }
  if (entrada.multiploVenta > 1 && cantidad % entrada.multiploVenta !== 0) {
    return sinReserva({
      codigo: "MULTIPLO",
      texto: `Se vende de a ${entrada.multiploVenta} ${pluralUnidad(unidad.nombre)}`,
    });
  }

  // STOCK-11: un artículo que no descuenta stock no reserva y nunca queda "a reponer"
  if (entrada.disponible === null) return { error: null, reservable: 0, aReponer: 0 };

  const hay = Math.max(entrada.disponible, 0);
  if (cantidad <= hay) return { error: null, reservable: cantidad, aReponer: 0 };
  const enCarga = entrada.enCarga ?? 0;
  if (entrada.permitePedirSinStock || cantidad <= redondearCantidad(hay + enCarga)) {
    return { error: null, reservable: hay, aReponer: redondearCantidad(cantidad - hay) };
  }
  return sinReserva({
    codigo: "SIN_STOCK",
    texto: textoStockInsuficiente({
      mostrarStock: entrada.mostrarStock,
      disponible: redondearCantidad(hay + enCarga),
      descripcion: entrada.descripcion,
      nombreUnidad: unidad.nombre,
    }),
  });
}

// ---------------------------------------------------------------------------
// Contexto del proveedor y del cliente
// ---------------------------------------------------------------------------

/**
 * Quién arma el pedido: la tienda (con vínculo), el proveedor (pedido interno) o su preventista,
 * que vende los mismos artículos que el interno pero con las condiciones de pago de la tienda.
 * `AUTOVENTA` vende solo lo que lleva en su carga, sin mínimos ni múltiplos (SPEC-CALLE-004 D6).
 */
export type ModoPedido = "TIENDA" | "INTERNO" | "PREVENTISTA" | "AUTOVENTA";

export interface ContextoPedido {
  proveedorTenantId: number;
  proveedorNombre: string;
  /** Cliente del proveedor (siempre). */
  personaClienteId: number;
  /** Vínculo con la tienda; `null` si el cliente no usa PuntoX. */
  vinculo: {
    id: number;
    estado: EstadoVinculo;
    tiendaTenantId: number;
    sucursalEntregaId: number;
  } | null;
  perfil: {
    depositoId: number;
    montoMinimo: number;
    aceptaContraEntrega: boolean;
    aceptaAnticipado: boolean;
    diasToleranciaDeudaVencida: number;
    revisarTodos: boolean;
    permiteRetiro: boolean;
  };
  cliente: {
    nombre: string;
    activarCtaCte: boolean;
    tieneLimiteCompra: boolean;
    montoMaximoCtaCte: number;
  };
  lista: ListaTienda;
}

/** Cómo se dice cada estado del vínculo cuando no deja pedir. */
const ESTADO_VINCULO_TEXTO: Partial<Record<EstadoVinculo, string>> = {
  PENDIENTE: "todavía no está aprobado",
  RECHAZADO: "fue rechazado",
  BLOQUEADO: "está bloqueado",
  CANCELADO: "está cancelado",
};

/**
 * Nombre con el que la tienda conoce al proveedor: nombre de fantasía, razón social o,
 * si no hay `Configuracion`, el nombre del comercio (o `respaldo`).
 */
export async function nombreDelProveedor(
  db: Pick<DbCarrito, "configuracion" | "perfilProveedor" | "sucursal">,
  proveedorTenantId: number | bigint,
  respaldo = "Tu proveedor",
): Promise<string> {
  const publico = await perfilPublicoProveedor(db, BigInt(proveedorTenantId));
  return publico?.nombreFantasia?.trim() || publico?.razonSocial?.trim() || respaldo;
}

/** Perfil del proveedor, cliente y lista de precios que le toca (D6, D7, D12). */
async function cargarContexto(
  db: DbCarrito,
  params: {
    proveedorTenantId: bigint;
    personaClienteId: bigint;
    proveedorNombre: string;
    vinculo: ContextoPedido["vinculo"];
  },
): Promise<ContextoPedido> {
  const { proveedorTenantId, personaClienteId } = params;
  const [perfil, cliente, listas] = await Promise.all([
    db.perfilProveedor.findFirst({
      where: { TenantId: proveedorTenantId },
      select: {
        DepositoPedidosId: true,
        MontoMinimoPedido: true,
        AceptaContraEntrega: true,
        AceptaAnticipado: true,
        DiasToleranciaDeudaVencida: true,
        RevisarTodosLosPedidos: true,
        PermiteRetiro: true,
      },
    }),
    db.persona_Cliente.findFirst({
      where: { Id: personaClienteId, Persona: { TenantId: proveedorTenantId, EstaEliminado: false } },
      select: {
        ActivarCtaCte: true,
        TieneLimiteCompra: true,
        MontoMaximoCtaCte: true,
        ListaPrecio: { select: { Id: true, Nombre: true, PorDefecto: true, EstaEliminado: true } },
        Persona: { select: { Nombre: true, Apellido: true } },
      },
    }),
    db.listaPrecio.findMany({
      where: { TenantId: proveedorTenantId, EstaEliminado: false },
      select: { Id: true, Nombre: true, PorDefecto: true, EstaEliminado: true },
    }),
  ]);

  if (!perfil) throw createError.conflict("Este proveedor todavía no está listo para recibir pedidos");
  if (!cliente) throw createError.notFound("Cliente no encontrado");
  const lista = resolverListaCliente({ listaCliente: cliente.ListaPrecio, listas });
  if (!lista) throw createError.conflict("Este proveedor todavía no tiene lista de precios");

  return {
    proveedorTenantId: Number(proveedorTenantId),
    proveedorNombre: params.proveedorNombre,
    personaClienteId: Number(personaClienteId),
    vinculo: params.vinculo,
    perfil: {
      depositoId: Number(perfil.DepositoPedidosId),
      montoMinimo: redondear2(Number(perfil.MontoMinimoPedido)),
      aceptaContraEntrega: perfil.AceptaContraEntrega,
      aceptaAnticipado: perfil.AceptaAnticipado,
      diasToleranciaDeudaVencida: perfil.DiasToleranciaDeudaVencida,
      revisarTodos: perfil.RevisarTodosLosPedidos,
      permiteRetiro: perfil.PermiteRetiro,
    },
    cliente: {
      nombre: nombreCliente(cliente.Persona),
      activarCtaCte: cliente.ActivarCtaCte,
      tieneLimiteCompra: cliente.TieneLimiteCompra,
      montoMaximoCtaCte: Number(cliente.MontoMaximoCtaCte),
    },
    lista,
  };
}

/**
 * Contexto de un pedido de la tienda (R4, D7): exige un vínculo del que se pueda pedir
 * (`APROBADO`, o `SUSPENDIDO` que lo manda a revisión) y un proveedor activo.
 * El comercio del proveedor llega del body, pero solo vale si hay vínculo con la tienda
 * de la sesión: sin vínculo, 404 sin revelar nada.
 */
export async function contextoTienda(
  db: DbCarrito,
  params: { tiendaTenantId: number | bigint; proveedorId: number | bigint; ahora?: Date },
): Promise<ContextoPedido> {
  const proveedorTenantId = BigInt(params.proveedorId);
  const tiendaTenantId = BigInt(params.tiendaTenantId);

  const vinculo = await db.vinculoComercial.findFirst({
    where: { ProveedorTenantId: proveedorTenantId, TiendaTenantId: tiendaTenantId },
    select: {
      Id: true,
      Estado: true,
      PersonaClienteId: true,
      SucursalEntregaId: true,
      ProveedorTenant: {
        select: { Nombre: true, EstaActivo: true, EstaEliminado: true, FechaVencimiento: true },
      },
    },
  });
  if (!vinculo) throw createError.notFound("Proveedor no encontrado");

  if (puedePedir(vinculo.Estado) === "NO") {
    throw createError.conflict(
      `No podés pedirle a este proveedor: tu vínculo ${ESTADO_VINCULO_TEXTO[vinculo.Estado] ?? "no está activo"}`,
      { estadoVinculo: vinculo.Estado },
    );
  }
  const tenant = vinculo.ProveedorTenant;
  const bloqueado = suscripcionBloqueada(
    estadoSuscripcion(
      { EstaActivo: tenant.EstaActivo, FechaVencimiento: tenant.FechaVencimiento },
      params.ahora ?? new Date(),
    ),
  );
  if (bloqueado || tenant.EstaEliminado) {
    throw createError.conflict("Este proveedor no está recibiendo pedidos por ahora");
  }
  if (vinculo.PersonaClienteId === null) {
    throw createError.conflict("Tu cuenta con este proveedor todavía no está lista para pedir");
  }

  const proveedorNombre = await nombreDelProveedor(db, proveedorTenantId, tenant.Nombre);

  return cargarContexto(db, {
    proveedorTenantId,
    personaClienteId: vinculo.PersonaClienteId,
    proveedorNombre,
    vinculo: {
      id: Number(vinculo.Id),
      estado: vinculo.Estado,
      tiendaTenantId: Number(tiendaTenantId),
      sucursalEntregaId: Number(vinculo.SucursalEntregaId),
    },
  });
}

/**
 * Contexto de un pedido interno (D10): el cliente es del proveedor de la sesión, use o
 * no PuntoX. Si tiene un vínculo `APROBADO` o `SUSPENDIDO`, el pedido queda a nombre de
 * esa tienda y ella lo ve en "Mis pedidos".
 */
export async function contextoInterno(
  db: DbCarrito,
  params: { proveedorTenantId: number | bigint; clienteId: number | bigint },
): Promise<ContextoPedido> {
  const proveedorTenantId = BigInt(params.proveedorTenantId);
  const personaClienteId = BigInt(params.clienteId);

  const vinculo = await db.vinculoComercial.findFirst({
    where: {
      ProveedorTenantId: proveedorTenantId,
      PersonaClienteId: personaClienteId,
      Estado: { in: ["APROBADO", "SUSPENDIDO"] },
    },
    select: { Id: true, Estado: true, TiendaTenantId: true, SucursalEntregaId: true },
  });

  return cargarContexto(db, {
    proveedorTenantId,
    personaClienteId,
    proveedorNombre: await nombreDelProveedor(db, proveedorTenantId),
    vinculo: vinculo
      ? {
          id: Number(vinculo.Id),
          estado: vinculo.Estado,
          tiendaTenantId: Number(vinculo.TiendaTenantId),
          sucursalEntregaId: Number(vinculo.SucursalEntregaId),
        }
      : null,
  });
}

// ---------------------------------------------------------------------------
// Renglones
// ---------------------------------------------------------------------------

export interface RenglonEntrada {
  articuloId: number;
  cantidad: number;
}

/** Parte de un renglón que va a un mismo precio (SPEC-PROV-013, PD3). */
export interface TramoArmado extends TramoPrecio {
  /** Promoción del proveedor que fija el precio; `null` a precio de lista o por cantidad. */
  promocion: {
    nombre: string;
    /** Último día, incluido: "AAAA-MM-DD". */
    hasta: string;
    topePorPedido: number | null;
  } | null;
}

/** Un renglón ya resuelto contra la base: precio, unidad, disponible y su control. */
export interface RenglonArmado {
  articuloId: number;
  cantidad: number;
  /** Descripción para los textos (el artículo, o "Artículo" si no se encontró). */
  descripcion: string;
  /** `null` si el artículo no existe, no es del proveedor o no se puede pedir. */
  articulo: {
    codigo: number;
    codigoBarra: string;
    /** Foto de `Articulo.CodigoBarraGenerado` al pedir: el código lo inventó PuntoX, no el fabricante (SPEC-PROV-009, PQ3). */
    codigoBarraGenerado: boolean;
    descuentaStock: boolean;
    foto: string | null;
  } | null;
  publicado: boolean;
  unidad: { nombre: string; unidades: number };
  cantidadMinima: number;
  multiploVenta: number;
  mostrarStock: "EXACTO" | "RANGO";
  permitePedirSinStock: boolean;
  /** Precio de la unidad de venta con IVA en la lista del cliente; `null` si no hay. */
  precioLista: number | null;
  /** El del primer tramo: con la rebaja si hay; si no, el de lista. `null` si no hay precio. */
  precioUnitario: number | null;
  /** Uno, o dos si lo pedido pasa el tope de la promoción. Vacío sin precio o con cantidad inválida. */
  tramos: TramoArmado[];
  /** Suma de los tramos. */
  subtotal: number;
  /** Lista menos lo que paga. */
  ahorro: number;
  /** `Stock - CantidadReservada`; `null` si no descuenta stock. */
  disponible: number | null;
  /** Lo que el preventista lleva en su carga (SPEC-CALLE-002 PQ1); 0 en los demás modos. */
  enCarga: number;
  error: ErrorRenglon | null;
  reservable: number;
  aReponer: number;
}

/** Lo que un pedido ya enviado lleva de un artículo, cuando se le agrega más (SPEC-CALLE-002 D12). */
export interface YaEnPedido {
  cantidad: number;
  /** Unidades por promoción: el tope por pedido cuenta también las anteriores. */
  porPromocion: ReadonlyMap<number, number>;
}

/** Junta los renglones repetidos del mismo artículo, conservando el orden. */
function consolidar(renglones: readonly RenglonEntrada[]): RenglonEntrada[] {
  const porArticulo = new Map<number, number>();
  for (const r of renglones) {
    porArticulo.set(r.articuloId, (porArticulo.get(r.articuloId) ?? 0) + r.cantidad);
  }
  return [...porArticulo].map(([articuloId, cantidad]) => ({ articuloId, cantidad }));
}

/**
 * Precio de los renglones con sus promociones. El tope total es entre todos los artículos de la
 * promoción, así que lo que queda se consume entre renglones, en el orden en que vienen: con los
 * mismos renglones, el carrito y el envío dan igual.
 */
function calculadorDeTramos(
  promociones: ReadonlyMap<number, PromocionesDeArticulo>,
  yaEnPedido?: ReadonlyMap<number, YaEnPedido>,
) {
  const restantes = new Map<number, number>();

  return (r: {
    articuloId: number;
    cantidad: number;
    precioLista: number;
    /** Un renglón con error no entra en el pedido: no le saca unidades a los demás. */
    conError: boolean;
  }): TramoArmado[] => {
    // Una cantidad inválida ya tiene su error: no se le calcula precio
    if (!Number.isInteger(r.cantidad) || r.cantidad < 1) return [];
    const { promociones: propias, promosCantidad } = promociones.get(r.articuloId) ?? {
      promociones: [],
      promosCantidad: [],
    };
    const previas = yaEnPedido?.get(r.articuloId)?.porPromocion;
    const tramos = calcularTramos({
      precioLista: r.precioLista,
      cantidad: r.cantidad,
      promociones: propias.map((p) => ({
        ...p,
        topePorPedido:
          p.topePorPedido === null ? null : Number(p.topePorPedido) - (previas?.get(p.id) ?? 0),
        unidadesRestantes: restantes.get(p.id) ?? p.unidadesRestantes,
      })),
      promosCantidad,
    });
    return tramos.map((tramo) => {
      const promo = propias.find((p) => p.id === tramo.promocionId);
      if (!promo) return { ...tramo, promocion: null };
      if (promo.unidadesRestantes !== null && !r.conError) {
        const quedaban = restantes.get(promo.id) ?? Number(promo.unidadesRestantes);
        restantes.set(promo.id, redondearCantidad(quedaban - tramo.cantidad));
      }
      return {
        ...tramo,
        promocion: {
          nombre: promo.nombre,
          hasta: promo.fechaHasta,
          topePorPedido: promo.topePorPedido === null ? null : Number(promo.topePorPedido),
        },
      };
    });
  };
}

/**
 * Resuelve los renglones contra la base del proveedor (R2, R4): artículo, publicación,
 * precio de la lista del cliente, promociones y disponible del depósito de pedidos.
 *
 * - `TIENDA`: solo artículos con publicación visible para clientes y precio en la lista
 *   (como el catálogo, R3 de la spec 7). Sin eso: "ya no está disponible".
 * - `INTERNO` (D10) y `PREVENTISTA`: cualquier artículo activo por unidad, publicado o no; los publicados
 *   respetan su mínimo y múltiplo.
 * - `AUTOVENTA`: los mismos, sin mínimo ni múltiplo, y con lo que lleva en la carga como único stock.
 */
export async function armarRenglones(
  db: DbCarrito,
  params: {
    contexto: ContextoPedido;
    renglones: readonly RenglonEntrada[];
    modo: ModoPedido;
    /** Con modo `PREVENTISTA` o `AUTOVENTA`: quién vende, para contar lo que lleva en su carga (SPEC-CALLE-002 PQ1). */
    preventistaUsuarioId?: number | bigint;
    ahora?: Date;
    /** Al agregar a un pedido: el mínimo y el tope por pedido cuentan lo que ya tenía. */
    yaEnPedido?: ReadonlyMap<number, YaEnPedido>;
  },
): Promise<RenglonArmado[]> {
  const { contexto, modo } = params;
  const renglones = consolidar(params.renglones);
  if (renglones.length === 0) return [];

  const tenantId = BigInt(contexto.proveedorTenantId);
  const ids = renglones.map((r) => BigInt(r.articuloId));

  const [articulos, precios, disponibles, promociones, enCargas] = await Promise.all([
    db.articulo.findMany({
      where: { Id: { in: ids }, TenantId: tenantId, EstaEliminado: false, TipoVenta: "UNIDAD", EsCombo: false },
      select: {
        Id: true,
        Codigo: true,
        CodigoBarra: true,
        CodigoBarraGenerado: true,
        Descripcion: true,
        DescuentaStock: true,
        Foto: true,
        Publicacion: {
          select: {
            EstaEliminado: true,
            Visibilidad: true,
            NombreUnidadVenta: true,
            UnidadesPorBulto: true,
            CantidadMinima: true,
            MultiploVenta: true,
            MostrarStock: true,
            PermitePedirSinStock: true,
          },
        },
      },
    }),
    preciosDeLista(db, {
      proveedorTenantId: tenantId,
      listaId: contexto.lista.Id,
      articuloIds: ids,
    }),
    disponibleParaVenta(db, {
      tenantId,
      sucursalId: contexto.perfil.depositoId,
      articuloIds: ids,
    }),
    // La zona sale de la sucursal del vínculo, no de la elegida (SPEC-PROV-013, D2)
    promocionesDeCliente(db, {
      proveedorTenantId: tenantId,
      cliente: {
        personaClienteId: contexto.personaClienteId,
        listaId: contexto.lista.Id,
        sucursalVinculoId: contexto.vinculo?.sucursalEntregaId ?? null,
      },
      articuloIds: ids,
      ahora: params.ahora,
    }),
    (modo === "PREVENTISTA" || modo === "AUTOVENTA") && params.preventistaUsuarioId !== undefined
      ? loQueLleva(db, { tenantId, usuarioId: params.preventistaUsuarioId, articuloIds: ids })
      : new Map<number, number>(),
  ]);
  const porId = new Map(articulos.map((a) => [Number(a.Id), a]));
  const tramosDe = calculadorDeTramos(promociones, params.yaEnPedido);

  return renglones.map(({ articuloId, cantidad }): RenglonArmado => {
    const articulo = porId.get(articuloId);
    const publicacion = articulo?.Publicacion && !articulo.Publicacion.EstaEliminado ? articulo.Publicacion : null;
    // SPEC-PROV-011 R4: un cliente también puede pedir lo que el proveedor publicó para todos (PUBLICA)
    const visibleParaClientes = publicacion?.Visibilidad === "SOLO_CLIENTES" || publicacion?.Visibilidad === "PUBLICA";

    const noDisponible = (descripcion: string, error: ErrorRenglon): RenglonArmado => ({
      articuloId,
      cantidad,
      descripcion,
      articulo: null,
      publicado: false,
      unidad: { nombre: "Unidad", unidades: 1 },
      cantidadMinima: 1,
      multiploVenta: 1,
      mostrarStock: "RANGO",
      permitePedirSinStock: false,
      precioLista: null,
      precioUnitario: null,
      tramos: [],
      subtotal: 0,
      ahorro: 0,
      disponible: null,
      enCarga: 0,
      error,
      reservable: 0,
      aReponer: 0,
    });

    if (!articulo || (modo === "TIENDA" && !visibleParaClientes)) {
      return noDisponible(articulo?.Descripcion ?? "Artículo", {
        codigo: "NO_DISPONIBLE",
        texto: `${articulo?.Descripcion ?? "El artículo"} ya no está disponible`,
      });
    }

    const precio = precios.get(articuloId) ?? null;
    if (precio === null) {
      return noDisponible(articulo.Descripcion, {
        codigo: modo === "TIENDA" ? "NO_DISPONIBLE" : "SIN_PRECIO",
        texto:
          modo === "TIENDA"
            ? `${articulo.Descripcion} ya no está disponible`
            : `${articulo.Descripcion} no tiene precio en la lista ${contexto.lista.Nombre}`,
      });
    }

    const unidad = publicacion
      ? { nombre: publicacion.NombreUnidadVenta, unidades: publicacion.UnidadesPorBulto }
      : { nombre: "Unidad", unidades: 1 };
    // El proveedor ve su propio stock exacto; la tienda, lo que decide la publicación (`TIENDA-1`)
    const mostrarStock: "EXACTO" | "RANGO" =
      modo !== "TIENDA" ? "EXACTO" : (publicacion?.MostrarStock ?? "RANGO");
    const soloCarga = modo === "AUTOVENTA";
    const disponible = soloCarga
      ? 0
      : (disponibles.get(articuloId)?.disponible ?? (articulo.DescuentaStock ? 0 : null));
    const enCarga = enCargas.get(articuloId) ?? 0;
    const reglas = soloCarga ? null : publicacion;
    const permitePedirSinStock = reglas?.PermitePedirSinStock ?? false;
    const cantidadMinima = Math.max(
      (reglas?.CantidadMinima ?? 1) - (params.yaEnPedido?.get(articuloId)?.cantidad ?? 0),
      1,
    );
    const multiploVenta = reglas?.MultiploVenta ?? 1;

    const evaluacion = evaluarRenglon({
      cantidad,
      descripcion: articulo.Descripcion,
      unidad,
      cantidadMinima,
      multiploVenta,
      mostrarStock,
      permitePedirSinStock,
      disponible: articulo.DescuentaStock ? disponible : null,
      enCarga,
    });
    if (soloCarga && evaluacion.error?.codigo === "SIN_STOCK") {
      evaluacion.error.texto = textoNoAlcanzaLaCarga(enCarga, articulo.Descripcion);
    }
    const tramos = tramosDe({
      articuloId,
      cantidad,
      precioLista: precio,
      conError: evaluacion.error !== null,
    });
    const subtotal = redondear2(tramos.reduce((suma, t) => suma + t.subtotal, 0));

    return {
      articuloId,
      cantidad,
      descripcion: articulo.Descripcion,
      articulo: {
        codigo: articulo.Codigo,
        codigoBarra: articulo.CodigoBarra,
        codigoBarraGenerado: articulo.CodigoBarraGenerado,
        descuentaStock: articulo.DescuentaStock,
        foto: articulo.Foto?.trim() ? articulo.Foto : null,
      },
      publicado: publicacion !== null,
      unidad,
      cantidadMinima,
      multiploVenta,
      mostrarStock,
      permitePedirSinStock,
      precioLista: precio,
      precioUnitario: tramos[0]?.precioUnitario ?? precio,
      tramos,
      subtotal,
      ahorro: tramos.length > 0 ? Math.max(redondear2(precio * cantidad - subtotal), 0) : 0,
      disponible: articulo.DescuentaStock ? disponible : null,
      enCarga,
      error: evaluacion.error,
      reservable: evaluacion.reservable,
      aReponer: evaluacion.aReponer,
    };
  });
}

/** Suma los subtotales de los renglones sin error (total con IVA y sin percepciones, D5). */
export function totalDeRenglones(renglones: readonly RenglonArmado[]): number {
  return redondear2(renglones.reduce((suma, r) => (r.error ? suma : suma + r.subtotal), 0));
}

// ---------------------------------------------------------------------------
// Evaluación de un pedido (para enviar, guardar o avisar)
// ---------------------------------------------------------------------------

export interface DatosEvaluacion {
  contexto: ContextoPedido;
  renglones: readonly RenglonEntrada[];
  condicionPago: CondicionPagoPedido;
  formaEntrega: FormaEntregaPedido;
  modo: ModoPedido;
  /** Con modo `PREVENTISTA`: quién vende (SPEC-CALLE-002 PQ1). */
  preventistaUsuarioId?: number | bigint;
  /** Momento del pedido, para la vigencia de las promociones. */
  ahora?: Date;
}

export interface Evaluacion {
  armados: RenglonArmado[];
  /** Con IVA y sin percepciones; solo cuenta los renglones sin error. */
  total: number;
  montoMinimo: number;
  /** Lo que falta para el monto mínimo (0 si llega). */
  faltante: number;
  /** Todo lo que impide enviar o guardar. Vacío = se puede. */
  errores: ErrorPedido[];
  /** Motivos de D7 (la tienda los sufre como revisión; el interno solo los ve como avisos). */
  revision: ResultadoRevision;
  situacion: SituacionCliente;
}

/** Motivos de revisión de un pedido por `total` en este contexto (D7). */
export function revisionDe(p: {
  contexto: ContextoPedido;
  situacion: SituacionCliente;
  condicionPago: CondicionPagoPedido;
  total: number;
}): ResultadoRevision {
  const { contexto, situacion } = p;
  return motivosRevision({
    vinculo: contexto.vinculo ? { estado: contexto.vinculo.estado } : null,
    cliente: {
      TieneLimiteCompra: contexto.cliente.tieneLimiteCompra,
      MontoMaximoCtaCte: contexto.cliente.montoMaximoCtaCte,
    },
    estadoCta: situacion.estadoCta,
    perfil: {
      DiasToleranciaDeudaVencida: contexto.perfil.diasToleranciaDeudaVencida,
      RevisarTodosLosPedidos: contexto.perfil.revisarTodos,
    },
    condicionPago: p.condicionPago,
    total: p.total,
    enCursoCtaCte: situacion.enCursoCtaCte,
  });
}

/**
 * Controla el pedido completo en el servidor (R2): condición de pago permitida (D6),
 * retiro (R11), renglones (D4), monto mínimo (D5) y motivos de revisión (D7).
 *
 * Con `db` de la transacción que crea el pedido, la deuda y lo en curso se leen ahí (R5).
 * No lanza por errores del pedido: los junta en `errores`, para que el pedido interno
 * pueda avisar sin guardar (`validar`).
 */
export async function evaluarPedido(db: DbCarrito, datos: DatosEvaluacion): Promise<Evaluacion> {
  const { contexto, modo, condicionPago, formaEntrega } = datos;
  const errores: ErrorPedido[] = [];

  // D6: condiciones de pago. Las de la autoventa las decide `condicionesAutoventa()`
  if (modo !== "AUTOVENTA" && condicionPago === "CTA_CTE" && !contexto.cliente.activarCtaCte) {
    errores.push({
      codigo: "CTA_CTE_NO_ACTIVA",
      texto:
        modo === "TIENDA"
          ? "No tenés la cuenta corriente activa con este proveedor"
          : "El cliente no tiene la cuenta corriente activa",
    });
  }
  if (modo !== "INTERNO" && modo !== "AUTOVENTA") {
    const quien = modo === "TIENDA" ? "Este proveedor" : "La distribuidora";
    if (condicionPago === "CONTRA_ENTREGA" && !contexto.perfil.aceptaContraEntrega) {
      errores.push({ codigo: "CONDICION_NO_ACEPTADA", texto: `${quien} no acepta pago contra entrega` });
    }
    if (condicionPago === "ANTICIPADO" && !contexto.perfil.aceptaAnticipado) {
      errores.push({ codigo: "CONDICION_NO_ACEPTADA", texto: `${quien} no acepta pago anticipado` });
    }
  }

  // R11: retiro solo si el proveedor lo ofrece
  if (formaEntrega === "RETIRO" && !contexto.perfil.permiteRetiro) {
    errores.push({ codigo: "RETIRO_NO_DISPONIBLE", texto: "Este proveedor no ofrece retiro en el local" });
  }

  const armados = await armarRenglones(db, {
    contexto,
    renglones: datos.renglones,
    modo,
    preventistaUsuarioId: datos.preventistaUsuarioId,
    ahora: datos.ahora,
  });
  if (armados.length === 0) {
    errores.push({ codigo: "SIN_RENGLONES", texto: "El pedido no tiene artículos" });
  }
  for (const r of armados) {
    if (r.error) {
      errores.push({ codigo: r.error.codigo, texto: r.error.texto, articuloId: r.articuloId });
    }
  }

  const total = totalDeRenglones(armados);
  const montoMinimo = modo === "AUTOVENTA" ? 0 : contexto.perfil.montoMinimo;
  const faltante = Math.max(redondear2(montoMinimo - total), 0);
  // El total solo sirve si todos los renglones están bien
  const conRenglonesValidos = armados.length > 0 && armados.every((r) => !r.error);
  if (conRenglonesValidos && faltante > 0) {
    errores.push({
      codigo: CODIGO_MONTO_MINIMO,
      texto: `Te faltan ${formatearPesos(faltante)} para el mínimo de ${formatearPesos(montoMinimo)}`,
      detalles: { minimo: montoMinimo, faltante, total },
    });
  }

  const situacion = await leerSituacionCliente(db, contexto.proveedorTenantId, contexto.personaClienteId);
  const revision = revisionDe({ contexto, situacion, condicionPago, total });

  return { armados, total, montoMinimo, faltante, errores, revision, situacion };
}

/**
 * Lanza el primer error del pedido: 400 con su texto y todos en `details.errores`.
 * El del monto mínimo sale con su código propio (`MONTO_MINIMO_NO_ALCANZADO`) y el
 * mínimo y lo que falta en `details` (D5).
 */
export function lanzarErrorDePedido(errores: readonly ErrorPedido[]): never {
  const primero = errores[0];
  if (primero.codigo === CODIGO_MONTO_MINIMO) {
    throw new AppErrorClass(CODIGO_MONTO_MINIMO, primero.texto, 400, {
      ...primero.detalles,
      errores,
    });
  }
  throw createError.validation(primero.texto, { codigo: primero.codigo, errores });
}

// ---------------------------------------------------------------------------
// validarCarrito (D3)
// ---------------------------------------------------------------------------

export type CondicionPago = CondicionPagoPedido;

/** Tramo de precio como lo ve la tienda (y el proveedor al cargar un pedido). */
export interface TramoValidado {
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  /** Nombre de la promoción; `null` a precio de lista o con la promoción por cantidad. */
  promocion: string | null;
  /** Porcentaje aplicado; `null` a precio de lista o con precio especial. */
  porcentaje: number | null;
}

export interface RenglonValidado {
  articuloId: number;
  descripcion: string;
  foto: string | null;
  cantidad: number;
  unidadVenta: { nombre: string; unidades: number } | null;
  cantidadMinima: number;
  multiploVenta: number;
  /** Precio de la unidad de venta con IVA: el del primer tramo si hay rebaja; si no, el de lista. */
  precioUnitario: number | null;
  /** Precio de la lista de la tienda (el tachado); `null` si no hay. */
  precioLista: number | null;
  /** Uno, o dos si lo pedido pasa el tope de la promoción. */
  tramos: TramoValidado[];
  /** Promoción del proveedor aplicada: hasta qué día y cuántas unidades por pedido admite. */
  promocion: { nombre: string; hasta: string; topePorPedido: number | null } | null;
  /** Lo que ahorra en este renglón frente a la lista. */
  ahorro: number;
  /** Suma de los tramos. */
  subtotal: number;
  /** Disponible solo si la publicación muestra el stock exacto (D23); si no, `null`. */
  disponible: number | null;
  /** `true` si parte del renglón quedaría "a reponer" (pedir sin stock). */
  aReponer: boolean;
  /** Cuánto quedaría "a reponer", solo con stock exacto; si no, `null`. */
  cantidadAReponer: number | null;
  /** Próximo cambio programado de `precioLista` (SPEC-PREC-001 D11); `null` si no hay. */
  cambioPrecio: CambioPrecioItem | null;
  error: ErrorRenglon | null;
}

export interface ResultadoCarrito {
  proveedor: { id: number; nombre: string };
  renglones: RenglonValidado[];
  /** Con IVA y sin percepciones (D5). */
  total: number;
  /** SPEC-PROV-013: lo que ahorra frente a la lista, sin contar los renglones con error. */
  ahorroTotal: number;
  /** D22: sin percepción mientras la spec 4 esté pospuesta. */
  percepcionEstimada: null;
  montoMinimo: number;
  /** Lo que falta para el mínimo; 0 si llega. */
  faltante: number;
  puedeEnviar: boolean;
  /** Por qué no se puede enviar (para el botón deshabilitado); `null` si se puede. */
  motivoNoEnviar: string | null;
  /** D13: la cuenta de la tienda con este proveedor, "Según {proveedor}". */
  deuda: {
    etiqueta: string;
    saldo: number;
    vencido: number;
    diasAtraso: number;
    /** "A cuenta de pedidos sin facturar". */
    aCuentaDePedidos: number;
  };
  /** D6: condiciones que puede elegir la tienda. */
  condicionesPago: CondicionPagoPedido[];
  /** D17: si el proveedor ofrece retiro y dónde. */
  ofreceRetiro: boolean;
  deposito: { id: number; nombre: string; direccion: string | null } | null;
  /** Sucursal de entrega del vínculo (la que la tienda eligió al vincularse). */
  sucursalEntregaId: number | null;
  /** SPEC-PROV-007 D7: cuándo le llega (o cuándo puede retirar) según la sucursal y la forma elegidas. */
  entrega: EntregaCarrito;
}

/**
 * Fecha de entrega del carrito (SPEC-PROV-007, D7). Sin zonas de reparto (R6) no hay fecha ni
 * texto (`tipo: "SIN_ZONAS"`, `fecha` y `texto` en `null`); el retiro siempre tiene fecha (D11).
 */
export interface EntregaCarrito {
  /** "AAAA-MM-DD" o `null` si no hay fecha. */
  fecha: string | null;
  tipo: TipoFechaEntrega;
  /** "Si pedís antes de las 18 h, te llega el viernes 11/12"; `null` si no hay nada que mostrar. */
  texto: string | null;
  /** Zona de la tienda (solo reparto dentro de una zona). */
  zonaNombre: string | null;
}

/** Tramos para mostrar, sin los ids ni nada del tope total. */
export function tramosParaMostrar(tramos: readonly TramoArmado[]): TramoValidado[] {
  return tramos.map((t) => ({
    cantidad: t.cantidad,
    precioUnitario: t.precioUnitario,
    subtotal: t.subtotal,
    promocion: t.promocion?.nombre ?? null,
    porcentaje: t.porcentaje,
  }));
}

/**
 * Renglón armado → lo que ve la tienda, sin exponer el stock de más (D23) ni el tope total, lo
 * que queda o la audiencia de la promoción.
 */
function aRenglonValidado(r: RenglonArmado, proximoCambio: ProximoCambio): RenglonValidado {
  const stockExacto = r.mostrarStock === "EXACTO" && r.disponible !== null;
  return {
    articuloId: r.articuloId,
    descripcion: r.descripcion,
    foto: r.articulo?.foto ?? null,
    cantidad: r.cantidad,
    unidadVenta: r.articulo ? r.unidad : null,
    cantidadMinima: r.cantidadMinima,
    multiploVenta: r.multiploVenta,
    precioUnitario: r.precioUnitario,
    precioLista: r.precioLista,
    tramos: tramosParaMostrar(r.tramos),
    // El tramo de la promoción es siempre el primero
    promocion: r.tramos[0]?.promocion ?? null,
    ahorro: r.ahorro,
    subtotal: r.subtotal,
    disponible: stockExacto ? Math.max(r.disponible as number, 0) : null,
    aReponer: r.aReponer > 0,
    cantidadAReponer: stockExacto && r.aReponer > 0 ? r.aReponer : null,
    cambioPrecio: proximoCambio(r.articuloId, r.precioLista),
    error: r.error,
  };
}

/** Condiciones de pago que puede elegir la tienda (D6), en el orden de la pantalla. */
export function condicionesPermitidas(contexto: ContextoPedido): CondicionPagoPedido[] {
  const condiciones: CondicionPagoPedido[] = [];
  if (contexto.cliente.activarCtaCte) condiciones.push("CTA_CTE");
  if (contexto.perfil.aceptaContraEntrega) condiciones.push("CONTRA_ENTREGA");
  if (contexto.perfil.aceptaAnticipado) condiciones.push("ANTICIPADO");
  return condiciones;
}

/**
 * D3: valida el carrito de la tienda con un proveedor, sin guardar nada.
 *
 * Devuelve los precios vigentes de la lista de la tienda con sus promociones, el disponible con los textos
 * de D23, el error de cada renglón (mínimo, múltiplo, sin stock, ya no disponible), el
 * total con IVA, el monto mínimo y lo que falta, lo que debe la tienda (D13), las
 * condiciones de pago que puede elegir (D6) y el retiro (D17). Con un vínculo que no
 * deja pedir lanza 409; sin vínculo, 404.
 */
export async function validarCarrito(
  db: DbCarrito,
  params: {
    tiendaTenantId: number | bigint;
    proveedorId: number | bigint;
    renglones: readonly RenglonEntrada[];
    /** Sucursal de la tienda que está eligiendo para la entrega (D3); sin ella, la del vínculo. */
    sucursalEntregaId?: number | bigint | null;
    /** Forma de entrega elegida (D11); sin ella, reparto. */
    formaEntrega?: FormaEntregaPedido;
    ahora?: Date;
  },
): Promise<ResultadoCarrito> {
  const contexto = await contextoTienda(db, params);
  const [armados, proximoCambio] = await Promise.all([
    armarRenglones(db, {
      contexto,
      renglones: params.renglones,
      modo: "TIENDA",
      ahora: params.ahora,
    }),
    cambiosDeClientes(db, [
      {
        proveedorTenantId: contexto.proveedorTenantId,
        listaId: contexto.lista.Id,
        articuloIds: params.renglones.map((r) => r.articuloId),
      },
    ]),
  ]);
  const total = totalDeRenglones(armados);
  const montoMinimo = contexto.perfil.montoMinimo;
  const faltante = Math.max(redondear2(montoMinimo - total), 0);

  const estadoCta = await leerEstadoCuenta(db, contexto.proveedorTenantId, contexto.personaClienteId);

  let deposito: ResultadoCarrito["deposito"] = null;
  if (contexto.perfil.permiteRetiro) {
    const sucursal = await db.sucursal.findFirst({
      where: { Id: BigInt(contexto.perfil.depositoId), TenantId: BigInt(contexto.proveedorTenantId) },
      select: { Id: true, Nombre: true, Direccion: true },
    });
    if (sucursal) {
      deposito = { id: Number(sucursal.Id), nombre: sucursal.Nombre, direccion: sucursal.Direccion };
    }
  }

  // SPEC-PROV-007 (D3, D7, R1): la fecha sale de la misma función que el pedido. La sucursal
  // que llega tiene que ser de la tienda de la sesión, como al enviar.
  let sucursalEntregaId = contexto.vinculo?.sucursalEntregaId ?? null;
  if (params.sucursalEntregaId !== undefined && params.sucursalEntregaId !== null) {
    const elegida = await db.sucursal.findFirst({
      where: {
        Id: BigInt(params.sucursalEntregaId),
        TenantId: BigInt(params.tiendaTenantId),
        EstaEliminado: false,
        EstaActiva: true,
      },
      select: { Id: true },
    });
    if (!elegida) throw createError.validation("La sucursal de entrega no es válida");
    sucursalEntregaId = Number(elegida.Id);
  }
  const calculada = await fechaParaPedido(db, {
    proveedorTenantId: contexto.proveedorTenantId,
    sucursalEntregaId,
    personaClienteId: contexto.personaClienteId,
    formaEntrega: params.formaEntrega ?? "REPARTO",
    ahora: params.ahora,
  });
  const entrega: EntregaCarrito = {
    fecha: calculada.fecha,
    tipo: calculada.tipo,
    texto: textoCarrito(calculada, { sucursalRetiro: deposito?.nombre }),
    zonaNombre: calculada.zonaNombre,
  };

  const hayErrores = armados.some((r) => r.error);
  let motivoNoEnviar: string | null = null;
  if (armados.length === 0) motivoNoEnviar = "Agregá artículos al carrito";
  else if (hayErrores) motivoNoEnviar = "Revisá los artículos marcados";
  else if (faltante > 0) {
    motivoNoEnviar = `Te faltan ${formatearPesos(faltante)} para el mínimo de ${formatearPesos(montoMinimo)}`;
  }

  return {
    proveedor: { id: contexto.proveedorTenantId, nombre: contexto.proveedorNombre },
    renglones: armados.map((r) => aRenglonValidado(r, proximoCambio)),
    total,
    ahorroTotal: redondear2(armados.reduce((suma, r) => (r.error ? suma : suma + r.ahorro), 0)),
    percepcionEstimada: null,
    montoMinimo,
    faltante,
    puedeEnviar: motivoNoEnviar === null,
    motivoNoEnviar,
    deuda: {
      etiqueta: `Según ${contexto.proveedorNombre}`,
      saldo: estadoCta.saldo,
      vencido: estadoCta.vencido,
      diasAtraso: estadoCta.diasAtraso,
      aCuentaDePedidos: estadoCta.enEspera,
    },
    condicionesPago: condicionesPermitidas(contexto),
    ofreceRetiro: contexto.perfil.permiteRetiro,
    deposito,
    sucursalEntregaId: contexto.vinculo?.sucursalEntregaId ?? null,
    entrega,
  };
}
