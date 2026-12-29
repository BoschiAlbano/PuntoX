/** Textos de las visitas, para el teléfono y la oficina (SPEC-CALLE-002 D2, D5). */
import type { EstadoEnRuta } from "@/lib/calle/ruta";
import type { RegistrarVisitaInput } from "@/lib/validations/calle.schema";

export const TEXTO_ESTADO: Record<EstadoEnRuta, string> = {
  POR_VISITAR: "Por visitar",
  CON_PEDIDO: "Con pedido",
  SIN_PEDIDO: "Sin pedido",
  CERRADO: "Cerrado",
  NO_ATENDIO: "No atendió",
};

export const TEXTO_MOTIVO: Record<NonNullable<RegistrarVisitaInput["motivo"]>, string> = {
  TIENE_STOCK: "Tiene stock",
  SIN_DINERO: "Sin dinero",
  COMPRA_A_OTRO: "Compra a otro",
  PRECIO: "Por el precio",
  OTRO: "Otro motivo",
};
