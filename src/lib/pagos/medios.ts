/**
 * Reglas de los medios de pago (SPEC-PAGO-001): qué admite cada operación, el
 * medio por defecto y los textos. Funciones puras: las usan el servidor y las pantallas.
 */
import { TIPO_PAGO, TIPO_PAGO_LABELS } from "@/lib/constants/comprobantes";

export const TIPOS_TARJETA = ["CREDITO", "DEBITO"] as const;
export type TipoTarjetaPago = (typeof TIPOS_TARJETA)[number];

/** Los cinco medios, en el orden en que se ofrecen. */
export const MEDIOS_PAGO: readonly number[] = [
  TIPO_PAGO.EFECTIVO,
  TIPO_PAGO.TARJETA,
  TIPO_PAGO.TRANSFERENCIA,
  TIPO_PAGO.CHEQUE,
  TIPO_PAGO.CUENTA_CORRIENTE,
];

export const MAXIMO_CUPON = 50;
export const MAXIMO_CUOTAS = 60;

/** Una línea de pago como viaja entre la pantalla y la API. */
export interface LineaPago {
  tipoPago: number;
  monto: number;
  tipoTarjeta?: TipoTarjetaPago | null;
  tarjetaId?: number | null;
  cuponPago?: string | null;
  cantidadCuotas?: number | null;
  plataformaPagoId?: number | null;
  chequeId?: number | null;
  clienteId?: number | null;
}

export type OperacionPago =
  | "VENTA"
  | "COBRO_DIFERIDO"
  | "COBRO_CTA_CTE"
  | "COMPRA"
  | "PAGO_PROVEEDOR"
  | "GASTO"
  | "NOTA_CREDITO"
  | "NOTA_DEBITO"
  | "ENTREGA"
  | "RECEPCION"
  | "PAGO_RECEPCION";

interface ReglaOperacion {
  medios: readonly number[];
  /** Etiqueta, cupón y cuotas. */
  detalleTarjeta: boolean;
  plataforma: boolean;
  cheque: boolean;
  cliente: boolean;
  /** El dinero vuelve al cliente: vale aunque el medio esté deshabilitado (PD9). */
  aceptaDeshabilitado: boolean;
}

const { EFECTIVO, TARJETA, CHEQUE, CUENTA_CORRIENTE, TRANSFERENCIA } = TIPO_PAGO;
const SIN_CTA_CTE = [EFECTIVO, TARJETA, TRANSFERENCIA, CHEQUE];
const BASE: ReglaOperacion = {
  medios: MEDIOS_PAGO,
  detalleTarjeta: false,
  plataforma: false,
  cheque: false,
  cliente: false,
  aceptaDeshabilitado: false,
};
const CON_DETALLE = { ...BASE, detalleTarjeta: true, plataforma: true };

/** Qué admite cada operación (plan §5). */
export const REGLAS_PAGO: Record<OperacionPago, ReglaOperacion> = {
  VENTA: { ...CON_DETALLE, cheque: true, cliente: true },
  COBRO_DIFERIDO: CON_DETALLE,
  COBRO_CTA_CTE: { ...CON_DETALLE, medios: SIN_CTA_CTE, cheque: true },
  COMPRA: CON_DETALLE,
  PAGO_PROVEEDOR: { ...CON_DETALLE, medios: SIN_CTA_CTE },
  GASTO: { ...CON_DETALLE, medios: SIN_CTA_CTE },
  NOTA_CREDITO: {
    ...BASE,
    medios: [CUENTA_CORRIENTE, EFECTIVO, TRANSFERENCIA, TARJETA],
    cliente: true,
    aceptaDeshabilitado: true,
  },
  NOTA_DEBITO: { ...BASE, medios: [CUENTA_CORRIENTE, EFECTIVO, TRANSFERENCIA], cliente: true },
  ENTREGA: { ...BASE, medios: [EFECTIVO, TRANSFERENCIA, CHEQUE], cheque: true },
  RECEPCION: BASE,
  PAGO_RECEPCION: { ...BASE, medios: SIN_CTA_CTE },
};

export const esMedioValido = (tipoPago: number): boolean => MEDIOS_PAGO.includes(tipoPago);

/** La plataforma no va con efectivo: lo que se paga en una red externa no entra en la caja (PD10). */
export const admitePlataforma = (tipoPago: number): boolean =>
  tipoPago === TARJETA || tipoPago === TRANSFERENCIA;

export const textoMedio = (tipoPago: number): string =>
  TIPO_PAGO_LABELS[tipoPago] ?? "Medio desconocido";

/** Medios habilitados del comercio; sin configuración, los cinco (PD1). */
export function mediosHabilitados(guardados: readonly number[] | null | undefined): number[] {
  if (!guardados) return [...MEDIOS_PAGO];
  return MEDIOS_PAGO.filter((m) => guardados.includes(m));
}

/** Medios que se ofrecen en una operación. */
export function mediosElegibles(
  operacion: OperacionPago,
  habilitados: readonly number[],
): number[] {
  const regla = REGLAS_PAGO[operacion];
  return MEDIOS_PAGO.filter(
    (m) => regla.medios.includes(m) && (regla.aceptaDeshabilitado || habilitados.includes(m)),
  );
}

/**
 * Medio por defecto guardado (PD5). El 0 de las altas anteriores es Efectivo,
 * como lo leyó siempre el POS. Un código desconocido no se convierte: `null`.
 */
export function leerMedioPorDefecto(guardado: number | null | undefined): number | null {
  if (guardado === null || guardado === undefined || guardado === 0) return EFECTIVO;
  return esMedioValido(guardado) ? guardado : null;
}

/** Medio con el que arranca el selector; `null` si no se puede usar: no se reemplaza por otro (PD13). */
export function medioInicial(
  guardado: number | null | undefined,
  elegibles: readonly number[],
): number | null {
  const medio = leerMedioPorDefecto(guardado);
  return medio !== null && elegibles.includes(medio) ? medio : null;
}

function cumpleLuhn(digitos: string): boolean {
  let suma = 0;
  for (let i = 0; i < digitos.length; i++) {
    let d = Number(digitos[digitos.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    suma += d;
  }
  return suma % 10 === 0;
}

/**
 * Verdadero si el texto contiene lo que parece un número de tarjeta (PD11), con o
 * sin separadores. Mira grupos completos de dígitos: buscar dentro de un número
 * largo marcaría cupones válidos.
 */
export function contieneNumeroDeTarjeta(texto: string): boolean {
  for (const tramo of texto.match(/\d(?:[\s.-]*\d)*/g) ?? []) {
    const grupos = tramo.split(/\D+/);
    for (let desde = 0; desde < grupos.length; desde++) {
      let digitos = "";
      for (let hasta = desde; hasta < grupos.length && digitos.length < 19; hasta++) {
        digitos += grupos[hasta];
        // Una fila de ceros cumple la cuenta, pero no es una tarjeta
        const largoValido = digitos.length >= 13 && digitos.length <= 19;
        if (largoValido && /[1-9]/.test(digitos) && cumpleLuhn(digitos)) return true;
      }
    }
  }
  return false;
}

export interface ProblemaLinea {
  campo: keyof LineaPago;
  mensaje: string;
}

const tiene = (v: unknown): boolean => v !== null && v !== undefined && v !== "";

/**
 * Lo que está mal en una línea para esa operación. No mira la disponibilidad ni
 * la pertenencia: eso necesita la base. Los mensajes nunca repiten el valor.
 *
 * `exigirSubtipo: false` es para editar un gasto anterior, que no lo tenía.
 */
export function problemasDeLinea(
  linea: LineaPago,
  operacion: OperacionPago,
  { exigirSubtipo = true }: { exigirSubtipo?: boolean } = {},
): ProblemaLinea[] {
  const regla = REGLAS_PAGO[operacion];
  const problemas: ProblemaLinea[] = [];
  const agregar = (campo: keyof LineaPago, mensaje: string) => problemas.push({ campo, mensaje });

  if (!esMedioValido(linea.tipoPago)) {
    agregar("tipoPago", "Medio de pago inválido");
    return problemas;
  }
  if (!regla.medios.includes(linea.tipoPago)) {
    agregar("tipoPago", `${textoMedio(linea.tipoPago)} no se puede usar en esta operación`);
  }

  const esTarjeta = linea.tipoPago === TARJETA;
  if (!esTarjeta && tiene(linea.tipoTarjeta)) {
    agregar("tipoTarjeta", "Crédito o débito es solo para tarjeta");
  }
  if (esTarjeta && exigirSubtipo && !tiene(linea.tipoTarjeta)) {
    agregar("tipoTarjeta", "Indicá si la tarjeta es de crédito o de débito");
  }

  for (const campo of ["tarjetaId", "cuponPago", "cantidadCuotas"] as const) {
    if (!tiene(linea[campo])) continue;
    if (!regla.detalleTarjeta) agregar(campo, "Esta operación no admite el detalle de la tarjeta");
    else if (!esTarjeta) agregar(campo, "El detalle de la tarjeta es solo para tarjeta");
    else if (campo === "cantidadCuotas" && linea.tipoTarjeta !== "CREDITO") {
      agregar(campo, "Las cuotas son solo para crédito");
    }
  }
  if (linea.cuponPago && contieneNumeroDeTarjeta(linea.cuponPago)) {
    agregar("cuponPago", "El cupón no puede contener un número de tarjeta");
  }

  if (tiene(linea.plataformaPagoId)) {
    if (!regla.plataforma) agregar("plataformaPagoId", "Esta operación no admite plataforma");
    else if (!admitePlataforma(linea.tipoPago)) {
      agregar("plataformaPagoId", "La plataforma va con tarjeta o transferencia");
    }
  }
  if (tiene(linea.chequeId)) {
    if (!regla.cheque) agregar("chequeId", "Esta operación no admite elegir un cheque");
    else if (linea.tipoPago !== CHEQUE) agregar("chequeId", "El cheque es solo para pagos con cheque");
  }
  if (tiene(linea.clienteId) && !regla.cliente) {
    agregar("clienteId", "Esta operación no admite el cliente en el pago");
  }
  return problemas;
}

/** "Tarjeta de crédito", "Tarjeta (sin especificar)" para las anteriores, o el medio. */
export function textoMedioDeLinea(linea: { tipoPago: number; tipoTarjeta?: string | null }): string {
  if (linea.tipoPago !== TARJETA) return textoMedio(linea.tipoPago);
  if (linea.tipoTarjeta === "CREDITO") return "Tarjeta de crédito";
  if (linea.tipoTarjeta === "DEBITO") return "Tarjeta de débito";
  return "Tarjeta (sin especificar)";
}

/** Medio y detalle en un renglón: "Tarjeta de crédito · Visa · 3 cuotas · Payway". */
export function textoLineaPago(linea: {
  tipoPago: number;
  tipoTarjeta?: string | null;
  tarjeta?: string | null;
  cantidadCuotas?: number | null;
  cuponPago?: string | null;
  plataforma?: string | null;
}): string {
  const cuotas = linea.cantidadCuotas;
  return [
    textoMedioDeLinea(linea),
    linea.tarjeta,
    cuotas ? `${cuotas} ${cuotas === 1 ? "cuota" : "cuotas"}` : null,
    linea.cuponPago ? `Cupón ${linea.cuponPago}` : null,
    linea.plataforma,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Una fila de `FormaPago` como llega en el JSON de la API. */
interface FilaFormaPago {
  TipoPago: number | string;
  Monto: number | string;
  TipoTarjeta?: string | null;
  PlataformaPagoId?: number | string | null;
  PlataformaNombre?: string | null;
  FormaPago_Tarjeta?: {
    TarjetaId?: number | string | null;
    CuponPago?: string | null;
    CantidadCuotas?: number | null;
    Tarjeta?: { Descripcion: string } | null;
  } | null;
}

const idONulo = (v: number | string | null | undefined): number | null => (v == null ? null : Number(v));

/** Un pago guardado, para mostrarlo o editarlo. La plataforma lleva el nombre con que se cobró. */
export function lineaDeFormaPago(fp: FilaFormaPago) {
  const tarjeta = fp.FormaPago_Tarjeta;
  const tipoTarjeta = TIPOS_TARJETA.find((t) => t === fp.TipoTarjeta) ?? null;
  return {
    tipoPago: Number(fp.TipoPago),
    monto: Number(fp.Monto),
    tipoTarjeta,
    tarjetaId: idONulo(tarjeta?.TarjetaId),
    tarjeta: tarjeta?.Tarjeta?.Descripcion ?? null,
    cuponPago: tarjeta?.CuponPago || null,
    // En los pagos anteriores, sin crédito o débito, un 1 quería decir "sin dato"
    cantidadCuotas: tipoTarjeta === "CREDITO" ? (tarjeta?.CantidadCuotas ?? null) : null,
    plataformaPagoId: idONulo(fp.PlataformaPagoId),
    plataforma: fp.PlataformaNombre ?? null,
  };
}
