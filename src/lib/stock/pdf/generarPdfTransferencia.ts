/** Genera el PDF A4 de la hoja de transferencia (SPEC-STOCK-001, D12). */
import { createElement, type ReactElement } from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import type { DetalleTransferencia } from "@/lib/stock/transferenciasConsultas";
import { HojaTransferenciaA4 } from "./HojaTransferenciaA4";

export async function generarPdfTransferencia(datos: DetalleTransferencia): Promise<Buffer> {
  return renderToBuffer(createElement(HojaTransferenciaA4, { datos }) as unknown as ReactElement<DocumentProps>);
}
