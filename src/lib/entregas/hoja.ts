/**
 * Datos de la hoja de carga (SPEC-PROV-008, D4 y PD11, sin el PDF): lo que se imprime en A4 y en
 * ticket (T10) y lo que muestra el detalle de la carga (T11).
 *
 * - `totalPorArticulo`: lo facturado de todos los pedidos de la carga, para cargar el vehículo,
 *   ordenado por rubro o por ubicación en el depósito.
 * - `paradas`: en su orden, con cliente, dirección y teléfono de la entrega, comprobante, bultos,
 *   condición de pago y monto a cobrar (el pendiente de su factura, 0 si es anticipado).
 *
 * Solo lectura: recibe el cliente de Prisma o el `tx` del llamador. Todo del comercio de la sesión (R8).
 */
import type {
  CondicionPagoPedido,
  EstadoReparto,
  MotivoDiferenciaRecepcion,
  Prisma,
  ResultadoParada,
} from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { numeroDeLaFactura, SELECT_COMPROBANTE_PEDIDO, tipoDeLaFactura } from "@/lib/pedidos/facturaDelPedido";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import { fechaDeDb } from "@/lib/reparto/contexto";
import { milesimas } from "@/lib/stock/cantidad";
import { montosACobrar, SELECT_ENTREGA_CLIENTE, ubicacionDeEntrega } from "./carga";

/** Id que acepta Prisma para un `BigInt`. */
type IdBigInt = bigint | number;

/** Lo que lee la hoja: la carga, el chofer y los movimientos para el monto a cobrar. */
export type DbHoja = Pick<Prisma.TransactionClient, "reparto" | "persona" | "comprobante">;

/** Cómo se ordena el total por artículo (D4). */
export type OrdenHoja = "rubro" | "ubicacion";

export interface ArticuloDeLaHoja {
  articuloId: number;
  codigo: number;
  descripcion: string;
  rubro: string | null;
  /** Dónde está en el depósito (texto libre del artículo). */
  ubicacion: string | null;
  /** Nombre de la unidad de venta ("Caja", "Unidad"). */
  unidad: string;
  /** Suma de lo facturado de todos los pedidos de la carga. */
  cantidad: number;
}

/** Un renglón facturado de la parada: lo que necesita el formulario de un entregado parcial (D6). */
export interface RenglonDeLaParada {
  /** `DetallePedidoB2B.Id` */
  detalleId: number;
  articuloId: number;
  /** Descripción del artículo al momento de la venta. */
  descripcion: string;
  /** Nombre de la unidad de venta ("Caja", "Unidad"). */
  unidad: string;
  cantidadFacturada: number;
}

/**
 * Lo que contó la tienda de un renglón (SPEC-PROV-009, D22). `cantidadRecibida` va en unidades del
 * proveedor, igual que `cantidadFacturada`.
 */
export interface RenglonRecibidoPorLaTienda {
  detalleId: number;
  cantidadRecibida: number;
  motivo: MotivoDiferenciaRecepcion | null;
}

/** Lo que confirmó la tienda al recibir el pedido de la parada (solo lectura, D22). */
export interface RecepcionTiendaDeLaParada {
  /** Cuándo confirmó la recepción. */
  fecha: Date | null;
  renglones: RenglonRecibidoPorLaTienda[];
}

export interface ParadaDeLaHoja {
  paradaId: number;
  /** 1, 2, 3… */
  orden: number;
  pedido: { id: number; numero: string; numeroPedido: number };
  cliente: { id: number; nombre: string };
  direccion: string | null;
  localidad: string | null;
  telefono: string | null;
  comprobante: { id: number; numero: string; tipo: string } | null;
  /** Suma de lo facturado del pedido. */
  bultos: number;
  /** Los renglones facturados del pedido, en el orden de la factura. */
  renglones: RenglonDeLaParada[];
  condicionPago: CondicionPagoPedido;
  /** Lo pendiente de la factura; 0 con `ANTICIPADO` (D4). */
  montoACobrar: number;
  /** Notas de la tienda y del proveedor sobre el pedido. */
  notas: string | null;
  resultado: ResultadoParada;
  /**
   * Lo que confirmó la tienda, si ya confirmó la recepción (SPEC-PROV-009, D22): la pantalla de la
   * parada lo muestra ("La tienda confirmó 4 de 5") y precarga esas cantidades. Ausente si no confirmó.
   */
  recepcionTienda?: RecepcionTiendaDeLaParada;
}

export interface DatosHojaDeCarga {
  carga: {
    id: number;
    numero: number;
    /** "AAAA-MM-DD". */
    fecha: string | null;
    estado: EstadoReparto;
    deposito: { id: number; nombre: string };
    zona: { id: number; nombre: string } | null;
    vehiculo: string | null;
    /** El nombre cargado o el del empleado elegido. */
    chofer: string | null;
    /** Si es un empleado: la ve en su teléfono (SPEC-CALLE-003 PQ6). */
    choferEmpleadoId?: number;
    observaciones: string | null;
    fechaSalida: Date | null;
    fechaCierre: Date | null;
  };
  totalPorArticulo: ArticuloDeLaHoja[];
  paradas: ParadaDeLaHoja[];
}

/** Compara dos textos en español; los vacíos van al final. */
function compararTexto(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a.localeCompare(b, "es", { sensitivity: "base", numeric: true });
}

/** Texto o `null` si está vacío. */
function textoONull(valor: string | null | undefined): string | null {
  const t = valor?.trim();
  return t ? t : null;
}

/**
 * Datos de la hoja de una carga (D4). 404 si la carga no es del comercio.
 * El total por artículo suma `CantidadFacturada` de todos los pedidos de la carga, sin importar el
 * resultado de la parada: la hoja es para cargar el vehículo.
 */
export async function datosHojaDeCarga(
  db: DbHoja,
  args: { tenantId: IdBigInt; repartoId: IdBigInt; orden?: OrdenHoja },
): Promise<DatosHojaDeCarga> {
  const tenantId = BigInt(args.tenantId);
  const orden: OrdenHoja = args.orden ?? "rubro";

  const reparto = await db.reparto.findFirst({
    where: { Id: BigInt(args.repartoId), TenantId: tenantId },
    select: {
      Id: true,
      Numero: true,
      Fecha: true,
      Estado: true,
      DepositoId: true,
      Deposito: { select: { Nombre: true } },
      ZonaRepartoId: true,
      ZonaReparto: { select: { Nombre: true } },
      Vehiculo: true,
      ChoferEmpleadoId: true,
      ChoferNombre: true,
      Observaciones: true,
      FechaSalida: true,
      FechaCierre: true,
      Paradas: {
        orderBy: { Orden: "asc" },
        select: {
          Id: true,
          Orden: true,
          Resultado: true,
          Pedido: {
            select: {
              Id: true,
              NumeroPedido: true,
              CondicionPago: true,
              NotasTienda: true,
              NotasProveedor: true,
              RecepcionConfirmada: true,
              FechaRecepcion: true,
              ComprobanteVentaId: true,
              ComprobanteVenta: { select: SELECT_COMPROBANTE_PEDIDO },
              Detalles: {
                where: { CantidadFacturada: { gt: 0 } },
                orderBy: { Id: "asc" },
                select: {
                  Id: true,
                  ArticuloId: true,
                  DescripcionSnapshot: true,
                  CantidadFacturada: true,
                  NombreUnidadVentaSnapshot: true,
                  CantidadRecibida: true,
                  MotivoDiferenciaRecepcion: true,
                  Articulo: {
                    select: {
                      Codigo: true,
                      Descripcion: true,
                      Ubicacion: true,
                      Rubro: { select: { Descripcion: true } },
                    },
                  },
                },
              },
              ...SELECT_ENTREGA_CLIENTE,
            },
          },
        },
      },
    },
  });
  if (!reparto) throw createError.notFound("Carga no encontrada");

  // Chofer: el nombre cargado o el del empleado elegido
  let chofer = textoONull(reparto.ChoferNombre);
  if (!chofer && reparto.ChoferEmpleadoId !== null) {
    const persona = await db.persona.findFirst({
      where: { Id: reparto.ChoferEmpleadoId, TenantId: tenantId },
      select: { Nombre: true, Apellido: true },
    });
    chofer = persona ? textoONull(`${persona.Nombre} ${persona.Apellido}`) : null;
  }

  // Monto a cobrar de cada parada: una sola lectura por cliente (PD5)
  const montos = await montosACobrar(
    db,
    tenantId,
    reparto.Paradas.map(({ Pedido: p }) => ({
      pedidoId: p.Id,
      clienteId: p.PersonaClienteId,
      comprobanteId: p.ComprobanteVentaId,
      condicionPago: p.CondicionPago,
    })),
  );

  // Total por artículo, en milésimas para no arrastrar errores de coma flotante
  const articulos = new Map<string, ArticuloDeLaHoja & { enMilesimas: number }>();
  for (const { Pedido: pedido } of reparto.Paradas) {
    for (const d of pedido.Detalles) {
      const clave = d.ArticuloId.toString();
      const enMilesimas = milesimas(Number(d.CantidadFacturada));
      const existente = articulos.get(clave);
      if (existente) {
        existente.enMilesimas += enMilesimas;
      } else {
        articulos.set(clave, {
          articuloId: Number(d.ArticuloId),
          codigo: d.Articulo.Codigo,
          descripcion: d.Articulo.Descripcion,
          rubro: textoONull(d.Articulo.Rubro?.Descripcion),
          ubicacion: textoONull(d.Articulo.Ubicacion),
          unidad: d.NombreUnidadVentaSnapshot,
          cantidad: 0,
          enMilesimas,
        });
      }
    }
  }
  const totalPorArticulo: ArticuloDeLaHoja[] = [...articulos.values()]
    .map(({ enMilesimas, ...a }) => ({ ...a, cantidad: enMilesimas / 1000 }))
    .sort((a, b) =>
      orden === "rubro"
        ? compararTexto(a.rubro, b.rubro) || compararTexto(a.descripcion, b.descripcion)
        : compararTexto(a.ubicacion, b.ubicacion) ||
          compararTexto(a.rubro, b.rubro) ||
          compararTexto(a.descripcion, b.descripcion),
    );

  const paradas: ParadaDeLaHoja[] = reparto.Paradas.map((parada, i) => {
    const p = parada.Pedido;
    const ubicacion = ubicacionDeEntrega(p);
    // Solo lo que la tienda contó (un renglón sin contar, por ejemplo si marcó recibido sin cargar la compra, no suma)
    const recepcionTienda: RecepcionTiendaDeLaParada | null = p.RecepcionConfirmada
      ? {
          fecha: p.FechaRecepcion ?? null,
          renglones: p.Detalles.filter((d) => d.CantidadRecibida != null).map((d) => ({
            detalleId: Number(d.Id),
            cantidadRecibida: Number(d.CantidadRecibida),
            motivo: d.MotivoDiferenciaRecepcion ?? null,
          })),
        }
      : null;
    return {
      paradaId: Number(parada.Id),
      orden: i + 1,
      pedido: { id: Number(p.Id), numero: formatearNumeroPedido(p.NumeroPedido), numeroPedido: p.NumeroPedido },
      cliente: ubicacion.cliente,
      direccion: ubicacion.direccion,
      localidad: ubicacion.localidad,
      telefono: ubicacion.telefono,
      comprobante: p.ComprobanteVenta
        ? {
            id: Number(p.ComprobanteVenta.Id),
            numero: numeroDeLaFactura(p.ComprobanteVenta),
            tipo: tipoDeLaFactura(p.ComprobanteVenta),
          }
        : null,
      bultos: p.Detalles.reduce((s, d) => s + milesimas(Number(d.CantidadFacturada)), 0) / 1000,
      renglones: p.Detalles.map((d) => ({
        detalleId: Number(d.Id),
        articuloId: Number(d.ArticuloId),
        descripcion: d.DescripcionSnapshot,
        unidad: d.NombreUnidadVentaSnapshot,
        cantidadFacturada: Number(d.CantidadFacturada),
      })),
      condicionPago: p.CondicionPago,
      montoACobrar: montos.get(p.Id.toString()) ?? 0,
      notas: textoONull([textoONull(p.NotasTienda), textoONull(p.NotasProveedor)].filter(Boolean).join(" · ")),
      resultado: parada.Resultado,
      ...(recepcionTienda ? { recepcionTienda } : {}),
    };
  });

  return {
    carga: {
      id: Number(reparto.Id),
      numero: reparto.Numero,
      fecha: fechaDeDb(reparto.Fecha),
      estado: reparto.Estado,
      deposito: { id: Number(reparto.DepositoId), nombre: reparto.Deposito.Nombre },
      zona:
        reparto.ZonaRepartoId !== null && reparto.ZonaReparto
          ? { id: Number(reparto.ZonaRepartoId), nombre: reparto.ZonaReparto.Nombre }
          : null,
      vehiculo: textoONull(reparto.Vehiculo),
      chofer,
      ...(reparto.ChoferEmpleadoId != null && { choferEmpleadoId: Number(reparto.ChoferEmpleadoId) }),
      observaciones: textoONull(reparto.Observaciones),
      fechaSalida: reparto.FechaSalida,
      fechaCierre: reparto.FechaCierre,
    },
    totalPorArticulo,
    paradas,
  };
}
