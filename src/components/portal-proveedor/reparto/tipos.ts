/**
 * Tipos y textos de la pantalla de reparto del proveedor (SPEC-PROV-007, §5.2 y §5.4).
 * Reflejan lo que devuelven las rutas de `/api/portal-proveedor/reparto/*`. Funciones puras,
 * seguras para el navegador.
 */

/** Localidad de una zona. */
export interface LocalidadDeZona {
  id: number;
  nombre: string;
  departamento: string;
  provincia: string;
}

/** Zona de reparto (`GET /api/portal-proveedor/reparto/zonas`). `diasReparto`: 1 = lunes … 7 = domingo. */
export interface Zona {
  id: number;
  nombre: string;
  diasReparto: number[];
  localidades: LocalidadDeZona[];
  cantidadLocalidades: number;
  estaEliminado: boolean;
}

/** Fila para `GenericCrud` (pide `Id` y usa `EstaEliminado` para el borrado definitivo). */
export type ZonaRow = Zona & { Id: number; EstaEliminado: boolean };

/** Una localidad ya usada por otra zona (`?localidades=ocupadas`). */
export interface LocalidadOcupada {
  localidadId: number;
  zonaId: number;
  zonaNombre: string;
}

export interface FechaSinReparto {
  /** "AAAA-MM-DD". */
  fecha: string;
  motivo: string | null;
}

/** Configuración de reparto (`GET`/`PUT .../reparto/configuracion`). */
export interface ConfiguracionReparto {
  /** "HH:mm" o `null` (sin corte). */
  horarioCorte: string | null;
  diasPreparacion: number;
  /** 0 = entrega en el día; 1..60 = plazo; `null` = fuera de zona no se estima. */
  diasEntregaFueraZona: number | null;
  fechasSinReparto: FechaSinReparto[];
  /** Hay al menos una zona activa (D13). */
  hayZonas: boolean;
  tienePerfil: boolean;
}

export type FormaEntregaReparto = "REPARTO" | "RETIRO";

/** Resultado de la vista previa (`GET .../reparto/vista-previa`). */
export interface VistaPreviaReparto {
  fecha: string | null;
  tipo: "ZONA" | "FUERA_DE_ZONA" | "SIN_FECHA" | "SIN_ZONAS" | "RETIRO";
  zona: { id: number; nombre: string } | null;
  corte: string | null;
  diasReparto: number[] | null;
  antesDelCorte: boolean | null;
  /** Lo que ve la tienda en el carrito; `null` si no se muestra nada. */
  texto: string | null;
  /** La frase para el proveedor: "Un pedido de Quilmes que entra hoy a las 19 h llega el martes 15/12". */
  frase: string;
  localidad: { id: number; nombre: string } | null;
  formaEntrega: FormaEntregaReparto;
}

/** Cuerpo de crear o editar una zona. */
export interface CuerpoZona {
  /** Solo al editar. */
  id?: number;
  nombre: string;
  diasReparto: number[];
  localidadIds: number[];
}

/** Respuesta de alternar la baja de una zona. */
export interface ResultadoCambioEstadoZona {
  success: boolean;
  id: number;
  estaEliminado: boolean;
  /** Al desactivar: cuántas localidades quedaron libres. */
  localidadesLiberadas?: number;
  /** Al reactivar: la zona vuelve sin localidades. */
  sinLocalidades?: boolean;
}

/** Lo que el selector de localidades devuelve de cada elegida. */
export interface LocalidadElegida {
  id: number;
  nombre: string;
  /** "Departamento, Provincia". */
  detalle: string;
}

/* ------------------------------ Textos ------------------------------ */

/** Días de la semana de lunes (1) a domingo (7). */
export const DIAS_SEMANA = [
  { valor: 1, corto: "Lun", largo: "Lunes" },
  { valor: 2, corto: "Mar", largo: "Martes" },
  { valor: 3, corto: "Mié", largo: "Miércoles" },
  { valor: 4, corto: "Jue", largo: "Jueves" },
  { valor: 5, corto: "Vie", largo: "Viernes" },
  { valor: 6, corto: "Sáb", largo: "Sábado" },
  { valor: 7, corto: "Dom", largo: "Domingo" },
] as const;

/** Largo máximo del nombre de la zona y del motivo de una fecha (igual que el schema del servidor). */
export const NOMBRE_ZONA_MAX = 100;
export const MOTIVO_FECHA_MAX = 100;

/** "3 localidades", "1 localidad", "Sin localidades". */
export function textoCantidadLocalidades(n: number): string {
  if (n === 0) return "Sin localidades";
  return n === 1 ? "1 localidad" : `${n} localidades`;
}

/** "2026-12-25" → "25/12/2026" (sin pasar por Date: no depende de la zona horaria). */
export function formatearFechaCorta(fecha: string): string {
  const [anio, mes, dia] = fecha.split("-");
  return `${dia}/${mes}/${anio}`;
}

/** "2026-12-15T19:00" (hora Argentina) → ISO con zona ("2026-12-15T19:00:00-03:00"); Argentina no tiene horario de verano. */
export function momentoAIso(valor: string): string {
  return `${valor.length === 16 ? `${valor}:00` : valor}-03:00`;
}
