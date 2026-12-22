/**
 * Tipos de la pantalla de recepción de la tienda (SPEC-PROV-009, D2). Son los de
 * `armarPantallaRecepcion()` tal como llegan por JSON: las fechas viajan como texto.
 * Solo se importan tipos del servidor (se borran al compilar), nunca código.
 */
import type {
  ArticuloTiendaPantalla,
  PantallaRecepcion,
  RenglonPantalla,
} from "@/lib/marketplace/recepcion/pantalla";
import type { MotivoRecepcion } from "@/lib/marketplace/recepcion/calculos";

/** Lo mismo que `T` pero con las fechas como texto (así llega el JSON). */
export type Serializado<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Serializado<U>[]
    : T extends object
      ? { [K in keyof T]: Serializado<T[K]> }
      : T;

export type PantallaRecepcionDto = Serializado<PantallaRecepcion>;

export type RenglonRecepcionDto = Serializado<RenglonPantalla>;

export type ArticuloTiendaDto = Serializado<ArticuloTiendaPantalla>;

/** `GET /api/marketplace/pedidos/[id]/recepcion`. `pendientes` lo muestra la T12 (detalle). */
export interface RespuestaRecepcionDto {
  pantalla: PantallaRecepcionDto;
  pendientes: unknown;
}

export type AccionRecepcion = "CONTAR" | "CONFIRMAR" | "MARCAR_RECIBIDO";

export type { MotivoRecepcion };

/** Un artículo de la tienda elegido (o creado) para un renglón, con lo que hace falta para recalcular. */
export interface ArticuloElegido {
  id: number;
  codigo: number;
  descripcion: string;
  codigoBarra: string;
  /** `PrecioCosto` actual. */
  precioCosto: number;
  precios: { listaPrecioId: number; lista: string; porcentajeGanancia: number; precioActual: number }[];
}

/** Lo que la tienda va cargando en un renglón. Los números son texto para poder escribirlos de a poco. */
export interface BorradorRenglon {
  articulo: ArticuloElegido | null;
  /** `ASOCIACION`, `CODIGO_BARRAS` (sugerida) o `SIN_ASOCIAR`; pasa a `ELEGIDO` cuando la tienda elige. */
  origen: "ASOCIACION" | "CODIGO_BARRAS" | "SIN_ASOCIAR" | "ELEGIDO";
  factor: string;
  recibido: string;
  motivo: MotivoRecepcion | "";
  comentario: string;
  /** Porcentaje de ganancia que la tienda cambió, por lista (D6). */
  porcentajes: Record<number, string>;
}

/** Una forma de pago de la compra, editable (D8). */
export interface FormaPagoEditable {
  tipoPago: number;
  monto: string;
}

/** Lo que se manda a `POST …/recepcion` por cada renglón. */
export interface RenglonParaEnviar {
  detalleId: number;
  articuloId: number | null;
  factor: number | null;
  cantidadRecibida: number;
  motivo: MotivoRecepcion | null;
  comentario: string | null;
  preciosLista?: { listaPrecioId: number; porcentajeGanancia: number }[];
}
