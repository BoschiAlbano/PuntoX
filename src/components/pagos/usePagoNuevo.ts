import { useState } from "react";
import { useMediosPago } from "@/hooks/useMediosPago";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import {
  mediosElegibles,
  medioInicial,
  textoLineaPago,
  textoMedio,
  type LineaPago,
  type OperacionPago,
} from "@/lib/pagos/medios";
import { lineaPagoSchema } from "@/lib/validations/lineaPago.schema";

export type DetalleLinea = Pick<
  LineaPago,
  "tipoTarjeta" | "tarjetaId" | "cuponPago" | "cantidadCuotas" | "plataformaPagoId"
>;

export const SIN_MEDIOS =
  "Ningún medio de pago habilitado sirve para esta operación. Se cambian en Configuración › Ventas.";

/** Deja solo lo que corresponde al medio y tiene valor. */
export function detalleUtil(tipoPago: number, d: DetalleLinea): DetalleLinea {
  const esTarjeta = tipoPago === TIPO_PAGO.TARJETA;
  const conPlataforma = esTarjeta || tipoPago === TIPO_PAGO.TRANSFERENCIA;
  const cupon = d.cuponPago?.trim();
  return {
    ...(esTarjeta && d.tipoTarjeta ? { tipoTarjeta: d.tipoTarjeta } : {}),
    ...(esTarjeta && d.tarjetaId ? { tarjetaId: d.tarjetaId } : {}),
    ...(esTarjeta && cupon ? { cuponPago: cupon } : {}),
    ...(esTarjeta && d.tipoTarjeta === "CREDITO" && d.cantidadCuotas != null
      ? { cantidadCuotas: d.cantidadCuotas }
      : {}),
    ...(conPlataforma && d.plataformaPagoId ? { plataformaPagoId: d.plataformaPagoId } : {}),
  };
}

/** Una línea guardada (por ejemplo, en el carrito) lista para mandar a la API. */
export const lineaParaEnviar = (p: LineaPago): LineaPago => ({
  tipoPago: p.tipoPago,
  monto: p.monto,
  ...detalleUtil(p.tipoPago, p),
});

/** Verdadero en los pagos con tarjeta de un carrito anterior, sin crédito o débito. */
export const faltaSubtipo = (p: Pick<LineaPago, "tipoPago" | "tipoTarjeta">): boolean =>
  p.tipoPago === TIPO_PAGO.TARJETA && !p.tipoTarjeta;

/**
 * El pago que se está por agregar: qué medios se ofrecen, cuál está elegido y su
 * detalle (SPEC-PAGO-001). Mientras nadie elige, propone el medio por defecto y,
 * después del primer pago, el primero sin usar (PD12). Los usados se pueden repetir.
 */
export function usePagoNuevo({
  operacion,
  uso,
  pagos = [],
  excluir = [],
}: {
  operacion: OperacionPago;
  /** De qué preferencia sale el medio por defecto; sin ella, Efectivo. */
  uso?: "venta" | "compra";
  pagos?: readonly Pick<LineaPago, "tipoPago">[];
  /** Medios que no corresponden en este caso (cuenta corriente sin activar). */
  excluir?: readonly number[];
}) {
  const medios = useMediosPago();
  const [elegido, setElegido] = useState<number | null>(null);
  const [detalle, setDetalle] = useState<DetalleLinea>({});

  const elegibles = mediosElegibles(operacion, medios.habilitados).filter((m) => !excluir.includes(m));
  const propuesto =
    pagos.length === 0
      ? medioInicial(uso ? medios.porDefecto[uso] : TIPO_PAGO.EFECTIVO, elegibles)
      : (elegibles.find((m) => !pagos.some((p) => p.tipoPago === m)) ?? null);
  const tipo = elegido !== null && elegibles.includes(elegido) ? elegido : propuesto;

  /** La línea con los nombres de su tarjeta y su plataforma, para mostrarla o imprimirla. */
  const conNombres = (p: LineaPago) => ({
    ...p,
    tarjeta: medios.tarjetas.find((t) => t.id === p.tarjetaId)?.nombre,
    plataforma: medios.plataformas.find((x) => x.id === p.plataformaPagoId)?.nombre,
  });

  return {
    /** `null`: hay que elegir uno. */
    tipo,
    opciones: elegibles.map((key) => ({
      key,
      label: key === TIPO_PAGO.CUENTA_CORRIENTE ? "Cta. Corriente" : textoMedio(key),
    })),
    detalle,
    setDetalle,
    tarjetas: medios.tarjetas,
    plataformas: medios.plataformas,
    /** Con `null` vuelve a proponer. */
    elegir: (medio: number | null) => {
      setElegido(medio);
      setDetalle({});
    },
    /** Arma la línea, o dice qué falta con el mismo texto que usaría el servidor. */
    armar: (monto: number): { linea: LineaPago; error?: undefined } | { linea?: undefined; error: string } => {
      if (elegibles.length === 0) return { error: SIN_MEDIOS };
      if (tipo === null) return { error: "Elegí el medio de pago" };
      const linea = { tipoPago: tipo, monto, ...detalleUtil(tipo, detalle) };
      const r = lineaPagoSchema(operacion).safeParse(linea);
      return r.success ? { linea } : { error: r.error.issues[0].message };
    },
    /** "Tarjeta de crédito · Visa · 3 cuotas · Payway". */
    texto: (p: LineaPago): string =>
      p.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE ? "Cta. Cte." : textoLineaPago(conNombres(p)),
    conNombres,
    refrescar: medios.refrescar,
  };
}
