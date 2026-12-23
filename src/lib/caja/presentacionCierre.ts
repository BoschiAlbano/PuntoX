/**
 * Presentación del resumen de cierre de caja (SPEC-CAJA-001 T17).
 *
 * Helper PURO y seguro para el cliente (no importa Prisma ni Zod en runtime) que
 * comparten el reporte imprimible y el correo de cierre. Recibe el resumen que ya
 * arma `resumirCaja` (DTO de `GET /api/caja?id=`) o, si sólo hay una fila de
 * `Caja`, lo lee del snapshot `ResumenFinancieroCierre` v1.
 *
 * Reglas:
 * - NUNCA vuelve a sumar FormaPago, Movimiento ni DetalleCaja: sólo agrupa las
 *   filas ya clasificadas del snapshot (o del agregado vigente en caja abierta).
 * - El efectivo esperado sale del DTO / `Caja.EfectivoEsperadoCierre`; no se recalcula.
 * - Cajas cerradas sin snapshot son LEGACY: importes persistidos, sin arqueo.
 * - `Caja.Ganancia` no se presenta nunca (se escribe en 0 al abrir: no es ganancia).
 *
 * Los importes viajan como texto con 2 decimales (Decimal(18,2)); las sumas se
 * hacen en centavos enteros para no arrastrar errores de coma flotante.
 */
import { TIPO_PAGO, TIPO_PAGO_LABELS } from "@/lib/constants/comprobantes";

/** Mismo texto que `ETIQUETA_SIN_AUTOR` de `resumenFinanciero.ts` (que arrastra Prisma). */
export const ETIQUETA_SIN_AUTOR_CIERRE = "Sin autor (histórico)";

export type OrigenCierre =
  | "LEDGER"
  | "SNAPSHOT"
  | "LEGACY"
  | "NO_SOPORTADO"
  | "ILEGIBLE"
  | "SIN_RESUMEN";

export interface FilaCierre {
  usuarioId: string | null;
  usuarioNombre: string;
  tipoPago: number;
  direccion: "ENTRADA" | "SALIDA";
  /** Decimal(18,2) como texto. */
  monto: string;
}

type Importe = string | number | { toString(): string } | null | undefined;

/** Resumen de entrada: forma compatible con `resumenFinanciero` del GET /api/caja. */
export interface EntradaResumenCierre {
  origen: "LEDGER" | "SNAPSHOT" | "LEGACY" | "NO_SOPORTADO" | "ILEGIBLE";
  version?: number | null;
  montoInicial?: Importe;
  montoCierre?: Importe;
  filas?: FilaCierre[] | null;
  efectivoEsperado?: Importe;
  cuentaCorriente?: {
    creditoOtorgado: string;
    creditoRecibido: string;
    cantidad?: number;
  } | null;
  acumuladoresLegacy?: Record<string, Importe> | null;
}

/** Campos de `Caja` que usa la presentación (el JSON de la API trae los Decimal como texto). */
export interface CamposCajaCierre {
  MontoInicial?: Importe;
  MontoCierre?: Importe;
  FechaCierre?: Date | string | null;
  EfectivoEsperadoCierre?: Importe;
  DiferenciaCierre?: Importe;
  MotivoDiferencia?: string | null;
  TipoCierre?: string | null;
  MotivoCierreExcepcional?: string | null;
  ResumenFinancieroCierre?: unknown;
  VersionResumenCierre?: number | null;
  TotalEntradaEfectivo?: Importe;
  TotalSalidaEfectivo?: Importe;
  TotalEntradaTarjeta?: Importe;
  TotalSalidaTarjeta?: Importe;
  TotalEntradaCheque?: Importe;
  TotalSalidaCheque?: Importe;
  TotalEntradaTransf?: Importe;
  TotalSalidaTransf?: Importe;
  TotalEntradaCtaCte?: Importe;
  TotalSalidaCtaCte?: Importe;
}

export interface LineaMedio {
  tipoPago: number;
  medio: string;
  entradas: string;
  salidas: string;
  neto: string;
}

export interface BloqueUsuario {
  usuarioId: string | null;
  nombre: string;
  /** Actor histórico sin autor: se muestra como tal. */
  desconocido: boolean;
  medios: LineaMedio[];
  entradas: string;
  salidas: string;
  neto: string;
}

export interface ArqueoPresentado {
  esperado: string | null;
  contado: string | null;
  /** `contado - esperado`. */
  diferencia: string | null;
  /** Sólo si hay diferencia. */
  motivoDiferencia: string | null;
  tipoCierre: "ORDINARIO" | "EXCEPCIONAL" | null;
  /** Sólo en cierres excepcionales. */
  motivoCierreExcepcional: string | null;
}

export interface AcumuladorLegacy {
  medio: string;
  entradas: string | null;
  salidas: string | null;
}

export interface PresentacionCierre {
  origen: OrigenCierre;
  legacy: boolean;
  /** Leyenda a mostrar arriba del resumen (legacy, versión no soportada, etc.). */
  aviso: string | null;
  montoInicial: string;
  totales: { entradas: string; salidas: string; neto: string } | null;
  porMedio: LineaMedio[] | null;
  porUsuario: BloqueUsuario[] | null;
  arqueo: ArqueoPresentado | null;
  /** Crédito de cuenta corriente (no es dinero); sólo si hubo. */
  cuentaCorriente: { creditoOtorgado: string; creditoRecibido: string; cantidad: number } | null;
  /** Importes persistidos de una caja sin snapshot o sin resumen; sin arqueo. */
  legacyDatos: { montoCierre: string | null; acumuladores: AcumuladorLegacy[] } | null;
}

// ---------------------------------------------------------------------------
// Importes
// ---------------------------------------------------------------------------

/** Texto o número a centavos enteros (redondea mitad hacia arriba). Lanza si no es un número. */
export function aCentavos(valor: Importe): number {
  if (valor === null || valor === undefined || valor === "") return 0;
  const numero = typeof valor === "number" ? valor : Number(String(valor).trim());
  if (!Number.isFinite(numero)) {
    throw new Error(`Importe inválido: ${String(valor)}`);
  }
  const abs = Math.round(Math.abs(numero) * 100 + 1e-7);
  return numero < 0 ? -abs : abs;
}

/** Centavos enteros a texto con 2 decimales, sin "-0.00". */
export function deCentavos(centavos: number): string {
  const entero = Math.round(centavos);
  const abs = Math.abs(entero);
  const texto = String(abs).padStart(3, "0");
  const signo = entero < 0 ? "-" : "";
  return `${signo}${texto.slice(0, -2)}.${texto.slice(-2)}`;
}

/** Importe como "$ 1.234,56" listo para mostrar (igual al que usan las pantallas de caja). */
export function formatearImporteCierre(valor: Importe): string {
  const numero = aCentavos(valor) / 100;
  const abs = Math.abs(numero).toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${numero < 0 ? "-" : ""}$${abs}`;
}

/** Texto de la diferencia de arqueo: "Sin diferencia", "Sobran $X" o "Faltan $X". */
export function textoDiferenciaCierre(diferencia: Importe): string {
  const c = aCentavos(diferencia);
  if (c === 0) return "Sin diferencia";
  return `${c > 0 ? "Sobran" : "Faltan"} ${formatearImporteCierre(deCentavos(Math.abs(c)))}`;
}

export function etiquetaMedio(tipoPago: number): string {
  return TIPO_PAGO_LABELS[tipoPago] ?? `Medio desconocido (${tipoPago})`;
}

// ---------------------------------------------------------------------------
// Lectura del snapshot desde una fila de Caja (sin Prisma ni Zod)
// ---------------------------------------------------------------------------

const MONTO_RE = /^-?\d+\.\d{2}$/;

function esFilaValida(f: unknown): f is FilaCierre {
  if (!f || typeof f !== "object") return false;
  const x = f as Record<string, unknown>;
  return (
    (x.usuarioId === null || typeof x.usuarioId === "string") &&
    typeof x.usuarioNombre === "string" &&
    Number.isInteger(x.tipoPago) &&
    (x.direccion === "ENTRADA" || x.direccion === "SALIDA") &&
    typeof x.monto === "string" &&
    MONTO_RE.test(x.monto)
  );
}

/**
 * Resumen de una `Caja` ya cerrada, leído de su snapshot. Devuelve null si la
 * caja sigue abierta (no hay snapshot que presentar: usar el DTO de la API).
 * Sin snapshot es LEGACY; una versión desconocida o un JSON dañado se informan
 * como tales, nunca se reconstruyen.
 */
export function resumenDesdeCaja(caja: CamposCajaCierre): EntradaResumenCierre | null {
  if (!caja.FechaCierre) return null;
  const base = { montoInicial: caja.MontoInicial, montoCierre: caja.MontoCierre };
  const version = caja.VersionResumenCierre ?? null;
  const json = caja.ResumenFinancieroCierre ?? null;

  if (version === null && json === null) {
    return { ...base, origen: "LEGACY", version: null };
  }
  if (version !== 1) {
    return { ...base, origen: version === null ? "ILEGIBLE" : "NO_SOPORTADO", version };
  }
  const filas = (json as { filas?: unknown } | null)?.filas;
  if (!Array.isArray(filas) || !filas.every(esFilaValida)) {
    return { ...base, origen: "ILEGIBLE", version };
  }
  return { ...base, origen: "SNAPSHOT", version: 1, filas, efectivoEsperado: caja.EfectivoEsperadoCierre };
}

// ---------------------------------------------------------------------------
// Presentación
// ---------------------------------------------------------------------------

const AVISO_LEGACY =
  "Caja cerrada antes del resumen versionado: se muestran sólo los importes guardados. No hay arqueo ni desglose por usuario.";

const AVISOS: Partial<Record<OrigenCierre, string>> = {
  LEGACY: AVISO_LEGACY,
  NO_SOPORTADO:
    "El resumen de este cierre tiene una versión que este sistema no reconoce. No se muestra el desglose.",
  ILEGIBLE: "El resumen guardado de este cierre está incompleto o dañado. No se muestra el desglose.",
  SIN_RESUMEN:
    "Resumen financiero no disponible: se muestran los acumulados de la caja sólo como referencia.",
};

function agruparFilas(filas: FilaCierre[]) {
  const medios = new Map<number, { e: number; s: number }>();
  const usuarios = new Map<
    string,
    {
      id: string | null;
      nombre: string;
      medios: Map<number, { e: number; s: number }>;
      e: number;
      s: number;
    }
  >();
  let entradas = 0;
  let salidas = 0;

  for (const f of filas) {
    const monto = aCentavos(f.monto);
    const medio = medios.get(f.tipoPago) ?? { e: 0, s: 0 };
    const clave = f.usuarioId ?? "";
    const usuario = usuarios.get(clave) ?? {
      id: f.usuarioId,
      nombre: f.usuarioNombre,
      medios: new Map<number, { e: number; s: number }>(),
      e: 0,
      s: 0,
    };
    const medioUsuario = usuario.medios.get(f.tipoPago) ?? { e: 0, s: 0 };
    if (f.direccion === "ENTRADA") {
      entradas += monto;
      medio.e += monto;
      usuario.e += monto;
      medioUsuario.e += monto;
    } else {
      salidas += monto;
      medio.s += monto;
      usuario.s += monto;
      medioUsuario.s += monto;
    }
    medios.set(f.tipoPago, medio);
    usuario.medios.set(f.tipoPago, medioUsuario);
    usuarios.set(clave, usuario);
  }

  const linea = (tipoPago: number, m: { e: number; s: number }): LineaMedio => ({
    tipoPago,
    medio: etiquetaMedio(tipoPago),
    entradas: deCentavos(m.e),
    salidas: deCentavos(m.s),
    neto: deCentavos(m.e - m.s),
  });
  const porTipo = (a: [number, unknown], b: [number, unknown]) => a[0] - b[0];

  return {
    totales: {
      entradas: deCentavos(entradas),
      salidas: deCentavos(salidas),
      neto: deCentavos(entradas - salidas),
    },
    porMedio: Array.from(medios.entries())
      .sort(porTipo)
      .map(([tipoPago, m]) => linea(tipoPago, m)),
    porUsuario: Array.from(usuarios.values()).map((u): BloqueUsuario => {
      const desconocido = u.id === null;
      return {
        usuarioId: u.id,
        nombre: desconocido
          ? ETIQUETA_SIN_AUTOR_CIERRE
          : u.nombre.trim() || `Usuario ${u.id}`,
        desconocido,
        medios: Array.from(u.medios.entries())
          .sort(porTipo)
          .map(([tipoPago, m]) => linea(tipoPago, m)),
        entradas: deCentavos(u.e),
        salidas: deCentavos(u.s),
        neto: deCentavos(u.e - u.s),
      };
    }),
  };
}

/** Acumuladores persistidos (proyección legacy) por medio, sólo los que vienen informados. */
function acumuladoresDe(fuente: Record<string, Importe> | CamposCajaCierre): AcumuladorLegacy[] {
  const f = fuente as Record<string, Importe>;
  const medios: [string, string, string][] = [
    [etiquetaMedio(TIPO_PAGO.EFECTIVO), "TotalEntradaEfectivo", "TotalSalidaEfectivo"],
    [etiquetaMedio(TIPO_PAGO.TARJETA), "TotalEntradaTarjeta", "TotalSalidaTarjeta"],
    [etiquetaMedio(TIPO_PAGO.CHEQUE), "TotalEntradaCheque", "TotalSalidaCheque"],
    [etiquetaMedio(TIPO_PAGO.TRANSFERENCIA), "TotalEntradaTransf", "TotalSalidaTransf"],
    ["Cuenta corriente (crédito, no es dinero)", "TotalEntradaCtaCte", "TotalSalidaCtaCte"],
  ];
  const importe = (v: Importe) => (v === null || v === undefined ? null : deCentavos(aCentavos(v)));
  return medios
    .map(([medio, e, s]) => ({ medio, entradas: importe(f[e]), salidas: importe(f[s]) }))
    .filter((a) => a.entradas !== null || a.salidas !== null);
}

function tipoCierreDe(valor: string | null | undefined): "ORDINARIO" | "EXCEPCIONAL" | null {
  return valor === "ORDINARIO" || valor === "EXCEPCIONAL" ? valor : null;
}

/**
 * Arma todo lo que muestran el reporte y el correo. `resumen` es el DTO
 * `resumenFinanciero` (o `resumenDesdeCaja`); con null no hay resumen y sólo se
 * ofrecen los acumulados de la caja como referencia.
 */
export function presentarCierre(
  resumen: EntradaResumenCierre | null | undefined,
  caja: CamposCajaCierre,
): PresentacionCierre {
  const montoInicial = deCentavos(aCentavos(resumen?.montoInicial ?? caja.MontoInicial));

  if (!resumen) {
    return {
      origen: "SIN_RESUMEN",
      legacy: false,
      aviso: AVISOS.SIN_RESUMEN ?? null,
      montoInicial,
      totales: null,
      porMedio: null,
      porUsuario: null,
      arqueo: null,
      cuentaCorriente: null,
      legacyDatos: { montoCierre: null, acumuladores: acumuladoresDe(caja) },
    };
  }

  const origen = resumen.origen;
  const sinDesglose = {
    totales: null,
    porMedio: null,
    porUsuario: null,
    arqueo: null,
    cuentaCorriente: null,
  } as const;

  if (origen === "LEGACY") {
    const contado = resumen.montoCierre ?? caja.MontoCierre;
    return {
      ...sinDesglose,
      origen,
      legacy: true,
      aviso: AVISOS.LEGACY ?? null,
      montoInicial,
      legacyDatos: {
        montoCierre: contado == null ? null : deCentavos(aCentavos(contado)),
        acumuladores: acumuladoresDe(resumen.acumuladoresLegacy ?? caja),
      },
    };
  }

  if (origen === "NO_SOPORTADO" || origen === "ILEGIBLE" || !resumen.filas) {
    const contado = resumen.montoCierre ?? caja.MontoCierre;
    return {
      ...sinDesglose,
      origen: origen === "NO_SOPORTADO" ? "NO_SOPORTADO" : "ILEGIBLE",
      legacy: false,
      aviso: AVISOS[origen === "NO_SOPORTADO" ? "NO_SOPORTADO" : "ILEGIBLE"] ?? null,
      montoInicial,
      legacyDatos: {
        montoCierre: contado == null ? null : deCentavos(aCentavos(contado)),
        acumuladores: [],
      },
    };
  }

  // LEDGER (caja abierta) o SNAPSHOT (cierre nuevo): filas ya clasificadas.
  const { totales, porMedio, porUsuario } = agruparFilas(resumen.filas);
  const esperadoBruto = resumen.efectivoEsperado ?? caja.EfectivoEsperadoCierre;
  const esperado = esperadoBruto == null ? null : deCentavos(aCentavos(esperadoBruto));

  let arqueo: ArqueoPresentado | null = null;
  if (esperado !== null) {
    const contadoBruto = origen === "SNAPSHOT" ? (caja.MontoCierre ?? resumen.montoCierre) : null;
    const contado = contadoBruto == null ? null : deCentavos(aCentavos(contadoBruto));
    const diferencia =
      caja.DiferenciaCierre != null
        ? deCentavos(aCentavos(caja.DiferenciaCierre))
        : contado !== null
          ? deCentavos(aCentavos(contado) - aCentavos(esperado))
          : null;
    const tipoCierre = origen === "SNAPSHOT" ? tipoCierreDe(caja.TipoCierre) : null;
    arqueo = {
      esperado,
      contado,
      diferencia,
      motivoDiferencia:
        diferencia !== null && aCentavos(diferencia) !== 0
          ? (caja.MotivoDiferencia?.trim() || null)
          : null,
      tipoCierre,
      motivoCierreExcepcional:
        tipoCierre === "EXCEPCIONAL" ? (caja.MotivoCierreExcepcional?.trim() || null) : null,
    };
  }

  const cc = resumen.cuentaCorriente;
  const hayCredito =
    !!cc && (aCentavos(cc.creditoOtorgado) !== 0 || aCentavos(cc.creditoRecibido) !== 0);

  return {
    origen,
    legacy: false,
    aviso: null,
    montoInicial,
    totales,
    porMedio,
    porUsuario,
    arqueo,
    cuentaCorriente: hayCredito
      ? {
          creditoOtorgado: deCentavos(aCentavos(cc!.creditoOtorgado)),
          creditoRecibido: deCentavos(aCentavos(cc!.creditoRecibido)),
          cantidad: cc!.cantidad ?? 0,
        }
      : null,
    legacyDatos: null,
  };
}
