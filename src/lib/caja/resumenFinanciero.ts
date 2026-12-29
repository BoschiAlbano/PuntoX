import { z } from "zod";
import { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import {
  TIPO_COMPROBANTE_VENTA,
  TIPO_MOVIMIENTO,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";

/**
 * Clasificador y agregado financiero de una caja (SPEC-CAJA-001 T13).
 *
 * Fuente única del dinero: cada fila `FormaPago` no eliminada, asociada a la caja
 * por `Movimiento.ComprobanteId -> CajaId` (comprobantes) o por `Gasto.CajaId`
 * (gastos). Además, cada `MovimientoRendicion` (cambio, su devolución, faltante y sobrante de la
 * calle, SPEC-CALLE-003 PD9), que es plata sin comprobante. La dirección sale del `Movimiento` (o es SALIDA en un gasto) y el
 * actor de `Movimiento.UsuarioId` / `Gasto.UsuarioId`.
 *
 * Reglas (plan, "Ledger y reportes"):
 * - Se deduplica por `(TenantId, FormaPago.Id)` ANTES de agrupar; nunca por monto,
 *   medio o comprobante (dos líneas iguales son dos pagos).
 * - `CUENTA_CORRIENTE` es crédito, no dinero: se informa aparte.
 * - Presupuesto y Remito no representan plata.
 * - NC y ND cuentan sólo por sus FormaPago reales; `Movimiento.Monto`,
 *   `Comprobante.Total`, `DetalleCaja` y los acumuladores de Caja NUNCA se suman
 *   (los dos últimos sólo sirven para conciliar).
 * - Si un mismo Id aparece con cajas, direcciones o actores incompatibles, se
 *   devuelve como inconsistencia y no se elige un contexto.
 *
 * Todo es puro salvo `leerFilasMonetarias` (la única lectura de base). Los
 * importes se manejan con `Prisma.Decimal` y salen como string con 2 decimales.
 */

type Decimal = Prisma.Decimal;
type DecimalValue = string | number | Prisma.Decimal;
type Id = bigint | number | string;

/** Versión actual del contrato `ResumenFinancieroCierre`. */
export const VERSION_RESUMEN_CIERRE = 1;

/** Etiqueta del actor cuando el gasto/movimiento histórico no tiene autor. */
export const ETIQUETA_SIN_AUTOR = "Sin autor (histórico)";

export type DireccionFlujo = "ENTRADA" | "SALIDA";

/**
 * Comprobantes que no representan plata aunque tengan un Movimiento. La
 * Devolución sigue a su origen (presupuesto o remito): deja su Movimiento
 * como registro, pero no resta de los totales ni del arqueo (D13).
 */
const TIPOS_SIN_DINERO: ReadonlySet<number> = new Set([
  TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
  TIPO_COMPROBANTE_VENTA.REMITO,
  TIPO_COMPROBANTE_VENTA.DEVOLUCION,
]);

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

/** Contexto (evento de caja) con el que una FormaPago llega a la caja. */
export interface ContextoFlujo {
  origen: "MOVIMIENTO" | "GASTO" | "RENDICION";
  /** `Movimiento.Id`, `Gasto.Id` o `MovimientoRendicion.Id`. */
  referenciaId: string;
  tenantId: string;
  cajaId: string;
  sucursalId: string | null;
  /** Null si el `TipoMovimiento` no es 1 ni 2: no se puede asignar el flujo. */
  direccion: DireccionFlujo | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
}

/**
 * Una FormaPago leída junto a UNO de sus contextos. Una misma FormaPago puede
 * venir varias veces (un comprobante con varios Movimientos): el clasificador
 * las junta por `(tenantId, formaPagoId)`.
 */
export interface FilaMonetariaLeida {
  formaPagoId: string;
  tenantId: string;
  tipoPago: number;
  monto: string;
  /** Tipo del comprobante; null si la FormaPago es de un gasto. */
  tipoComprobante: number | null;
  contexto: ContextoFlujo;
}

const seleccionUsuario = {
  select: {
    Id: true,
    Nombre: true,
    Persona_Empleado: {
      select: { Persona: { select: { Nombre: true, Apellido: true } } },
    },
  },
} satisfies { select: Prisma.UsuarioSelect };

type UsuarioLeido = {
  Nombre: string | null;
  Persona_Empleado?: unknown;
} | null;

/** Nombre para mostrar: "Nombre Apellido" de la persona, o el usuario de login. */
export function nombreDeUsuario(usuario: UsuarioLeido | undefined): string | null {
  if (!usuario) return null;
  // Persona_Empleado es un objeto; se acepta también un arreglo (código viejo de /api/caja).
  const empleado = usuario.Persona_Empleado as unknown;
  const persona = (Array.isArray(empleado) ? empleado[0] : empleado) as
    | { Persona?: { Nombre: string; Apellido: string } | null }
    | null
    | undefined;
  if (persona?.Persona) {
    return `${persona.Persona.Nombre} ${persona.Persona.Apellido}`.trim();
  }
  return usuario.Nombre ?? null;
}

function direccionDeMovimiento(tipoMovimiento: number): DireccionFlujo | null {
  if (tipoMovimiento === TIPO_MOVIMIENTO.ENTRADA) return "ENTRADA";
  if (tipoMovimiento === TIPO_MOVIMIENTO.SALIDA) return "SALIDA";
  return null;
}

/** Qué cajas leer: una (`cajaId`) o varias en una sola consulta (`cajaIds`). */
export type CajasALeer =
  | { cajaId: Id; cajaIds?: undefined }
  | { cajaIds: Id[]; cajaId?: undefined };

/**
 * Rango opcional sobre `Movimiento.Fecha` / `Gasto.Fecha` (SPEC-CAJA-002 T08):
 * `desde` inclusive, `hasta` EXCLUSIVO. Lo arma quien llama en hora Argentina
 * (`rangoFechas.ts`). Sin rango se leen todos los flujos de las cajas.
 */
export interface RangoFlujos {
  desde?: Date;
  hasta?: Date;
}

/**
 * Trae TODAS las FormaPago no eliminadas de la caja (o de varias cajas), sin
 * `take` ni paginación: las de comprobantes con un Movimiento no eliminado en la
 * caja y las de gastos no eliminados de la caja. Por cada una trae todos sus
 * contextos (también los Movimientos del mismo comprobante en otras cajas), para
 * detectar asociaciones incompatibles. Una fila por (FormaPago, contexto).
 *
 * Con `cajaIds` es UNA sola consulta para todas las cajas (monitor y consolidados,
 * sin una consulta por caja): después se reparte con `repartirFilasPorCaja`. Con
 * `desde`/`hasta` sólo entran los flujos cuyo `Movimiento.Fecha` / `Gasto.Fecha`
 * cae en el rango; los contextos que se traen para detectar inconsistencias no se
 * recortan por fecha.
 */
export async function leerFilasMonetarias(
  db: Prisma.TransactionClient,
  params: { tenantId: Id } & CajasALeer & RangoFlujos,
): Promise<FilaMonetariaLeida[]> {
  const tenantId = BigInt(params.tenantId);
  let filtroCaja: bigint | { in: bigint[] };
  if (params.cajaIds !== undefined) {
    if (params.cajaIds.length === 0) return [];
    filtroCaja = { in: params.cajaIds.map((id) => BigInt(id)) };
  } else {
    filtroCaja = BigInt(params.cajaId);
  }

  const rango: { Fecha?: Prisma.DateTimeFilter } = {};
  if (params.desde || params.hasta) {
    rango.Fecha = {
      ...(params.desde ? { gte: params.desde } : {}),
      ...(params.hasta ? { lt: params.hasta } : {}),
    };
  }

  const formas = await db.formaPago.findMany({
    where: {
      TenantId: tenantId,
      EstaEliminado: false,
      OR: [
        {
          Comprobante: {
            TenantId: tenantId,
            Movimiento: {
              some: { CajaId: filtroCaja, TenantId: tenantId, EstaEliminado: false, ...rango },
            },
          },
        },
        {
          Gasto: { CajaId: filtroCaja, TenantId: tenantId, EstaEliminado: false, ...rango },
        },
      ],
    },
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      TenantId: true,
      TipoPago: true,
      Monto: true,
      Comprobante: {
        select: {
          TipoComprobante: true,
          Movimiento: {
            where: { EstaEliminado: false },
            orderBy: { Id: "asc" },
            select: {
              Id: true,
              TenantId: true,
              CajaId: true,
              SucursalId: true,
              UsuarioId: true,
              TipoMovimiento: true,
              Usuario: seleccionUsuario,
            },
          },
        },
      },
      Gasto: {
        select: {
          Id: true,
          TenantId: true,
          CajaId: true,
          SucursalId: true,
          UsuarioId: true,
          EstaEliminado: true,
          Usuario: seleccionUsuario,
        },
      },
    },
  });

  const filas: FilaMonetariaLeida[] = [];
  for (const fp of formas) {
    const base = {
      formaPagoId: String(fp.Id),
      tenantId: String(fp.TenantId),
      tipoPago: Number(fp.TipoPago),
      monto: String(fp.Monto),
      tipoComprobante: fp.Comprobante ? Number(fp.Comprobante.TipoComprobante) : null,
    };

    for (const m of fp.Comprobante?.Movimiento ?? []) {
      filas.push({
        ...base,
        contexto: {
          origen: "MOVIMIENTO",
          referenciaId: String(m.Id),
          tenantId: String(m.TenantId),
          cajaId: String(m.CajaId),
          sucursalId: m.SucursalId === null ? null : String(m.SucursalId),
          direccion: direccionDeMovimiento(Number(m.TipoMovimiento)),
          usuarioId: String(m.UsuarioId),
          usuarioNombre: nombreDeUsuario(m.Usuario),
        },
      });
    }

    // Un gasto eliminado no es un flujo (aunque su FormaPago siga viva).
    if (fp.Gasto && !fp.Gasto.EstaEliminado) {
      const g = fp.Gasto;
      filas.push({
        ...base,
        contexto: {
          origen: "GASTO",
          referenciaId: String(g.Id),
          tenantId: String(g.TenantId),
          cajaId: String(g.CajaId),
          sucursalId: g.SucursalId === null ? null : String(g.SucursalId),
          direccion: "SALIDA",
          usuarioId: g.UsuarioId === null ? null : String(g.UsuarioId),
          usuarioNombre: nombreDeUsuario(g.Usuario),
        },
      });
    }
  }

  const rendiciones = await db.movimientoRendicion.findMany({
    where: { TenantId: tenantId, CajaId: filtroCaja, ...rango },
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      CajaId: true,
      Tipo: true,
      TipoPago: true,
      Monto: true,
      Rendicion: { select: { SucursalId: true, UsuarioId: true, Usuario: seleccionUsuario } },
    },
  });
  for (const m of rendiciones) {
    filas.push({
      // Prefijo propio: no es una FormaPago y su Id no se puede confundir con uno
      formaPagoId: `rendicion-${m.Id}`,
      tenantId: String(tenantId),
      tipoPago: m.TipoPago,
      monto: String(m.Monto),
      tipoComprobante: null,
      contexto: {
        origen: "RENDICION",
        referenciaId: String(m.Id),
        tenantId: String(tenantId),
        cajaId: String(m.CajaId),
        sucursalId: String(m.Rendicion.SucursalId),
        direccion: m.Tipo === "CAMBIO" || m.Tipo === "FALTANTE" ? "SALIDA" : "ENTRADA",
        usuarioId: String(m.Rendicion.UsuarioId),
        usuarioNombre: nombreDeUsuario(m.Rendicion.Usuario),
      },
    });
  }
  return filas;
}

/**
 * Reparte las filas de una lectura multi-caja (`cajaIds`) entre las cajas pedidas.
 * Pura.
 *
 * Una FormaPago va a TODAS las cajas pedidas que aparecen entre sus contextos, con
 * todos sus contextos: así `clasificarFilas` de cada caja ve la asociación completa
 * y marca como inconsistencia a la FormaPago que toca dos cajas (en las dos), en vez
 * de contarla en una sola o en ambas. Una FormaPago coherente queda en una sola caja.
 * Toda caja pedida figura en el resultado, aunque no tenga filas.
 */
export function repartirFilasPorCaja(
  filas: FilaMonetariaLeida[],
  cajaIds: Id[],
): Map<string, FilaMonetariaLeida[]> {
  const porCaja = new Map<string, FilaMonetariaLeida[]>();
  for (const id of cajaIds) porCaja.set(String(id), []);

  const grupos = new Map<string, FilaMonetariaLeida[]>();
  for (const fila of filas) {
    const clave = `${fila.tenantId}:${fila.formaPagoId}`;
    const grupo = grupos.get(clave);
    if (grupo) grupo.push(fila);
    else grupos.set(clave, [fila]);
  }

  for (const grupo of grupos.values()) {
    const tocadas = new Set(grupo.map((f) => f.contexto.cajaId));
    for (const cajaId of tocadas) porCaja.get(cajaId)?.push(...grupo);
  }
  return porCaja;
}

// ---------------------------------------------------------------------------
// Clasificación
// ---------------------------------------------------------------------------

/** Caja contra la que se valida cada contexto. */
export interface EsperadoCaja {
  tenantId: Id;
  cajaId: Id;
  /** Sucursal de la caja; null en cajas históricas sin sucursal (no se compara). */
  sucursalId: Id | null;
}

export type MotivoInconsistencia =
  | "TENANT_DISTINTO"
  | "CAJA_DISTINTA"
  | "SUCURSAL_DISTINTA"
  | "DIRECCION_INCOMPATIBLE"
  | "DIRECCION_DESCONOCIDA"
  | "ACTOR_INCOMPATIBLE"
  | "IMPORTE_O_MEDIO_DISTINTO";

/** Una FormaPago que no se puede asignar a un único contexto coherente. */
export interface InconsistenciaFinanciera {
  formaPagoId: string;
  contextos: ContextoFlujo[];
  monto: string;
  motivos: MotivoInconsistencia[];
}

/** FormaPago ya clasificada como dinero: una por `(TenantId, FormaPago.Id)`. */
export interface LineaDinero {
  formaPagoId: string;
  tipoPago: number;
  direccion: DireccionFlujo;
  monto: Decimal;
  usuarioId: string | null;
  usuarioNombre: string;
}

export interface ClasificacionFinanciera {
  /** Dinero real (sin cuenta corriente), una línea por FormaPago. */
  lineas: LineaDinero[];
  /** Crédito de cuenta corriente: NO es dinero ni entra al efectivo esperado. */
  credito: {
    /** ENTRADA: venta o ND a cuenta corriente (crédito otorgado al cliente). */
    otorgado: Decimal;
    /** SALIDA: compra a cuenta corriente (crédito recibido del proveedor) o NC aplicada a saldo. */
    recibido: Decimal;
    cantidad: number;
  };
  inconsistencias: InconsistenciaFinanciera[];
  /** FormaPago que no generan flujo (presupuestos/remitos, importes en cero). */
  descartadas: number;
}

const distintos = <T>(valores: T[]) => Array.from(new Set(valores));

/** Motivos por los que el grupo de filas de una misma FormaPago no es coherente. */
function motivosDeIncoherencia(
  grupo: FilaMonetariaLeida[],
  esperado: { tenantId: string; cajaId: string; sucursalId: string | null },
): MotivoInconsistencia[] {
  const motivos = new Set<MotivoInconsistencia>();
  const ctx = grupo.map((f) => f.contexto);

  if (
    distintos(grupo.map((f) => `${f.tipoPago}|${new Prisma.Decimal(f.monto).toFixed(2)}`)).length > 1
  ) {
    motivos.add("IMPORTE_O_MEDIO_DISTINTO");
  }
  if (
    grupo.some((f) => f.tenantId !== esperado.tenantId) ||
    ctx.some((c) => c.tenantId !== esperado.tenantId)
  ) {
    motivos.add("TENANT_DISTINTO");
  }
  if (ctx.some((c) => c.cajaId !== esperado.cajaId)) motivos.add("CAJA_DISTINTA");
  if (esperado.sucursalId !== null) {
    // Un contexto sin sucursal (histórico) no se puede comparar: no es incoherente.
    if (ctx.some((c) => c.sucursalId !== null && c.sucursalId !== esperado.sucursalId)) {
      motivos.add("SUCURSAL_DISTINTA");
    }
  } else if (distintos(ctx.map((c) => c.sucursalId).filter((s) => s !== null)).length > 1) {
    motivos.add("SUCURSAL_DISTINTA");
  }
  if (ctx.some((c) => c.direccion === null)) motivos.add("DIRECCION_DESCONOCIDA");
  if (distintos(ctx.map((c) => c.direccion)).length > 1) motivos.add("DIRECCION_INCOMPATIBLE");
  if (distintos(ctx.map((c) => c.usuarioId)).length > 1) motivos.add("ACTOR_INCOMPATIBLE");
  return Array.from(motivos);
}

/**
 * Clasifica las filas leídas. Pura.
 *
 * Primero junta por `(TenantId, FormaPago.Id)`: las repeticiones idénticas (por
 * joins) cuentan una sola vez; si los contextos son incompatibles, la FormaPago
 * se informa como inconsistencia y no entra a las líneas.
 */
export function clasificarFilas(
  filas: FilaMonetariaLeida[],
  esperado: EsperadoCaja,
): ClasificacionFinanciera {
  const esp = {
    tenantId: String(esperado.tenantId),
    cajaId: String(esperado.cajaId),
    sucursalId: esperado.sucursalId === null ? null : String(esperado.sucursalId),
  };

  const grupos = new Map<string, FilaMonetariaLeida[]>();
  for (const fila of filas) {
    const clave = `${fila.tenantId}:${fila.formaPagoId}`;
    const grupo = grupos.get(clave);
    if (grupo) grupo.push(fila);
    else grupos.set(clave, [fila]);
  }

  const lineas: LineaDinero[] = [];
  const inconsistencias: InconsistenciaFinanciera[] = [];
  let otorgado = new Prisma.Decimal(0);
  let recibido = new Prisma.Decimal(0);
  let cantidadCredito = 0;
  let descartadas = 0;

  for (const grupo of grupos.values()) {
    const base = grupo[0];

    // Presupuesto, Remito y Devolución no representan plata: se ignoran sin mirar el contexto.
    if (base.tipoComprobante !== null && TIPOS_SIN_DINERO.has(base.tipoComprobante)) {
      descartadas++;
      continue;
    }

    const motivos = motivosDeIncoherencia(grupo, esp);
    if (motivos.length > 0) {
      const vistos = new Set<string>();
      const contextos: ContextoFlujo[] = [];
      for (const f of grupo) {
        const k = `${f.contexto.origen}:${f.contexto.referenciaId}`;
        if (!vistos.has(k)) {
          vistos.add(k);
          contextos.push(f.contexto);
        }
      }
      inconsistencias.push({
        formaPagoId: base.formaPagoId,
        contextos,
        monto: formatear(new Prisma.Decimal(base.monto)),
        motivos,
      });
      continue;
    }

    const monto = new Prisma.Decimal(base.monto);
    if (monto.isZero()) {
      descartadas++;
      continue;
    }

    // Contexto coherente: todos coinciden en dirección y actor.
    const direccion = base.contexto.direccion as DireccionFlujo;

    if (base.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE) {
      cantidadCredito++;
      if (direccion === "ENTRADA") otorgado = otorgado.plus(monto);
      else recibido = recibido.plus(monto);
      continue;
    }

    lineas.push({
      formaPagoId: base.formaPagoId,
      tipoPago: base.tipoPago,
      direccion,
      monto,
      usuarioId: base.contexto.usuarioId,
      usuarioNombre:
        base.contexto.usuarioId === null
          ? ETIQUETA_SIN_AUTOR
          : (grupo.map((f) => f.contexto.usuarioNombre).find((n) => !!n) ??
            `Usuario ${base.contexto.usuarioId}`),
    });
  }

  return {
    lineas,
    credito: { otorgado, recibido, cantidad: cantidadCredito },
    inconsistencias,
    descartadas,
  };
}

// ---------------------------------------------------------------------------
// Agregado
// ---------------------------------------------------------------------------

/** Fila del resumen: actor, medio y dirección; es exactamente la fila del snapshot v1. */
export interface FilaResumen {
  usuarioId: string | null;
  usuarioNombre: string;
  tipoPago: number;
  direccion: DireccionFlujo;
  /** Decimal(18,2) como texto. */
  monto: string;
}

export interface TotalMedio {
  tipoPago: number;
  entradas: string;
  salidas: string;
  neto: string;
}

export interface TotalUsuario {
  usuarioId: string | null;
  usuarioNombre: string;
  entradas: string;
  salidas: string;
}

/** Totales derivados de las filas (no se guardan en el snapshot). */
export interface TotalesFinancieros {
  entradas: string;
  salidas: string;
  neto: string;
  porMedio: TotalMedio[];
  porUsuario: TotalUsuario[];
}

export interface AgregadoFinanciero {
  version: typeof VERSION_RESUMEN_CIERRE;
  montoInicial: string;
  filas: FilaResumen[];
  totales: TotalesFinancieros;
  /** `MontoInicial + entradas EFECTIVO - salidas EFECTIVO`. */
  efectivoEsperado: string;
  /** Crédito de cuenta corriente, aparte del dinero. */
  cuentaCorriente: { creditoOtorgado: string; creditoRecibido: string; cantidad: number };
  /** FormaPago sin contexto coherente; si hay alguna, el cierre se bloquea (T12). */
  inconsistencias: InconsistenciaFinanciera[];
  /** No hay inconsistencias. */
  integro: boolean;
  /** Cantidad de FormaPago contadas como dinero. */
  cantidadFormasPago: number;
}

/** Importe con 2 decimales y sin "-0.00". */
function formatear(valor: Decimal): string {
  return valor.isZero() ? "0.00" : valor.toFixed(2);
}

const ordenDireccion = (d: DireccionFlujo) => (d === "ENTRADA" ? 0 : 1);

/** Agrupa las líneas por actor, medio y dirección; el orden es determinístico. */
export function agruparLineas(lineas: LineaDinero[]): FilaResumen[] {
  const grupos = new Map<
    string,
    { fila: Omit<FilaResumen, "monto">; monto: Decimal }
  >();
  for (const l of lineas) {
    const clave = `${l.usuarioId ?? ""}|${l.tipoPago}|${l.direccion}`;
    const g = grupos.get(clave);
    if (g) g.monto = g.monto.plus(l.monto);
    else {
      grupos.set(clave, {
        fila: {
          usuarioId: l.usuarioId,
          usuarioNombre: l.usuarioNombre,
          tipoPago: l.tipoPago,
          direccion: l.direccion,
        },
        monto: l.monto,
      });
    }
  }

  return Array.from(grupos.values())
    .map(({ fila, monto }) => ({ ...fila, monto: formatear(monto) }))
    .sort((a, b) => {
      // Actor por Id numérico (el histórico sin autor al final), luego medio y dirección.
      if (a.usuarioId !== b.usuarioId) {
        if (a.usuarioId === null) return 1;
        if (b.usuarioId === null) return -1;
        return Number(a.usuarioId) - Number(b.usuarioId);
      }
      if (a.tipoPago !== b.tipoPago) return a.tipoPago - b.tipoPago;
      return ordenDireccion(a.direccion) - ordenDireccion(b.direccion);
    });
}

/** Totales por medio, por actor y generales, derivados sólo de las filas. */
export function derivarTotales(filas: FilaResumen[]): TotalesFinancieros {
  const cero = () => new Prisma.Decimal(0);
  let entradas = cero();
  let salidas = cero();
  const medios = new Map<number, { e: Decimal; s: Decimal }>();
  const usuarios = new Map<string, { id: string | null; nombre: string; e: Decimal; s: Decimal }>();

  for (const f of filas) {
    const monto = new Prisma.Decimal(f.monto);
    const medio = medios.get(f.tipoPago) ?? { e: cero(), s: cero() };
    const claveUsuario = f.usuarioId ?? "";
    const usuario = usuarios.get(claveUsuario) ?? {
      id: f.usuarioId,
      nombre: f.usuarioNombre,
      e: cero(),
      s: cero(),
    };
    if (f.direccion === "ENTRADA") {
      entradas = entradas.plus(monto);
      medio.e = medio.e.plus(monto);
      usuario.e = usuario.e.plus(monto);
    } else {
      salidas = salidas.plus(monto);
      medio.s = medio.s.plus(monto);
      usuario.s = usuario.s.plus(monto);
    }
    medios.set(f.tipoPago, medio);
    usuarios.set(claveUsuario, usuario);
  }

  return {
    entradas: formatear(entradas),
    salidas: formatear(salidas),
    neto: formatear(entradas.minus(salidas)),
    porMedio: Array.from(medios.entries())
      .sort(([a], [b]) => a - b)
      .map(([tipoPago, m]) => ({
        tipoPago,
        entradas: formatear(m.e),
        salidas: formatear(m.s),
        neto: formatear(m.e.minus(m.s)),
      })),
    porUsuario: Array.from(usuarios.values())
      .sort((a, b) => {
        if (a.id === b.id) return 0;
        if (a.id === null) return 1;
        if (b.id === null) return -1;
        return Number(a.id) - Number(b.id);
      })
      .map((u) => ({
        usuarioId: u.id,
        usuarioNombre: u.nombre,
        entradas: formatear(u.e),
        salidas: formatear(u.s),
      })),
  };
}

/**
 * `EfectivoEsperado = MontoInicial + entradas EFECTIVO - salidas EFECTIVO`.
 * El fondo inicial es sólo efectivo: no es ingreso comercial ni otro medio.
 */
export function calcularEfectivoEsperado(
  montoInicial: DecimalValue,
  filas: FilaResumen[],
): string {
  let total = new Prisma.Decimal(montoInicial);
  for (const f of filas) {
    if (f.tipoPago !== TIPO_PAGO.EFECTIVO) continue;
    const monto = new Prisma.Decimal(f.monto);
    total = f.direccion === "ENTRADA" ? total.plus(monto) : total.minus(monto);
  }
  return formatear(total);
}

/** Arma el agregado completo desde las filas leídas. Pura. */
export function construirAgregado(
  filasLeidas: FilaMonetariaLeida[],
  caja: EsperadoCaja & { montoInicial: DecimalValue },
): AgregadoFinanciero {
  const clasificacion = clasificarFilas(filasLeidas, caja);
  const filas = agruparLineas(clasificacion.lineas);
  const montoInicial = formatear(new Prisma.Decimal(caja.montoInicial));
  return {
    version: VERSION_RESUMEN_CIERRE,
    montoInicial,
    filas,
    totales: derivarTotales(filas),
    efectivoEsperado: calcularEfectivoEsperado(montoInicial, filas),
    cuentaCorriente: {
      creditoOtorgado: formatear(clasificacion.credito.otorgado),
      creditoRecibido: formatear(clasificacion.credito.recibido),
      cantidad: clasificacion.credito.cantidad,
    },
    inconsistencias: clasificacion.inconsistencias,
    integro: clasificacion.inconsistencias.length === 0,
    cantidadFormasPago: clasificacion.lineas.length,
  };
}

/**
 * Para el cierre (T12): una inconsistencia que impide asignar el flujo bloquea
 * tanto el cierre ordinario como el excepcional, sin escribir snapshot.
 */
export function exigirIntegridadFinanciera(agregado: AgregadoFinanciero): void {
  if (agregado.integro) return;
  throw createError.conflict(
    "No se puede cerrar la caja: hay pagos con una asociación inconsistente. Revisalos antes de cerrar",
    {
      codigo: "INTEGRIDAD_FINANCIERA_INCONSISTENTE",
      inconsistencias: agregado.inconsistencias,
    },
  );
}

// ---------------------------------------------------------------------------
// Snapshot (ResumenFinancieroCierre v1)
// ---------------------------------------------------------------------------

/** Forma EXACTA del contrato v1: sólo `filas`, sin totales ni cantidades. */
export interface ResumenFinancieroCierreV1 {
  filas: FilaResumen[];
}

/** Snapshot v1 a guardar en `Caja.ResumenFinancieroCierre` (con `VERSION_RESUMEN_CIERRE`). */
export function construirSnapshotV1(
  agregado: Pick<AgregadoFinanciero, "filas">,
): ResumenFinancieroCierreV1 {
  return {
    filas: agregado.filas.map((f) => ({
      usuarioId: f.usuarioId,
      usuarioNombre: f.usuarioNombre,
      tipoPago: f.tipoPago,
      direccion: f.direccion,
      monto: f.monto,
    })),
  };
}

const snapshotV1Schema = z
  .object({
    filas: z.array(
      z
        .object({
          usuarioId: z.string().nullable(),
          usuarioNombre: z.string(),
          tipoPago: z.number().int(),
          direccion: z.enum(["ENTRADA", "SALIDA"]),
          monto: z.string().regex(/^-?\d+\.\d{2}$/),
        })
        .strict(),
    ),
  })
  .strict();

export type LecturaSnapshot =
  | { estado: "V1"; version: 1; filas: FilaResumen[] }
  /** Cierre anterior a T12 (o caja abierta): no hay snapshot ni se reconstruye. */
  | { estado: "LEGACY" }
  /** Hay snapshot de una versión que este lector no conoce. */
  | { estado: "NO_SOPORTADO"; version: number };

/**
 * Lee el snapshot de una caja por versión. Sin snapshot es LEGACY: no se
 * reconstruyen arqueos históricos. Un v1 con forma inválida es un dato dañado
 * (500), no se adivina.
 */
export function leerSnapshot(caja: {
  ResumenFinancieroCierre?: unknown;
  VersionResumenCierre?: number | null;
}): LecturaSnapshot {
  const version = caja.VersionResumenCierre ?? null;
  const json = caja.ResumenFinancieroCierre ?? null;
  if (version === null && json === null) return { estado: "LEGACY" };
  if (version === null || json === null) {
    throw createError.internal("El resumen de cierre de la caja está incompleto");
  }
  if (version !== VERSION_RESUMEN_CIERRE) {
    return { estado: "NO_SOPORTADO", version };
  }
  const parsed = snapshotV1Schema.safeParse(json);
  if (!parsed.success) {
    throw createError.internal("El resumen de cierre de la caja tiene un formato inválido");
  }
  return { estado: "V1", version: 1, filas: parsed.data.filas };
}

// ---------------------------------------------------------------------------
// Conciliación con las proyecciones (DetalleCaja y acumuladores de Caja)
// ---------------------------------------------------------------------------

export interface Desfase {
  fuente: "ACUMULADOR_CAJA" | "DETALLE_CAJA";
  tipoPago: number;
  /** Null en DetalleCaja (guarda el neto entrada - salida). */
  direccion: DireccionFlujo | null;
  /** Campo de Caja (`TotalEntradaEfectivo`...) o `DetalleCaja`. */
  campo: string;
  /** Importe del ledger (FormaPago). */
  ledger: string;
  /** Importe de la proyección. */
  proyeccion: string;
  /** `proyeccion - ledger`. */
  diferencia: string;
}

export interface ProyeccionesCaja {
  TotalEntradaEfectivo?: DecimalValue | null;
  TotalSalidaEfectivo?: DecimalValue | null;
  TotalEntradaTarjeta?: DecimalValue | null;
  TotalSalidaTarjeta?: DecimalValue | null;
  TotalEntradaCheque?: DecimalValue | null;
  TotalSalidaCheque?: DecimalValue | null;
  TotalEntradaTransf?: DecimalValue | null;
  TotalSalidaTransf?: DecimalValue | null;
  DetalleCaja?: { TipoPago: number; Monto: DecimalValue }[];
}

/** Medios con acumuladores propios. Cuenta corriente queda afuera: no es dinero. */
const ACUMULADORES: { tipoPago: number; entrada: keyof ProyeccionesCaja; salida: keyof ProyeccionesCaja }[] = [
  { tipoPago: TIPO_PAGO.EFECTIVO, entrada: "TotalEntradaEfectivo", salida: "TotalSalidaEfectivo" },
  { tipoPago: TIPO_PAGO.TARJETA, entrada: "TotalEntradaTarjeta", salida: "TotalSalidaTarjeta" },
  { tipoPago: TIPO_PAGO.CHEQUE, entrada: "TotalEntradaCheque", salida: "TotalSalidaCheque" },
  { tipoPago: TIPO_PAGO.TRANSFERENCIA, entrada: "TotalEntradaTransf", salida: "TotalSalidaTransf" },
];

/**
 * Compara el ledger con los acumuladores de Caja y con `DetalleCaja` y devuelve
 * los desfases. Es sólo un reporte: nunca cambia el efectivo esperado. La cuenta
 * corriente no se concilia (los acumuladores `*CtaCte` son una proyección legacy
 * que no es dinero).
 */
export function conciliarProyecciones(
  filas: FilaResumen[],
  proyecciones: ProyeccionesCaja,
): Desfase[] {
  const porMedio = new Map(derivarTotales(filas).porMedio.map((m) => [m.tipoPago, m]));
  const desfases: Desfase[] = [];

  const comparar = (
    fuente: Desfase["fuente"],
    tipoPago: number,
    direccion: DireccionFlujo | null,
    campo: string,
    ledger: Decimal,
    proyeccion: Decimal,
  ) => {
    if (ledger.equals(proyeccion)) return;
    desfases.push({
      fuente,
      tipoPago,
      direccion,
      campo,
      ledger: formatear(ledger),
      proyeccion: formatear(proyeccion),
      diferencia: formatear(proyeccion.minus(ledger)),
    });
  };

  for (const a of ACUMULADORES) {
    const m = porMedio.get(a.tipoPago);
    comparar(
      "ACUMULADOR_CAJA",
      a.tipoPago,
      "ENTRADA",
      a.entrada,
      new Prisma.Decimal(m?.entradas ?? 0),
      new Prisma.Decimal((proyecciones[a.entrada] as DecimalValue | null | undefined) ?? 0),
    );
    comparar(
      "ACUMULADOR_CAJA",
      a.tipoPago,
      "SALIDA",
      a.salida,
      new Prisma.Decimal(m?.salidas ?? 0),
      new Prisma.Decimal((proyecciones[a.salida] as DecimalValue | null | undefined) ?? 0),
    );
  }

  // DetalleCaja guarda el neto (entradas - salidas) por medio.
  const detalle = new Map<number, Decimal>();
  for (const d of proyecciones.DetalleCaja ?? []) {
    if (d.TipoPago === TIPO_PAGO.CUENTA_CORRIENTE) continue;
    detalle.set(
      d.TipoPago,
      (detalle.get(d.TipoPago) ?? new Prisma.Decimal(0)).plus(new Prisma.Decimal(d.Monto)),
    );
  }
  const medios = Array.from(new Set([...porMedio.keys(), ...detalle.keys()])).sort((a, b) => a - b);
  for (const tipoPago of medios) {
    const m = porMedio.get(tipoPago);
    comparar(
      "DETALLE_CAJA",
      tipoPago,
      null,
      "DetalleCaja",
      new Prisma.Decimal(m?.neto ?? 0),
      detalle.get(tipoPago) ?? new Prisma.Decimal(0),
    );
  }

  return desfases;
}

// ---------------------------------------------------------------------------
// Resumen de una caja para las respuestas (abierta, cerrada con snapshot, legacy)
// ---------------------------------------------------------------------------

/** Campos de `Caja` que usa el resumen (el `include` completo ya los trae). */
export interface CajaParaResumen extends ProyeccionesCaja {
  Id: bigint;
  TenantId: bigint;
  SucursalId: bigint | null;
  MontoInicial: DecimalValue;
  MontoCierre?: DecimalValue | null;
  FechaCierre?: Date | null;
  EfectivoEsperadoCierre?: DecimalValue | null;
  ResumenFinancieroCierre?: unknown;
  VersionResumenCierre?: number | null;
  TotalEntradaCtaCte?: DecimalValue | null;
  TotalSalidaCtaCte?: DecimalValue | null;
}

export type ResumenFinancieroDto =
  | {
      /** Caja abierta: calculado del ledger vigente (FormaPago). */
      origen: "LEDGER";
      legacy: false;
      version: 1;
      montoInicial: string;
      filas: FilaResumen[];
      totales: TotalesFinancieros;
      efectivoEsperado: string;
      cuentaCorriente: AgregadoFinanciero["cuentaCorriente"];
      integro: boolean;
    }
  | {
      /** Caja cerrada con snapshot: se renderiza desde lo congelado al cierre. */
      origen: "SNAPSHOT";
      legacy: false;
      version: 1;
      montoInicial: string;
      filas: FilaResumen[];
      totales: TotalesFinancieros;
      /** `Caja.EfectivoEsperadoCierre` (arqueo guardado). */
      efectivoEsperado: string | null;
      cuentaCorriente: null;
      integro: true;
    }
  | {
      /**
       * Cierre anterior al snapshot: sólo importes persistidos. `montoCierre` es el
       * efectivo contado; los acumuladores son proyecciones legacy. No se
       * reconstruye ningún arqueo.
       */
      origen: "LEGACY";
      legacy: true;
      version: null;
      montoInicial: string;
      montoCierre: string | null;
      filas: null;
      totales: null;
      efectivoEsperado: null;
      cuentaCorriente: null;
      acumuladoresLegacy: Record<string, string>;
      integro: true;
    }
  | {
      /** Snapshot de una versión que este lector no conoce. */
      origen: "NO_SOPORTADO";
      legacy: false;
      version: number;
      montoInicial: string;
      filas: null;
      totales: null;
      efectivoEsperado: null;
      cuentaCorriente: null;
      integro: true;
    };

export interface ResumenDeCaja {
  resumenFinanciero: ResumenFinancieroDto;
  /** Sólo en caja abierta; vacío si no se calculó el ledger. */
  inconsistencias: InconsistenciaFinanciera[];
  /** Desfases con DetalleCaja/acumuladores; sólo en caja abierta. */
  desfases: Desfase[];
}

const CAMPOS_LEGACY = [
  "TotalEntradaEfectivo",
  "TotalSalidaEfectivo",
  "TotalEntradaTarjeta",
  "TotalSalidaTarjeta",
  "TotalEntradaCheque",
  "TotalSalidaCheque",
  "TotalEntradaCtaCte",
  "TotalSalidaCtaCte",
  "TotalEntradaTransf",
  "TotalSalidaTransf",
] as const;

/**
 * Resumen financiero de una caja:
 * - abierta (`FechaCierre` null): ledger vigente completo (sin límite de 50),
 *   inconsistencias y desfases;
 * - cerrada con snapshot v1: el snapshot, sin releer el ledger;
 * - cerrada sin snapshot: `legacy`, sin reconstruir el arqueo.
 */
export async function resumirCaja(
  db: Prisma.TransactionClient,
  caja: CajaParaResumen,
): Promise<ResumenDeCaja> {
  const montoInicial = formatear(new Prisma.Decimal(caja.MontoInicial));

  if (caja.FechaCierre) {
    const lectura = leerSnapshot(caja);
    if (lectura.estado === "V1") {
      return {
        resumenFinanciero: {
          origen: "SNAPSHOT",
          legacy: false,
          version: 1,
          montoInicial,
          filas: lectura.filas,
          totales: derivarTotales(lectura.filas),
          efectivoEsperado:
            caja.EfectivoEsperadoCierre == null
              ? null
              : formatear(new Prisma.Decimal(caja.EfectivoEsperadoCierre)),
          cuentaCorriente: null,
          integro: true,
        },
        inconsistencias: [],
        desfases: [],
      };
    }
    if (lectura.estado === "NO_SOPORTADO") {
      return {
        resumenFinanciero: {
          origen: "NO_SOPORTADO",
          legacy: false,
          version: lectura.version,
          montoInicial,
          filas: null,
          totales: null,
          efectivoEsperado: null,
          cuentaCorriente: null,
          integro: true,
        },
        inconsistencias: [],
        desfases: [],
      };
    }
    const acumuladoresLegacy: Record<string, string> = {};
    for (const campo of CAMPOS_LEGACY) {
      const valor = (caja as unknown as Record<string, DecimalValue | null | undefined>)[campo];
      if (valor != null) acumuladoresLegacy[campo] = formatear(new Prisma.Decimal(valor));
    }
    return {
      resumenFinanciero: {
        origen: "LEGACY",
        legacy: true,
        version: null,
        montoInicial,
        montoCierre:
          caja.MontoCierre == null ? null : formatear(new Prisma.Decimal(caja.MontoCierre)),
        filas: null,
        totales: null,
        efectivoEsperado: null,
        cuentaCorriente: null,
        acumuladoresLegacy,
        integro: true,
      },
      inconsistencias: [],
      desfases: [],
    };
  }

  const filasLeidas = await leerFilasMonetarias(db, {
    tenantId: caja.TenantId,
    cajaId: caja.Id,
  });
  const agregado = construirAgregado(filasLeidas, {
    tenantId: caja.TenantId,
    cajaId: caja.Id,
    sucursalId: caja.SucursalId,
    montoInicial: caja.MontoInicial,
  });

  return {
    resumenFinanciero: {
      origen: "LEDGER",
      legacy: false,
      version: 1,
      montoInicial: agregado.montoInicial,
      filas: agregado.filas,
      totales: agregado.totales,
      efectivoEsperado: agregado.efectivoEsperado,
      cuentaCorriente: agregado.cuentaCorriente,
      integro: agregado.integro,
    },
    inconsistencias: agregado.inconsistencias,
    desfases: conciliarProyecciones(agregado.filas, caja),
  };
}

// ---------------------------------------------------------------------------
// Totales de varias cajas (resumen del día)
// ---------------------------------------------------------------------------

export interface TotalesVariasCajas {
  montoInicial: string;
  entradaEfectivo: string;
  salidaEfectivo: string;
  entradaTarjeta: string;
  salidaTarjeta: string;
  entradaCheque: string;
  salidaCheque: string;
  entradaTransf: string;
  salidaTransf: string;
  /** `montoInicial + entradas - salidas`, sólo efectivo. */
  efectivo: string;
  tarjeta: string;
  cheque: string;
  transferencia: string;
  /** Efectivo + tarjeta + cheque + transferencia. NO incluye cuenta corriente. */
  totalCaja: string;
  /** Crédito de cuenta corriente (sólo cajas abiertas: el snapshot v1 no lo guarda). Informativo. */
  creditoOtorgado: string;
  creditoRecibido: string;
}

/** Suma las filas de varias cajas (sin duplicar nada: cada caja ya viene agregada). */
export function totalizarCajas(
  cajas: {
    montoInicial: string;
    filas: FilaResumen[] | null;
    cuentaCorriente?: { creditoOtorgado: string; creditoRecibido: string } | null;
  }[],
): TotalesVariasCajas {
  const montoInicial = cajas.reduce(
    (acc, c) => acc.plus(new Prisma.Decimal(c.montoInicial)),
    new Prisma.Decimal(0),
  );
  const filas = cajas.flatMap((c) => c.filas ?? []);
  const porMedio = new Map(derivarTotales(filas).porMedio.map((m) => [m.tipoPago, m]));
  const medio = (tipoPago: number) => {
    const m = porMedio.get(tipoPago);
    return {
      e: new Prisma.Decimal(m?.entradas ?? 0),
      s: new Prisma.Decimal(m?.salidas ?? 0),
    };
  };

  const ef = medio(TIPO_PAGO.EFECTIVO);
  const ta = medio(TIPO_PAGO.TARJETA);
  const ch = medio(TIPO_PAGO.CHEQUE);
  const tr = medio(TIPO_PAGO.TRANSFERENCIA);
  const efectivo = montoInicial.plus(ef.e).minus(ef.s);
  const tarjeta = ta.e.minus(ta.s);
  const cheque = ch.e.minus(ch.s);
  const transferencia = tr.e.minus(tr.s);

  return {
    montoInicial: formatear(montoInicial),
    entradaEfectivo: formatear(ef.e),
    salidaEfectivo: formatear(ef.s),
    entradaTarjeta: formatear(ta.e),
    salidaTarjeta: formatear(ta.s),
    entradaCheque: formatear(ch.e),
    salidaCheque: formatear(ch.s),
    entradaTransf: formatear(tr.e),
    salidaTransf: formatear(tr.s),
    efectivo: formatear(efectivo),
    tarjeta: formatear(tarjeta),
    cheque: formatear(cheque),
    transferencia: formatear(transferencia),
    totalCaja: formatear(efectivo.plus(tarjeta).plus(cheque).plus(transferencia)),
    creditoOtorgado: formatear(
      cajas.reduce(
        (acc, c) => acc.plus(new Prisma.Decimal(c.cuentaCorriente?.creditoOtorgado ?? 0)),
        new Prisma.Decimal(0),
      ),
    ),
    creditoRecibido: formatear(
      cajas.reduce(
        (acc, c) => acc.plus(new Prisma.Decimal(c.cuentaCorriente?.creditoRecibido ?? 0)),
        new Prisma.Decimal(0),
      ),
    ),
  };
}
