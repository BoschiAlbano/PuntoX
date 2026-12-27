/** Qué se puede hacer con una promoción según su estado, y cómo se explica (SPEC-PROV-013, D10 y D11). */
import type { Promocion } from "./tipos";

export type Accion = "PAUSAR" | "REANUDAR" | "TERMINAR" | "BORRAR";

export const TEXTOS_ACCION: Record<Accion, { fila: string; titulo: string; boton: string; listo: string }> = {
  PAUSAR: { fila: "Pausar", titulo: "¿Pausar la promoción?", boton: "Pausar", listo: "Promoción pausada" },
  REANUDAR: { fila: "Reanudar", titulo: "¿Reanudar la promoción?", boton: "Reanudar", listo: "Promoción reanudada" },
  TERMINAR: {
    fila: "Terminar hoy",
    titulo: "¿Terminar la promoción hoy?",
    boton: "Terminar hoy",
    listo: "La promoción termina hoy",
  },
  BORRAR: { fila: "Borrar", titulo: "¿Borrar la promoción?", boton: "Borrar", listo: "Promoción borrada" },
};

/** Ya terminada no se modifica: a lo sumo se borra. */
export const sePuedeEditar = (p: Promocion) => p.estado !== "TERMINADA";

/**
 * Las acciones que corresponden, además de editar. Se ofrece borrar si no se ven ventas ni unidades
 * usadas; si igual tiene pedidos, el servidor lo rechaza y ofrece pausarla o terminarla.
 */
export function accionesDe(p: Promocion, hoy: string): Accion[] {
  const acciones: Accion[] = [];
  if (p.estado !== "TERMINADA") {
    acciones.push(p.estado === "PAUSADA" ? "REANUDAR" : "PAUSAR");
    // Si hoy ya es el último día no hay nada que adelantar
    if (p.empezada && p.fechaHasta > hoy) acciones.push("TERMINAR");
  }
  if (p.resultados.pedidos === 0 && p.resultados.unidadesUsadas === 0) acciones.push("BORRAR");
  return acciones;
}

export function descripcionAccion(accion: Accion, p: Promocion): string {
  const vuelveABorrador =
    p.aviso?.estado === "PROGRAMADO" ? " El aviso programado no sale: queda como borrador en Comunicados." : "";
  switch (accion) {
    case "PAUSAR":
      return (
        `"${p.nombre}" deja de aplicarse en el momento. Los pedidos ya enviados conservan su precio.` + vuelveABorrador
      );
    case "REANUDAR":
      return (
        `"${p.nombre}" vuelve a aplicarse en sus fechas.` +
        (p.aviso?.estado === "BORRADOR"
          ? " El aviso a tus seguidores no se vuelve a programar: si querés mandarlo, editá la promoción y elegí el día."
          : "")
      );
    case "TERMINAR":
      return (
        (p.estado === "PAUSADA"
          ? `Hoy pasa a ser el último día de "${p.nombre}". Sigue pausada, así que no se aplica, y desde mañana no se puede reanudar.`
          : `"${p.nombre}" vale hasta hoy a las 23:59. Para cortarla ya, usá Pausar.`) + vuelveABorrador
      );
    case "BORRAR":
      return `"${p.nombre}" se borra y no se puede recuperar.` + vuelveABorrador;
  }
}
