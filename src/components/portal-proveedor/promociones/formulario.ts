/**
 * Reglas del formulario de promociones, sin interfaz (SPEC-PROV-013, D1, D4, D10 y D11). El servidor
 * vuelve a controlar todo: acá se marca el campo antes de mandar.
 */
import { DIAS_MAX_PROGRAMAR } from "@/components/portal-proveedor/comunicados/tipos";
import { sumarDias } from "@/lib/utils/rangoFechas";
import { promocionSchema } from "@/lib/validations/promociones.schema";
import { DIAS_MAX_INICIO, formatearNumero, type AudienciaPromocion, type Promocion, type TipoPromocion } from "./tipos";

/** La promoción completa: `EDITAR` reemplaza todo. */
export interface CuerpoPromocion {
  nombre: string;
  tipo: TipoPromocion;
  porcentaje: number | null;
  articulos: { articuloId: number; precioEspecial: number | null }[];
  fechaDesde: string;
  fechaHasta: string;
  audiencia: AudienciaPromocion;
  audienciaRefIds: number[];
  topePorPedido: number | null;
  topeTotal: number | null;
  /** Omitido = deja el aviso que está. */
  avisarEl?: string | null;
}

const CAMPOS = [
  "nombre",
  "porcentaje",
  "articulos",
  "fechaDesde",
  "fechaHasta",
  "audienciaRefIds",
  "topePorPedido",
  "topeTotal",
  "avisarEl",
] as const;
export type CampoConError = (typeof CAMPOS)[number];

export interface Errores {
  campos: Partial<Record<CampoConError, string>>;
  /** Precio especial con problemas, por id de artículo. */
  precios: Record<number, string>;
}
export const SIN_ERRORES: Errores = { campos: {}, precios: {} };

/** Lo escrito en un campo numérico: vacío es `null`. */
export const numeroONull = (texto: string): number | null => (texto.trim() === "" ? null : Number(texto));

/** Solo se avisa de una promoción activa y con unidades: es lo que acepta el servidor. */
export function puedeAvisar(inicial: Promocion | null, topeTotal: number | null): boolean {
  if (!inicial) return true;
  return inicial.estaActiva && (topeTotal === null || topeTotal > inicial.resultados.unidadesUsadas);
}

export function validarPromocion(
  cuerpo: CuerpoPromocion,
  p: { inicial: Promocion | null; hoy: string; diaAviso: string | null },
): Errores & { valido: boolean } {
  const campos: Errores["campos"] = {};
  const precios: Errores["precios"] = {};
  const { inicial, hoy, diaAviso } = p;
  const r = promocionSchema.safeParse(cuerpo);
  for (const { path, message } of r.success ? [] : r.error.issues) {
    const campo = path[0] as CampoConError;
    if (campo === "articulos" && typeof path[1] === "number") {
      precios[cuerpo.articulos[path[1]].articuloId] ??= message;
    } else if (CAMPOS.includes(campo)) campos[campo] ??= message;
  }

  // El esquema recién mira esto cuando lo demás está bien: acá se marca todo junto
  if (cuerpo.tipo === "PORCENTAJE" && cuerpo.porcentaje === null) campos.porcentaje = "Indicá el porcentaje";
  if (cuerpo.tipo === "PRECIO_ESPECIAL") {
    for (const a of cuerpo.articulos) {
      if (a.precioEspecial === null) precios[a.articuloId] = "Indicá el precio especial";
    }
  }
  if (cuerpo.audiencia !== "CLIENTES" && cuerpo.audienciaRefIds.length === 0) {
    campos.audienciaRefIds = "Elegí al menos una opción";
  }

  const { fechaDesde, fechaHasta, topeTotal } = cuerpo;
  if (!inicial?.empezada && !campos.fechaDesde && (fechaDesde < hoy || fechaDesde > sumarDias(hoy, DIAS_MAX_INICIO))) {
    campos.fechaDesde = `Tiene que empezar entre hoy y ${DIAS_MAX_INICIO} días para adelante`;
  }
  if (!campos.fechaHasta) {
    if (fechaHasta < fechaDesde) campos.fechaHasta = "El último día no puede ser anterior al primero";
    else if (fechaHasta < hoy) campos.fechaHasta = "El último día no puede ser anterior a hoy";
  }
  const usadas = inicial?.resultados.unidadesUsadas ?? 0;
  if (topeTotal !== null && topeTotal < usadas) {
    campos.topeTotal = `No puede ser menor que las ${formatearNumero(usadas)} unidades ya usadas`;
  }

  if (diaAviso !== null) {
    const yaProgramado = inicial?.aviso?.estado === "PROGRAMADO" && inicial.aviso.fecha === diaAviso;
    if (!yaProgramado && (diaAviso < hoy || diaAviso > sumarDias(hoy, DIAS_MAX_PROGRAMAR))) {
      campos.avisarEl = `Elegí un día entre hoy y ${DIAS_MAX_PROGRAMAR} días para adelante`;
    } else if (fechaHasta && diaAviso > fechaHasta) {
      campos.avisarEl = "El aviso no puede salir después del último día de la promoción";
    }
  }
  return { campos, precios, valido: Object.keys(campos).length === 0 && Object.keys(precios).length === 0 };
}
