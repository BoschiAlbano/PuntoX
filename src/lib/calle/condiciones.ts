/**
 * Cómo se le puede vender a un cliente en una autoventa (SPEC-CALLE-004 D7, PQ1, PQ2). Es pura y la
 * única que lo decide: la usan la búsqueda de clientes, la vista previa y el registro de la venta.
 */
import { creditoDisponible, motivosRevision } from "@/lib/pedidos/revision";
import { formatearPesos } from "@/lib/pedidos/numero";

export interface DatosCondiciones {
  /** La tienda tiene el vínculo suspendido */
  suspendido: boolean;
  cuentaActiva: boolean;
  tieneLimite: boolean;
  limite: number;
  estadoCta: { saldo: number; vencido: number; diasAtraso: number };
  /** Sin facturar: ver `pedidosEnCursoCtaCte()` */
  enCurso: number;
  /** Días de tolerancia del perfil comercial */
  tolerancia: number;
  altaRevisada: boolean;
  puedeCobrar: boolean;
  /** Sin total (al buscar), alcanza con que quede algo de crédito. */
  total?: number;
}

export interface CondicionesAutoventa {
  contado: boolean;
  ctaCte: boolean;
  /** Por qué falta alguna de las dos; `null` si se puede con las dos */
  motivo: string | null;
  /** Lo que todavía puede comprar a cuenta; `null` sin límite o sin cuenta corriente */
  credito: number | null;
}

/** El primer motivo por el que no se le vende a cuenta corriente. */
function motivoSinCuenta(d: DatosCondiciones, credito: number): string | null {
  const { todos } = motivosRevision({
    vinculo: d.suspendido ? { estado: "SUSPENDIDO" } : null,
    cliente: { TieneLimiteCompra: d.tieneLimite, MontoMaximoCtaCte: d.limite },
    estadoCta: d.estadoCta,
    // Que el proveedor revise todos los pedidos no cuenta: una autoventa nunca queda en revisión (R6)
    perfil: { DiasToleranciaDeudaVencida: d.tolerancia, RevisarTodosLosPedidos: false },
    condicionPago: "CTA_CTE",
    total: d.total ?? 0.01,
    enCursoCtaCte: d.enCurso,
  });
  const tiene = (motivo: string) => todos.some((t) => t.motivo === motivo);
  if (tiene("DEUDA_VENCIDA")) return `tiene ${formatearPesos(d.estadoCta.vencido)} vencidos`;
  if (tiene("VINCULO_SUSPENDIDO")) return "está suspendido";
  if (!d.altaRevisada) return "es un cliente nuevo y la oficina todavía no lo revisó";
  if (!d.cuentaActiva) return "no tiene cuenta corriente";
  if (tiene("SUPERA_CREDITO")) {
    return credito > 0 ? `le quedan ${formatearPesos(credito)} de crédito` : "no le queda crédito";
  }
  return null;
}

export function condicionesAutoventa(d: DatosCondiciones): CondicionesAutoventa {
  const credito = Math.max(
    creditoDisponible({ limite: d.limite, saldo: d.estadoCta.saldo, enCursoCtaCte: d.enCurso }),
    0,
  );
  const sinCuenta = motivoSinCuenta(d, credito);
  let motivo: string | null = null;
  if (sinCuenta) {
    motivo = d.puedeCobrar
      ? `Solo al contado: ${sinCuenta}`
      : `No le podés vender: ${sinCuenta}, y los preventistas no cobran en este comercio`;
  } else if (!d.puedeCobrar) {
    motivo = "Solo a cuenta corriente: los preventistas no cobran en este comercio";
  }
  return {
    contado: d.puedeCobrar,
    ctaCte: sinCuenta === null,
    motivo,
    credito: d.cuentaActiva && d.tieneLimite ? credito : null,
  };
}
