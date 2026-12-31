/**
 * Motivos por los que un pedido entra en revisión (SPEC-PROV-005, D7, R5, PD4).
 *
 * `motivosRevision()` es una función pura: recibe lo que ya se leyó (vínculo, cuenta
 * del cliente, perfil, total) y devuelve el primer motivo según el orden de D7 y un
 * detalle con todos. `leerSituacionCliente()` lee la cuenta del cliente y los pedidos
 * en curso: tiene que llamarse dentro de la transacción que crea el pedido (R5).
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import type { CondicionPagoPedido, MotivoRevisionPedido } from "../../../prisma/generated/prisma";
import { redondear2 } from "@/lib/marketplace/importes";
import { estadoDeClientes, hoyArgentina } from "@/lib/cuentaCorriente/movimientos";
import type { EstadoVinculo } from "@/lib/vinculos/estados";
import { formatearPesos } from "./numero";

/** Los motivos de D7, en el orden en que se guarda el primero. */
export const ORDEN_MOTIVOS: readonly MotivoRevisionPedido[] = [
  "VINCULO_SUSPENDIDO",
  "DEUDA_VENCIDA",
  "SUPERA_CREDITO",
  "REVISION_MANUAL",
];

/** Largo máximo de `PedidoB2B.DetalleRevision`. */
const LARGO_DETALLE_REVISION = 500;

export interface MotivoConDetalle {
  motivo: MotivoRevisionPedido;
  detalle: string;
}

export interface ResultadoRevision {
  /** El primero según `ORDEN_MOTIVOS`; `null` si el pedido no necesita revisión. */
  motivo: MotivoRevisionPedido | null;
  /** Texto de todos los motivos juntos (hasta 500 caracteres); `null` sin motivos. */
  detalle: string | null;
  /** Todos los que se cumplen, en orden. */
  todos: MotivoConDetalle[];
}

/** Número, texto o `Decimal` de Prisma. */
type Importe = number | string | { toString(): string };

export interface DatosRevision {
  /** Estado del vínculo con la tienda; `null` si el cliente no usa PuntoX. */
  vinculo: { estado: EstadoVinculo } | null;
  cliente: { TieneLimiteCompra: boolean; MontoMaximoCtaCte: Importe };
  /** Cuenta del cliente en el proveedor (spec 3). */
  estadoCta: { saldo: number; vencido: number; diasAtraso: number };
  perfil: { DiasToleranciaDeudaVencida: number; RevisarTodosLosPedidos: boolean };
  condicionPago: CondicionPagoPedido;
  /** Total del pedido con IVA y sin percepciones. */
  total: number;
  /** Lo que todavía no está en el saldo: ver `pedidosEnCursoCtaCte()`. */
  enCursoCtaCte: number;
}

/**
 * Lo que el cliente todavía puede comprar a cuenta corriente: límite − saldo − pedidos sin
 * facturar. Puede dar negativo. La usan el control de revisión y la ficha de la calle, para que
 * la ficha nunca diga que alcanza cuando el pedido va a quedar en revisión (SPEC-CALLE-002 D4).
 */
export function creditoDisponible(d: {
  limite: Importe;
  saldo: number;
  enCursoCtaCte: number;
}): number {
  return redondear2(Number(d.limite) - d.saldo - d.enCursoCtaCte);
}

/**
 * D7: motivos de revisión de un pedido, con el detalle de cada uno.
 *
 * - `VINCULO_SUSPENDIDO`: el vínculo está suspendido.
 * - `DEUDA_VENCIDA`: los días de atraso superan la tolerancia del proveedor (con
 *   cualquier condición de pago; un contra entrega entregado y sin pagar ya vino
 *   como deuda vencida desde el día siguiente, `CTA-8`).
 * - `SUPERA_CREDITO`: solo a cuenta corriente y con límite: total mayor a límite − saldo −
 *   pedidos en curso. Contra entrega y anticipado no controlan el crédito.
 * - `REVISION_MANUAL`: el proveedor revisa todos los pedidos.
 */
export function motivosRevision(datos: DatosRevision): ResultadoRevision {
  const todos: MotivoConDetalle[] = [];

  if (datos.vinculo?.estado === "SUSPENDIDO") {
    todos.push({ motivo: "VINCULO_SUSPENDIDO", detalle: "El vínculo está suspendido" });
  }

  const { vencido, diasAtraso } = datos.estadoCta;
  if (vencido > 0 && diasAtraso > datos.perfil.DiasToleranciaDeudaVencida) {
    const dias = diasAtraso === 1 ? "1 día" : `${diasAtraso} días`;
    todos.push({
      motivo: "DEUDA_VENCIDA",
      detalle: `Debe ${formatearPesos(vencido)} vencidos hace ${dias}`,
    });
  }

  if (datos.condicionPago === "CTA_CTE" && datos.cliente.TieneLimiteCompra) {
    const disponible = creditoDisponible({
      limite: datos.cliente.MontoMaximoCtaCte,
      saldo: datos.estadoCta.saldo,
      enCursoCtaCte: datos.enCursoCtaCte,
    });
    if (datos.total > disponible) {
      todos.push({
        motivo: "SUPERA_CREDITO",
        detalle: `Supera el crédito disponible de ${formatearPesos(Math.max(disponible, 0))}`,
      });
    }
  }

  if (datos.perfil.RevisarTodosLosPedidos) {
    todos.push({ motivo: "REVISION_MANUAL", detalle: "El proveedor revisa todos los pedidos" });
  }

  if (todos.length === 0) return { motivo: null, detalle: null, todos };
  return {
    motivo: todos[0].motivo,
    detalle: todos
      .map((t) => t.detalle)
      .join(". ")
      .slice(0, LARGO_DETALLE_REVISION),
    todos,
  };
}

/** Cliente de Prisma (o transacción) con lo que lee la situación del cliente. */
export type DbRevision = Pick<Prisma.TransactionClient, "comprobante" | "pedidoB2B">;

export interface SituacionCliente {
  /** Cuenta del cliente en el proveedor (spec 3). */
  estadoCta: {
    saldo: number;
    vencido: number;
    diasAtraso: number;
    /** Cobros que esperan su factura ("A cuenta de pedidos sin facturar"). */
    enEspera: number;
  };
  /** Lo que todavía no está en el saldo: ver `pedidosEnCursoCtaCte()`. */
  enCursoCtaCte: number;
}

/** Cuenta corriente del cliente en el proveedor: saldo, vencido, días de atraso y cobros en espera. */
export async function leerEstadoCuenta(
  db: Pick<Prisma.TransactionClient, "comprobante">,
  proveedorTenantId: number | bigint,
  clienteId: number | bigint,
  hoy: string = hoyArgentina(),
): Promise<SituacionCliente["estadoCta"]> {
  const estados = await estadoDeClientes(db, BigInt(proveedorTenantId), [BigInt(clienteId)], hoy);
  const estado = estados.get(BigInt(clienteId).toString());
  return {
    saldo: Number(estado?.saldo ?? 0),
    vencido: Number(estado?.vencido ?? 0),
    diasAtraso: Number(estado?.diasAtraso ?? 0),
    enEspera: Number(estado?.enEspera ?? 0),
  };
}

/** Lo que suma al crédito usado antes de facturarse: ver `pedidosEnCursoCtaCte()`. */
export const SIN_FACTURAR = {
  Estado: "PENDIENTE",
  OR: [{ CondicionPago: "CTA_CTE" }, { EntregadoEnCalle: true }],
} satisfies Prisma.PedidoB2BWhereInput;

/**
 * Pedidos del cliente a cuenta corriente que todavía no se facturaron: los `PENDIENTE`
 * (los facturados ya están en el saldo; los en revisión no cuentan, D7). Lo ya entregado en la
 * calle cuenta con cualquier condición: se debe, y su cobro ya bajó el saldo (SPEC-CALLE-004).
 */
export async function pedidosEnCursoCtaCte(
  db: Pick<Prisma.TransactionClient, "pedidoB2B">,
  proveedorTenantId: number | bigint,
  clienteId: number | bigint,
): Promise<number> {
  const suma = await db.pedidoB2B.aggregate({
    where: {
      ProveedorTenantId: BigInt(proveedorTenantId),
      PersonaClienteId: BigInt(clienteId),
      ...SIN_FACTURAR,
    },
    _sum: { Total: true },
  });
  return redondear2(Number(suma._sum.Total ?? 0));
}

/**
 * Lee saldo, vencido y pedidos en curso del cliente (R5). Va dentro de la transacción
 * que crea el pedido, después de tomar el número del proveedor, así ya ve los pedidos
 * que se confirmaron antes.
 */
export async function leerSituacionCliente(
  db: DbRevision,
  proveedorTenantId: number | bigint,
  clienteId: number | bigint,
  hoy: string = hoyArgentina(),
): Promise<SituacionCliente> {
  const [estadoCta, enCursoCtaCte] = await Promise.all([
    leerEstadoCuenta(db, proveedorTenantId, clienteId, hoy),
    pedidosEnCursoCtaCte(db, proveedorTenantId, clienteId),
  ]);
  return { estadoCta, enCursoCtaCte };
}
