/**
 * Hoja de carga en ticket de 80 mm (SPEC-PROV-008, T10, D4 y PD11).
 *
 * Como el ticket de comprobantes (`TicketImpresion`), es una página HTML pensada para imprimir:
 * `@page` de 80 mm con alto libre (un PDF no sabe de antemano cuánto mide la tira) y el diálogo de
 * impresión se abre solo al cargar. Texto corrido, sin tablas: primero lo que hay que cargar y
 * después cada parada con su cobro y una línea para anotar el resultado.
 * Todo texto que viene de la base se escapa: nombres y notas los escriben los usuarios.
 */
import type { DatosHojaDeCarga } from "../hoja";
import {
  cantidadAr,
  fechaCorta,
  rubroYUbicacion,
  textoCobro,
  textoComprobante,
  textoCondicionPago,
} from "./textos";

/** Escapa el texto para ponerlo dentro del HTML. */
export function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** "Etiqueta: valor" como línea; vacío si no hay valor. */
function dato(etiqueta: string, valor: string | null | undefined): string {
  return valor ? `<p><b>${escaparHtml(etiqueta)}:</b> ${escaparHtml(valor)}</p>` : "";
}

const ESTILOS = `
  @page { size: 80mm auto; margin: 3mm; }
  * { box-sizing: border-box; }
  body { width: 74mm; margin: 0 auto; font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #000; }
  h1 { font-size: 15px; text-align: center; margin: 0 0 2px; }
  h2 { font-size: 12px; margin: 6px 0 3px; text-transform: uppercase; }
  p { margin: 0 0 2px; word-wrap: break-word; }
  .centro { text-align: center; }
  .sep { border-top: 1px dashed #000; margin: 6px 0; }
  .articulo { margin-bottom: 4px; }
  .cobro { font-size: 13px; font-weight: bold; margin: 2px 0; }
  .resultado { display: flex; align-items: flex-end; margin-top: 5px; }
  .resultado span { flex: 1; border-bottom: 1px solid #000; height: 14px; margin-left: 4px; }
  .parada { break-inside: avoid; }
`;

/** La hoja de carga como HTML de ticket de 80 mm, lista para imprimir. */
export function htmlTicketHoja(datos: DatosHojaDeCarga): string {
  const { carga, totalPorArticulo, paradas } = datos;
  const fecha = fechaCorta(carga.fecha);

  const cabecera = [
    `<h1>Hoja de carga N.º ${carga.numero}</h1>`,
    fecha ? `<p class="centro">${escaparHtml(fecha)}</p>` : "",
    dato("Depósito", carga.deposito.nombre),
    dato("Zona", carga.zona?.nombre),
    dato("Vehículo", carga.vehiculo),
    dato("Chofer", carga.chofer),
    dato("Observaciones", carga.observaciones),
  ].join("");

  const paraCargar =
    totalPorArticulo.length === 0
      ? "<p>No hay artículos facturados.</p>"
      : totalPorArticulo
          .map((a) => {
            const lugar = rubroYUbicacion(a);
            return (
              `<div class="articulo"><p><b>${escaparHtml(`${cantidadAr(a.cantidad)} ${a.unidad}`)}</b>` +
              ` ${escaparHtml(a.descripcion)}</p>` +
              `<p>${escaparHtml(`Cód. ${a.codigo}${lugar ? ` · ${lugar}` : ""}`)}</p></div>`
            );
          })
          .join("");

  const listaParadas =
    paradas.length === 0
      ? "<p>La carga no tiene paradas.</p>"
      : paradas
          .map((p) => {
            const lugar = [p.direccion, p.localidad].filter(Boolean).join(", ");
            return (
              `<div class="parada"><p><b>${escaparHtml(`${p.orden}. ${p.cliente.nombre}`)}</b></p>` +
              dato("Dirección", lugar) +
              dato("Teléfono", p.telefono) +
              dato("Pedido", `N.º ${p.pedido.numero}`) +
              dato("Comprobante", textoComprobante(p)) +
              dato("Bultos", cantidadAr(p.bultos)) +
              dato("Pago", textoCondicionPago(p.condicionPago)) +
              dato("Notas", p.notas) +
              `<p class="cobro">${escaparHtml(textoCobro(p))}</p>` +
              `<div class="resultado"><b>Resultado:</b><span></span></div>` +
              `<div class="sep"></div></div>`
            );
          })
          .join("");

  return (
    `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">` +
    `<title>${escaparHtml(`Hoja de carga N.º ${carga.numero}`)}</title>` +
    `<style>${ESTILOS}</style></head><body>` +
    cabecera +
    `<div class="sep"></div><h2>Para cargar</h2>${paraCargar}` +
    `<div class="sep"></div><h2>Paradas</h2>${listaParadas}` +
    `<script>window.addEventListener("load", function () { window.print(); });</script>` +
    `</body></html>`
  );
}
