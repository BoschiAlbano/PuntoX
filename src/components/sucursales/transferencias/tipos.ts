/** Tipos y textos de las pantallas de transferencias de stock (SPEC-STOCK-001, §5.4). */
import { milesimas, redondearCantidad, textoCantidad } from "@/lib/stock/cantidad";

export type EstadoTransferencia = "BORRADOR" | "ENVIADA" | "RECIBIDA" | "ANULADA";

export interface SucursalRef {
  id: number;
  nombre: string;
}

export interface FilaTransferencia {
  id: number;
  numero: number;
  estado: EstadoTransferencia;
  conDiferencias: boolean;
  diasPendiente: number | null;
  fechaCreacion: string;
  fechaEnvio: string | null;
  fechaRecepcion: string | null;
  origen: SucursalRef;
  destino: SucursalRef;
  articulos: number;
}
export type FilaTransferenciaRow = FilaTransferencia & { Id: number };

export interface ArticuloTransferible {
  articuloId: number;
  codigo: number;
  codigoBarra: string;
  descripcion: string;
  tipoVenta: "UNIDAD" | "PESO";
  disponibleOrigen: number;
  stockDestino: number;
}

export interface Sugerencia {
  articulos: (ArticuloTransferible & { cantidad: number })[];
  sinStock: { articuloId: number; descripcion: string }[];
}

export interface RenglonDetalle extends ArticuloTransferible {
  enviada: number;
  recibida: number | null;
  diferencia: number | null;
}

interface Paso {
  usuario: string | null;
  fecha: string;
}

export interface Transferencia {
  id: number;
  numero: number;
  estado: EstadoTransferencia;
  conDiferencias: boolean;
  diasPendiente: number | null;
  observacion: string | null;
  observacionRecepcion: string | null;
  origen: SucursalRef;
  destino: SucursalRef;
  creacion: Paso;
  envio: Paso | null;
  recepcion: Paso | null;
  anulacion: Paso | null;
  renglones: RenglonDetalle[];
}

export interface CuerpoBorrador {
  sucursalDestinoId: number;
  observacion: string | null;
  renglones: { articuloId: number; cantidad: number }[];
}

export interface CuerpoRecepcion {
  observacion: string | null;
  renglones: { articuloId: number; cantidadRecibida: number }[];
}

export type AccionTransferencia =
  | ({ accion: "EDITAR" } & CuerpoBorrador)
  | { accion: "ENVIAR" }
  | ({ accion: "RECIBIR" } & CuerpoRecepcion)
  | { accion: "ANULAR" };

export const TEXTO_ESTADO: Record<EstadoTransferencia, string> = {
  BORRADOR: "Borrador",
  ENVIADA: "En camino",
  RECIBIDA: "Recibida",
  ANULADA: "Anulada",
};

export const COLOR_ESTADO: Record<EstadoTransferencia, "default" | "primary" | "success" | "danger"> = {
  BORRADOR: "default",
  ENVIADA: "primary",
  RECIBIDA: "success",
  ANULADA: "danger",
};

/** D15: el mismo texto en el listado y en el armado. */
export const AVISO_UNA_SUCURSAL = "Necesitás al menos dos sucursales para transferir stock";

export const textoArticulos = (n: number) => `${n} ${n === 1 ? "artículo" : "artículos"}`;

/** Cantidad con "kg" si el artículo se vende por peso. */
export const conUnidad = (n: number, tipoVenta: ArticuloTransferible["tipoVenta"]) =>
  `${textoCantidad(n)}${tipoVenta === "PESO" ? " kg" : ""}`;

/** Lee un campo escrito con coma o punto, a 3 decimales. `null` si está vacío o no es un número. */
export function leerCantidad(texto: string): number | null {
  const limpio = texto.trim().replace(",", ".");
  if (!/^\d*\.?\d*$/.test(limpio) || !/\d/.test(limpio)) return null;
  return redondearCantidad(Number(limpio));
}

/** Qué está mal en la cantidad recibida (R6), o `null`. */
export function errorRecibida(texto: string, enviada: number): string | null {
  const n = leerCantidad(texto);
  if (n === null) return "Poné cuánto llegó (0 si no llegó)";
  if (milesimas(n) > milesimas(enviada)) return "No podés recibir más de lo enviado";
  return null;
}
