/**
 * Política de autorización fiscal (SPEC-FISC-005): cuándo se puede elegir entre autorizar
 * en ARCA al confirmar o hacerlo después.
 *
 * Funciones puras, sin Prisma ni red. La pantalla y la confirmación usan el mismo evaluador
 * (PD4): lo que se ofrece y lo que se acepta salen de la misma regla. La lectura de la base
 * está en `politicaAutorizacion.db.ts`.
 */
import { DIAS_PLAZO_ARCA } from "@/lib/constants/afip";
import { sumarDias } from "@/lib/utils/rangoFechas";

export const MODALIDADES_AUTORIZACION = ["AUTOMATICA", "DELEGADA_CONTROLADA"] as const;
export type ModalidadAutorizacion = (typeof MODALIDADES_AUTORIZACION)[number];

/** Lo que guarda el comercio, o una sucursal con configuración propia. */
export interface PoliticaGuardada {
  modalidad: ModalidadAutorizacion;
  /** Valor inicial del control en operaciones elegibles. */
  solicitarAlConfirmar: boolean;
}

export interface PoliticaEfectiva extends PoliticaGuardada {
  /** La sucursal no tiene configuración propia y usa la del comercio. */
  heredada: boolean;
}

/** Valor de fábrica: todo comercio autoriza automáticamente. */
export const POLITICA_POR_DEFECTO: PoliticaGuardada = {
  modalidad: "AUTOMATICA",
  solicitarAlConfirmar: true,
};

interface FilaPolitica {
  PoliticaAutorizacion?: ModalidadAutorizacion | null;
  SolicitarArcaAlConfirmar?: boolean | null;
}

/**
 * Herencia (PD3): la configuración propia de la sucursal es completa. Sin modalidad propia
 * hereda las dos cosas; con modalidad propia no mira nada del comercio.
 */
export function resolverPoliticaEfectiva(
  sucursal: FilaPolitica | null | undefined,
  comercio: FilaPolitica | null | undefined,
): PoliticaEfectiva {
  const propia = !!sucursal?.PoliticaAutorizacion;
  const fila = propia ? sucursal : comercio;
  return {
    modalidad: fila?.PoliticaAutorizacion ?? POLITICA_POR_DEFECTO.modalidad,
    solicitarAlConfirmar:
      fila?.SolicitarArcaAlConfirmar ?? POLITICA_POR_DEFECTO.solicitarAlConfirmar,
    heredada: !propia,
  };
}

/** Operaciones de la matriz §5.2 de la spec. */
export type OperacionAutorizable =
  | "nota-credito"
  | "nota-debito"
  | "venta"
  | "cobro"
  | "pedido-b2b"
  | "no-fiscal";

/** Regla que habilita la elección; queda guardada con la decisión. */
export const REGLA_NOTA_CON_CAE = "NOTA_SOBRE_FACTURA_CON_CAE";

export interface EntradaElegibilidad {
  operacion: OperacionAutorizable;
  politica: PoliticaGuardada;
  /** El comercio usa ARCA (plan, interruptor y certificados). */
  arcaHabilitada: boolean;
  /** `facturacion:set` con acceso a la sucursal. */
  tienePermiso: boolean;
  /** Notas: la factura asociada tiene CAE. */
  facturaAutorizada?: boolean;
}

export interface ElegibilidadAutorizacion {
  /** La operación admite autorizarse después, sin mirar el permiso de quien opera. */
  elegible: boolean;
  /** Se muestra el control: elegible y con permiso. */
  ofrecer: boolean;
  /** Valor inicial del control. Siempre `true` si no se ofrece. */
  valorInicial: boolean;
  regla: string | null;
  /** Por qué no es elegible. */
  motivo: string | null;
}

/** Lista cerrada de operaciones que pueden autorizarse después (PD1). */
const ELEGIBLES: readonly OperacionAutorizable[] = ["nota-credito", "nota-debito"];

function motivoNoElegible(e: EntradaElegibilidad): string | null {
  if (e.operacion === "no-fiscal") return "Este comprobante no se autoriza en ARCA.";
  if (!e.arcaHabilitada) return "El comercio no tiene ARCA habilitada.";
  if (!ELEGIBLES.includes(e.operacion)) {
    return "Esta operación requiere autorización fiscal inmediata: no se puede dejar para después.";
  }
  if (e.politica.modalidad !== "DELEGADA_CONTROLADA") {
    return "La sucursal autoriza en ARCA automáticamente: no se puede dejar para después.";
  }
  if (!e.facturaAutorizada) return "La factura asociada no está autorizada por ARCA.";
  return null;
}

/** Única regla que decide si se puede elegir la oportunidad de autorización (§5.2 y §6). */
export function evaluarElegibilidadAutorizacion(
  entrada: EntradaElegibilidad,
): ElegibilidadAutorizacion {
  const motivo = motivoNoElegible(entrada);
  const elegible = motivo === null;
  const ofrecer = elegible && entrada.tienePermiso;
  return {
    elegible,
    ofrecer,
    valorInicial: ofrecer ? entrada.politica.solicitarAlConfirmar : true,
    regla: elegible ? REGLA_NOTA_CON_CAE : null,
    motivo,
  };
}

/**
 * Último día (`AAAA-MM-DD`) en que ARCA acepta un comprobante con esa fecha (PD11). Es un
 * tope técnico de referencia: no es un plazo legal ni bloquea nada.
 */
export function plazoDeReferencia(diaComprobante: string): string {
  return sumarDias(diaComprobante, DIAS_PLAZO_ARCA);
}
