/**
 * Textos compartidos de la hoja de carga impresa, en A4 y en ticket (SPEC-PROV-008, T10, PD11).
 * Sin React: solo arma los textos que dibujan los dos documentos, para que digan lo mismo.
 */
import type { CondicionPagoPedido } from "../../../../prisma/generated/prisma";
import { formatearPesos } from "@/lib/pedidos/numero";
import { redondearCantidad } from "@/lib/stock/cantidad";
import type { ParadaDeLaHoja } from "../hoja";

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** "2026-12-15" → "martes 15/12" (el día de la semana se saca a mano, sin depender del ICU). */
export function fechaCorta(dia: string | null): string | null {
  if (!dia) return null;
  const [anio, mes, d] = dia.split("-").map(Number);
  if (!anio || !mes || !d) return dia;
  const diaSemana = DIAS[new Date(Date.UTC(anio, mes - 1, d)).getUTCDay()];
  return `${diaSemana} ${String(d).padStart(2, "0")}/${String(mes).padStart(2, "0")}`;
}

/** Cantidad con hasta 3 decimales, coma decimal y separador de miles ("12", "1,5", "1.234,355"). */
export function cantidadAr(valor: number): string {
  const [entero, decimal] = redondearCantidad(valor).toFixed(3).split(".");
  const miles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const recortado = decimal.replace(/0+$/, "");
  return recortado ? `${miles},${recortado}` : miles;
}

/** "Rubro · Ubicación", lo que haya; vacío si no hay ninguno. */
export function rubroYUbicacion(a: { rubro: string | null; ubicacion: string | null }): string {
  return [a.rubro, a.ubicacion].filter(Boolean).join(" · ");
}

const CONDICION_PAGO: Record<CondicionPagoPedido, string> = {
  CTA_CTE: "Cuenta corriente",
  CONTRA_ENTREGA: "Contra entrega",
  ANTICIPADO: "Anticipado",
};

export function textoCondicionPago(condicion: CondicionPagoPedido): string {
  return CONDICION_PAGO[condicion];
}

/**
 * Lo que tiene que hacer el chofer con el cobro: "Cobrar $124.630" si hay saldo; si no,
 * "Anticipado" (ya lo pagó la tienda) o "Pagado" (la factura no tiene saldo).
 */
export function textoCobro(parada: Pick<ParadaDeLaHoja, "montoACobrar" | "condicionPago">): string {
  if (parada.montoACobrar > 0) return `Cobrar ${formatearPesos(parada.montoACobrar)}`;
  return parada.condicionPago === "ANTICIPADO" ? "Anticipado" : "Pagado";
}

/** "Comprobante: Factura B 0001-00000123" o null si el pedido todavía no tiene factura. */
export function textoComprobante(parada: Pick<ParadaDeLaHoja, "comprobante">): string | null {
  const c = parada.comprobante;
  return c ? `${c.tipo} ${c.numero}` : null;
}

/** Nombre del archivo del PDF: "hoja-de-carga-15.pdf" (el número es un entero, sin caracteres raros). */
export function nombreArchivoHoja(numero: number): string {
  return `hoja-de-carga-${numero}.pdf`;
}
