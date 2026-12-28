/** Cómo se cuenta un cambio de precios en pantalla (SPEC-PREC-001, D7 y D9). Funciones puras. */
import { plural } from "@/components/portal-proveedor/comunicados/tipos";
import { formatearDia } from "@/components/portal-proveedor/entregas/tipos";
import { formatearPesos } from "@/lib/pedidos/numero";
import type { CambioDelHistorial, RenglonDelHistorial } from "@/lib/precios/cambios";
import type { TipoRedondeo } from "@/lib/validations/actualizar-precios.schema";

export type EstadoCambio = CambioDelHistorial["estado"];
export type AccionCambio = "CANCELAR" | "APLICAR_AHORA";

export const TEXTO_ESTADO: Record<EstadoCambio, string> = {
  PROGRAMADO: "Programado",
  APLICADO: "Aplicado",
  CANCELADO: "Cancelado",
};

export const TEXTO_INCOMPLETO =
  "Se aplicó una parte. El resto se completa solo a la madrugada, o podés terminarlo ahora.";

const TEXTO_REDONDEO: Record<TipoRedondeo, string> = {
  none: "",
  ceil: ", redondeo al peso de arriba",
  ceil_99: ", redondeo a $99",
  floor: ", redondeo al peso de abajo",
};

export const estadoVisible = (c: CambioDelHistorial) =>
  c.enCurso ? "Aplicándose" : TEXTO_ESTADO[c.estado];

/**
 * "+8 % al costo, redondeo a $99". Sobre las listas el ajuste mueve la ganancia, no el precio (Q7):
 * el porcentaje es "sobre la ganancia" y el monto fijo son puntos.
 */
export function textoRegla(regla: CambioDelHistorial["regla"]): string {
  const signo = regla.tipo.startsWith("incremento") ? "+" : "-";
  const esPorcentaje = regla.tipo.endsWith("porcentaje");
  const numero = regla.valor.toLocaleString("es-AR", { maximumFractionDigits: 2 });
  const redondeo = regla.redondear ? TEXTO_REDONDEO[regla.redondeoTipo] : "";

  if (regla.objetivo === "costo") {
    const ajuste = esPorcentaje ? `${numero} %` : formatearPesos(regla.valor);
    return `${signo}${ajuste} al costo${redondeo}`;
  }
  const listas =
    regla.objetivo === "todas_las_listas"
      ? "todas las listas"
      : (regla.listaNombre ?? "una lista que ya no existe");
  return esPorcentaje
    ? `${signo}${numero} % sobre la ganancia de ${listas}${redondeo}`
    : `${signo}${numero} ${regla.valor === 1 ? "punto" : "puntos"} de ganancia en ${listas}${redondeo}`;
}

/** "3 habían cambiado · 1 omitido"; vacío si no hubo ninguno. */
export function textoDiferencias(r: { habiaCambiado: number; omitidos: number }): string {
  return [
    r.habiaCambiado > 0 && plural(r.habiaCambiado, "había cambiado", "habían cambiado"),
    r.omitidos > 0 && plural(r.omitidos, "omitido", "omitidos"),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Los totales se cuentan recién cuando termina de aplicarse: antes, `null`. */
export const textoResultados = (c: CambioDelHistorial): string | null =>
  c.estado === "APLICADO" ? textoDiferencias(c) || "Todos aplicados" : null;

export function textoResultadoRenglon(
  resultado: RenglonDelHistorial["resultado"],
  estado: EstadoCambio,
): string {
  switch (resultado) {
    case "APLICADO":
      return "Aplicado";
    case "HABIA_CAMBIADO":
      return "Había cambiado";
    case "OMITIDO":
      return "Omitido";
    default:
      return estado === "CANCELADO" ? "No se aplicó" : "Pendiente";
  }
}

/** Con una parte aplicada ya no se cancela (C7). */
export function accionesDe(c: CambioDelHistorial): AccionCambio[] {
  if (c.estado !== "PROGRAMADO") return [];
  return c.enCurso ? ["APLICAR_AHORA"] : ["APLICAR_AHORA", "CANCELAR"];
}

export function textoBoton(accion: AccionCambio, c: CambioDelHistorial): string {
  if (accion === "CANCELAR") return "Cancelar";
  return c.enCurso ? "Terminar de aplicar" : "Aplicar ahora";
}

export interface TextosConfirmacion {
  titulo: string;
  descripcion: string;
  /** Lo que ya se les dijo a los clientes. */
  aviso: string | null;
  boton: string;
}

/** `hoy`: "AAAA-MM-DD" en hora Argentina. */
export function textosConfirmacion(
  accion: AccionCambio,
  c: CambioDelHistorial,
  hoy: string,
): TextosConfirmacion {
  if (accion === "CANCELAR") {
    return {
      titulo: `¿Cancelar el cambio N.º ${c.numero}?`,
      descripcion: "No se aplica y los precios quedan como están. Si lo querés más adelante, hay que programarlo de nuevo.",
      aviso: c.avisado ? "Ya avisaste a tus clientes. Van a ver que este cambio se canceló." : null,
      boton: "Cancelar el cambio",
    };
  }
  if (c.enCurso) {
    return {
      titulo: `¿Terminar de aplicar el cambio N.º ${c.numero}?`,
      descripcion: TEXTO_INCOMPLETO,
      aviso: null,
      boton: "Terminar de aplicar",
    };
  }
  return {
    titulo: `¿Aplicar ahora el cambio N.º ${c.numero}?`,
    descripcion: `Se actualizan en el momento los precios de ${plural(c.articulos, "artículo", "artículos")}. No se puede deshacer.`,
    aviso:
      c.avisado && c.fecha > hoy
        ? `Avisaste que regía desde el ${formatearDia(c.fecha).slice(0, 5)} y se va a aplicar hoy.`
        : null,
    boton: "Aplicar ahora",
  };
}
