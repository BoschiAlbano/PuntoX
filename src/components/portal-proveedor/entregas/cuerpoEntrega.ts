/**
 * Arma el cuerpo de una entrega (parada o local) a partir de lo que se cargó en el formulario
 * (SPEC-PROV-008, D6 a D8). Valida lo que se puede ver en pantalla antes de ir al servidor;
 * las reglas de verdad (cantidades, medios, caja) las controla el servidor. Función pura.
 */
import { milesimas } from "@/lib/stock/cantidad";
import {
  TIPO_PAGO_CHEQUE,
  TIPO_PAGO_EFECTIVO,
  TIPO_PAGO_TRANSFERENCIA,
  aCentavos,
  aNumero,
  recibidoPorLaTienda,
  type CobroEnviado,
  type CondicionPago,
  type FormaPagoEnviada,
  type MotivoDiferencia,
  type MotivoNoEntrega,
  type RecepcionTiendaParada,
  type RenglonEnviado,
  type RenglonParada,
} from "./tipos";

export type ResultadoFormulario = "ENTREGADO" | "ENTREGADO_PARCIAL" | "NO_ENTREGADO";

/** Lo cargado en un renglón de un parcial. */
export interface LineaFormulario {
  cantidad: string;
  motivo: MotivoDiferencia | "";
}

export interface EntradaFormulario {
  resultado: ResultadoFormulario;
  renglones: RenglonParada[];
  /** Por `detalleId`; un renglón sin carga cuenta como entregado completo. */
  lineas: Record<number, LineaFormulario>;
  motivoNoEntrega: MotivoNoEntrega | "";
  detalle: string;
  condicionPago: CondicionPago;
  cobrar: boolean;
  efectivo: string;
  transferencia: string;
  cheque: string;
}

/** Lo escrito en cada medio del cobro. */
export type MediosEscritos = Pick<EntradaFormulario, "efectivo" | "transferencia" | "cheque">;

export type EntregaArmada =
  | {
      ok: true;
      resultado: ResultadoFormulario;
      renglones?: RenglonEnviado[];
      motivoNoEntrega?: MotivoNoEntrega;
      detalle?: string;
      cobro?: CobroEnviado;
    }
  | { ok: false; error: string };

/** La línea de un renglón (con la cantidad facturada si nadie la tocó). */
export function lineaDe(r: RenglonParada, lineas: Record<number, LineaFormulario>): LineaFormulario {
  return lineas[r.detalleId] ?? { cantidad: String(r.cantidadFacturada), motivo: "" };
}

/**
 * Las líneas del formulario con lo que contó la tienda (SPEC-PROV-009, D22): en cada renglón donde
 * recibió menos de lo facturado, esa cantidad como entregada y su motivo. El proveedor puede
 * cambiarlas. Lo que la tienda contó de más (no debería pasar) o igual no se precarga.
 */
export function lineasPrecargadas(
  renglones: RenglonParada[],
  recepcion: RecepcionTiendaParada | null | undefined,
): Record<number, LineaFormulario> {
  const lineas: Record<number, LineaFormulario> = {};
  for (const r of renglones) {
    const contado = recibidoPorLaTienda(recepcion, r.detalleId);
    if (!contado || milesimas(contado.cantidadRecibida) >= milesimas(r.cantidadFacturada)) continue;
    lineas[r.detalleId] = { cantidad: String(contado.cantidadRecibida), motivo: contado.motivo ?? "" };
  }
  return lineas;
}

/** Cantidad entregada de un renglón; `null` si lo escrito no es un número. */
export function cantidadEntregadaDe(r: RenglonParada, lineas: Record<number, LineaFormulario>): number | null {
  return aNumero(lineaDe(r, lineas).cantidad);
}

/** Los medios cargados (los que tienen monto); un error si algo no es un número válido. */
function mediosDelCobro({ efectivo, transferencia, cheque }: MediosEscritos): { formas: FormaPagoEnviada[] } | { error: string } {
  const formas: FormaPagoEnviada[] = [];
  for (const [tipoPago, texto, nombre] of [
    [TIPO_PAGO_EFECTIVO, efectivo, "efectivo"],
    [TIPO_PAGO_TRANSFERENCIA, transferencia, "transferencia"],
    [TIPO_PAGO_CHEQUE, cheque, "cheque"],
  ] as const) {
    if (texto.trim() === "") continue;
    const monto = aNumero(texto);
    if (monto === null || monto < 0) return { error: `El monto en ${nombre} no es un número válido` };
    if (aCentavos(monto) > 0) formas.push({ tipoPago, monto: aCentavos(monto) / 100 });
  }
  return { formas };
}

/** Monto total cobrado según lo escrito (0 si no es válido); para el aviso de cobro mayor. */
export function totalCobrado(medios: MediosEscritos): number {
  const m = mediosDelCobro(medios);
  return "formas" in m ? m.formas.reduce((s, f) => s + aCentavos(f.monto), 0) / 100 : 0;
}

/** El cobro que se manda, o qué falta corregir. */
export function armarCobro(
  escritos: MediosEscritos,
): { ok: true; cobro: CobroEnviado } | { ok: false; error: string } {
  const medios = mediosDelCobro(escritos);
  if ("error" in medios) return { ok: false, error: medios.error };
  if (medios.formas.length === 0) return { ok: false, error: "Cargá cuánto se cobró" };
  return {
    ok: true,
    cobro: {
      monto: medios.formas.reduce((s, f) => s + aCentavos(f.monto), 0) / 100,
      formasPago: medios.formas,
    },
  };
}

export function armarEntrega(e: EntradaFormulario): EntregaArmada {
  if (e.resultado === "NO_ENTREGADO") {
    if (!e.motivoNoEntrega) return { ok: false, error: "Indicá por qué no se entregó" };
    return {
      ok: true,
      resultado: "NO_ENTREGADO",
      motivoNoEntrega: e.motivoNoEntrega,
      ...(e.detalle.trim() ? { detalle: e.detalle.trim() } : {}),
    };
  }

  let renglones: RenglonEnviado[] | undefined;
  if (e.resultado === "ENTREGADO_PARCIAL") {
    renglones = [];
    let hayDiferencia = false;
    for (const r of e.renglones) {
      const cantidad = cantidadEntregadaDe(r, e.lineas);
      if (cantidad === null || cantidad < 0) {
        return { ok: false, error: `La cantidad entregada de "${r.descripcion}" no es válida` };
      }
      if (milesimas(cantidad) > milesimas(r.cantidadFacturada)) {
        return { ok: false, error: `De "${r.descripcion}" no se puede entregar más de lo facturado` };
      }
      const diferencia = milesimas(cantidad) < milesimas(r.cantidadFacturada);
      if (!diferencia) continue;
      hayDiferencia = true;
      const motivo = lineaDe(r, e.lineas).motivo;
      if (!motivo) return { ok: false, error: `Falta el motivo de la diferencia de "${r.descripcion}"` };
      renglones.push({ detalleId: r.detalleId, cantidadEntregada: milesimas(cantidad) / 1000, motivo });
    }
    if (!hayDiferencia) {
      return { ok: false, error: "Un entregado parcial necesita al menos un renglón con diferencia: marcalo como entregado" };
    }
  }

  let cobro: CobroEnviado | undefined;
  if (e.cobrar && e.condicionPago !== "ANTICIPADO") {
    const medios = mediosDelCobro(e);
    if ("error" in medios) return { ok: false, error: medios.error };
    if (medios.formas.length === 0) return { ok: false, error: "Cargá cuánto se cobró, o marcá \"No cobrado\"" };
    cobro = {
      monto: medios.formas.reduce((s, f) => s + aCentavos(f.monto), 0) / 100,
      formasPago: medios.formas,
    };
  }

  return {
    ok: true,
    resultado: e.resultado,
    ...(renglones ? { renglones } : {}),
    ...(e.detalle.trim() ? { detalle: e.detalle.trim() } : {}),
    ...(cobro ? { cobro } : {}),
  };
}
