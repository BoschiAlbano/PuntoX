/**
 * Genera el PDF A4 de la hoja de carga (SPEC-PROV-008, T10, PD11) a partir de los datos que arma
 * `datosHojaDeCarga`. El ticket de 80 mm no es un PDF: es HTML de impresión (`htmlTicketHoja.ts`).
 */
import { createElement, type ReactElement } from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import type { DatosHojaDeCarga } from "../hoja";
import { HojaCargaA4 } from "./HojaCargaA4";

export async function generarPdfHoja(datos: DatosHojaDeCarga): Promise<Buffer> {
  const documento = createElement(HojaCargaA4, { datos }) as unknown as ReactElement<DocumentProps>;
  return renderToBuffer(documento);
}
