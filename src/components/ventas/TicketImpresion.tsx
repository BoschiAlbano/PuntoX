"use client";
import { useConfiguracion } from "@/hooks/useConfiguracion";
import { textoMedio, textoMedioDeLinea } from "@/lib/pagos/medios";
import React, { forwardRef, useMemo } from "react";
import { QRCodeSVG } from "qrcode.react";
// Solo el tipo: el módulo usa Prisma y no puede entrar en el bundle del cliente
import type { DatosImpresionRespuesta } from "@/lib/comprobantes/datosImpresion";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import { armarUrlQrArca } from "@/lib/comprobantes/qrArca";
import { discriminarIvaFacturaA } from "@/lib/comprobantes/discriminacionIva";

interface TicketProps {
  datosVenta: {
    items: any[];
    cliente: any;
    subtotal: number;
    descuento: number;
    total: number;
    fecha: string;
    numeroComprobante: string;
    tipoComprobante: string;
    formasPago: any[];
    pie: string;
    arcaStatus?: string;
    /** Estado fiscal visible; decide si se avisa que falta la autorización de ARCA. */
    estadoFiscal?: EstadoVisibleFiscal | null;
    cae?: string;
    caeFchVto?: string;
    // Datos para QR AFIP
    cuitEmisor?: string;
    puntoVentaNum?: number;
    cbteNro?: number;
    /**
     * Datos de impresión tal como los devuelve la API (SPEC-COMP-001). Si viene,
     * mandan sobre la configuración actual y `cliente`/`pie`/`cuitEmisor`.
     */
    datosImpresion?: DatosImpresionRespuesta | null;
  } | null;
}

export const normalizeTicketItem = (item: any = {}) => ({
  ...item,
  Descripcion: item.Descripcion ?? item.descripcion ?? "Producto",
  cantidad: Number(item.cantidad ?? item.Cantidad ?? 1),
  precio: Number(item.precio ?? item.Precio ?? item.precioUnitario ?? 0),
  subtotal: Number(item.subtotal ?? item.SubTotal ?? 0),
});

export const normalizeFormaPago = (formaPago: any = {}) => ({
  ...formaPago,
  tipoPago: Number(
    formaPago.tipoPago ?? formaPago.TipoPago ?? formaPago.tipo ?? 0,
  ),
  monto: Number(formaPago.monto ?? formaPago.Monto ?? 0),
});

/** "Tarjeta de crédito"; en los pagos anteriores, "Tarjeta" a secas. */
const medioDelTicket = (p: { tipoPago: number; tipoTarjeta?: string | null }) =>
  p.tipoTarjeta ? textoMedioDeLinea(p) : textoMedio(p.tipoPago);

/** "Visa · 3 cuotas · Payway", o vacío. */
const detalleDelTicket = (p: {
  tarjeta?: string | null;
  cantidadCuotas?: number | null;
  plataforma?: string | null;
}) =>
  [
    p.tarjeta,
    p.cantidadCuotas ? `${p.cantidadCuotas} ${p.cantidadCuotas === 1 ? "cuota" : "cuotas"}` : null,
    p.plataforma,
  ]
    .filter(Boolean)
    .join(" · ");

// ════════════════════════════════════════════════════════════════════════
//  Helpers de texto — réplica del TicketPrinter de C#
//  48mm imprimibles → ~28 caracteres por línea con Arial 11px
// ════════════════════════════════════════════════════════════════════════
const MAX = 36;

const truncate = (t: string, max = MAX) =>
  !t ? "" : t.length > max ? t.substring(0, max) : t;

const addLine = (t = "") => truncate(t, MAX);

const addCenter = (t: string) => {
  const s = truncate(t, MAX);
  const pad = Math.max(0, Math.floor((MAX - s.length) / 2));
  return " ".repeat(pad) + s;
};

const addExtremes = (left: string, right: string) => {
  const l = truncate(left, MAX - right.length - 1);
  const r = truncate(right, MAX - l.length - 1);
  const spaces = Math.max(1, MAX - l.length - r.length);
  return l + " ".repeat(spaces) + r;
};

const addSeparator = () => "*".repeat(MAX);

const fmt = (n: number) => `$${n.toFixed(2)}`;

const fmtCant = (n: number) =>
  n === Math.trunc(n) ? n.toFixed(0) : n.toFixed(3);

// Word-wrap: corta por palabras completas, nunca a la mitad de una
const wrapWords = (text: string, max = 25): string[] => {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (current.length === 0) {
      current = word.length > max ? word.substring(0, max) : word;
    } else if (current.length + 1 + word.length <= max) {
      current += " " + word;
    } else {
      lines.push(current);
      current = word.length > max ? word.substring(0, max) : word;
    }
  }
  if (current) lines.push(current);
  return lines;
};

/**
 * Leyendas de una factura, NC o ND sin CAE (SPEC-FISC-004 PD8). Vacío si está autorizada o
 * si el documento no es fiscal.
 */
export function leyendasSinCae(venta: {
  tipoComprobante: string;
  cae?: string | null;
  arcaStatus?: string | null;
  estadoFiscal?: EstadoVisibleFiscal | null;
}): string[] {
  const esFiscal = /^(Factura|Nota de (Crédito|Débito))/.test(venta.tipoComprobante);
  if (!esFiscal || venta.cae) return [];
  const usaArca = venta.estadoFiscal ? venta.estadoFiscal !== "No aplica" : !!venta.arcaStatus;
  return [
    "DOCUMENTO NO VÁLIDO COMO FACTURA",
    ...(usaArca ? ["PENDIENTE DE AUTORIZACIÓN ARCA"] : []),
  ];
}

/** Mapea el label del tipo de comprobante al código numérico AFIP */
function getTipoCbteAfip(tipoComprobante: string): number {
  const map: Record<string, number> = {
    "Factura A": 1,
    "Factura B": 6,
    "Factura C": 11,
    "Nota de Crédito A": 3,
    "Nota de Crédito B": 8,
    "Nota de Crédito C": 13,
    "Nota de Débito A": 2,
    "Nota de Débito B": 7,
    "Nota de Débito C": 12,
  };
  return map[tipoComprobante] ?? 6;
}

export const TicketImpresion = forwardRef<HTMLDivElement, TicketProps>(
  ({ datosVenta }, ref) => {
    const { configuracion } = useConfiguracion({
      enableConfiguracion: true,
    });

    const calculatedData = useMemo(() => {
      if (!datosVenta) return null;

      // Factura, Nota de Crédito y Nota de Débito A discriminan el IVA
      const isFacturaA = /^(Factura|Nota de (Crédito|Débito)) A$/.test(
        datosVenta.tipoComprobante,
      );

      if (!isFacturaA) {
        return {
          items: datosVenta.items,
          subtotal: datosVenta.subtotal,
          descuento: datosVenta.descuento,
          ivaBreakdown: null,
          isFacturaA: false,
        };
      }

      const normalizados = datosVenta.items.map((item) =>
        normalizeTicketItem(item),
      );
      const discriminacion = discriminarIvaFacturaA(
        normalizados.map((item) => ({
          subtotal: item.subtotal,
          porcentaje: Number(item.Iva?.Porcentaje || 0),
        })),
        datosVenta.subtotal,
        datosVenta.descuento,
      );
      const netItems = normalizados.map((item, i) => ({
        ...item,
        subtotal: discriminacion.subtotalesNetos[i],
      }));
      const netSubtotal = discriminacion.subtotalNeto;
      const netDiscount = discriminacion.descuentoNeto;
      const finalIvaMap = discriminacion.ivaPorAlicuota;

      return {
        items: netItems,
        subtotal: netSubtotal,
        descuento: netDiscount,
        ivaBreakdown: finalIvaMap,
        isFacturaA: true,
      };
    }, [datosVenta]);

    // ══════════════════════════════════════════════════════════════════
    //  Construir líneas del ticket (igual que StringBuilder en C#)
    // ══════════════════════════════════════════════════════════════════
    const ticketLines = useMemo(() => {
      if (!datosVenta || !calculatedData) return [];

      const lines: string[] = [];
      const push = (l: string) => lines.push(l);
      const impresion = datosVenta.datosImpresion ?? null;

      // ── Encabezado empresa ─────────────────────────────────────────
      // Con datosImpresion sale la foto del comercio; si no, la configuración actual
      const comercio = impresion
        ? {
            nombre: impresion.emisor.nombreFantasia || impresion.emisor.razonSocial,
            direccion: impresion.emisor.domicilio,
            cuit: impresion.emisor.cuit,
            telefono: impresion.emisor.telefono,
          }
        : {
            nombre: configuracion?.nombreFantasia || configuracion?.razonSocial || "",
            direccion: configuracion?.direccion,
            cuit: configuracion?.cuit,
            telefono: configuracion?.telefono,
          };
      push(addCenter((comercio.nombre || "").toUpperCase()));
      push(addLine());
      push(addSeparator());

      if (comercio.direccion) push(addLine(`Dire: ${comercio.direccion}`));
      if (comercio.cuit) push(addLine(`CUIT: ${comercio.cuit}`));
      if (comercio.telefono) push(addLine(`Tel: ${comercio.telefono}`));

      push(addSeparator());

      // ── Datos del comprobante ──────────────────────────────────────
      push(addLine(`Fecha: ${new Date(datosVenta.fecha).toLocaleString()}`));
      const pdvStr = datosVenta.puntoVentaNum
        ? `${datosVenta.puntoVentaNum.toString().padStart(4, "0")}-`
        : "";
      // Con CAE se imprime el número con el que ARCA lo autorizó (el mismo
      // del QR), que puede no coincidir con el número interno.
      const nroImpreso =
        datosVenta.cae && datosVenta.cbteNro
          ? datosVenta.cbteNro
          : datosVenta.numeroComprobante;
      push(
        addLine(
          `Comp: ${datosVenta.tipoComprobante} N° ${pdvStr}${nroImpreso.toString().padStart(8, "0")}`,
        ),
      );
      if (impresion) {
        // receptor null = Consumidor Final sin identificar
        const receptor = impresion.receptor;
        const clienteNombre = receptor
          ? `${receptor.nombre} ${receptor.apellido}`.trim()
          : "Consumidor Final";
        push(addLine(`Cliente: ${clienteNombre}`));
        if (receptor?.documento) {
          push(
            addLine(`${receptor.tipoDocumento ?? "Doc"}: ${receptor.documento}`),
          );
        }
      } else {
        const clienteNombre = datosVenta.cliente?.Nombre
          ? `${datosVenta.cliente.Nombre} ${datosVenta.cliente.Apellido || ""}`
          : "Consumidor Final";
        push(addLine(`Cliente: ${clienteNombre}`));
        const documentoCliente = datosVenta.cliente?.Dni;
        if (documentoCliente && datosVenta.cliente?.Id !== 0) {
          push(
            addLine(
              `${String(documentoCliente).length === 11 ? "CUIT" : "DNI"}: ${documentoCliente}`,
            ),
          );
        }
      }

      push(addSeparator());

      // ── Cabecera artículos ─────────────────────────────────────────
      push(addLine("Art.  Cant. P/U  Sub.T"));
      push(addSeparator());

      // ── Artículos (formato apilado como en C#) ─────────────────────
      calculatedData.items.forEach((item: any) => {
        const normalizedItem = normalizeTicketItem(item);
        const precioUnit =
          normalizedItem.cantidad > 0
            ? normalizedItem.subtotal / normalizedItem.cantidad
            : normalizedItem.subtotal;

        const descLines = wrapWords(normalizedItem.Descripcion || "");
        descLines.forEach((l) => push(l));

        push(
          addLine(
            `${fmtCant(normalizedItem.cantidad)} X ${fmt(precioUnit)} = ${fmt(normalizedItem.subtotal)}`,
          ),
        );
        push(addLine());
      });

      push(addSeparator());

      // ── Totales ────────────────────────────────────────────────────
      push(
        addExtremes(
          `Sub.T${calculatedData.isFacturaA ? " (Neto)" : ""}:`,
          fmt(calculatedData.subtotal),
        ),
      );

      if (calculatedData.descuento > 0) {
        push(addExtremes("Descuento:", `-${fmt(calculatedData.descuento)}`));
      }

      // IVA Factura A
      if (calculatedData.isFacturaA && calculatedData.ivaBreakdown) {
        Object.entries(calculatedData.ivaBreakdown).forEach(
          ([rate, amount]) => {
            if (amount > 0) {
              push(addExtremes(`IVA ${rate}%:`, fmt(amount)));
            }
          },
        );
      }

      push(addSeparator());
      push(addExtremes("TOTAL:", fmt(datosVenta.total)));
      push(addSeparator());

      // ── Formas de pago ─────────────────────────────────────────────
      push(addLine("Pagos"));
      datosVenta.formasPago.forEach((p: any) => {
        const normalizedPayment = normalizeFormaPago(p);
        push(addCenter(`${medioDelTicket(normalizedPayment)}: ${fmt(normalizedPayment.monto)}`));
        const detalle = detalleDelTicket(normalizedPayment);
        if (detalle) push(addCenter(truncate(detalle)));
      });

      push(addSeparator());

      // La leyenda fiscal no va acá: se renderiza al final del ticket, con letra chica.

      // ── Pie ────────────────────────────────────────────────────────
      if (datosVenta.cae) {
        push(addLine());
        push(addCenter("** FACTURA ELECTRONICA **"));
        push(addCenter("Autorizado por ARCA-AFIP"));
        push(addLine(`CAE: ${datosVenta.cae}`));
        if (datosVenta.caeFchVto) {
          const vto = datosVenta.caeFchVto;
          const formattedVto =
            vto.length === 8
              ? `${vto.substring(6, 8)}/${vto.substring(4, 6)}/${vto.substring(0, 4)}`
              : vto;
          push(addLine(`Vto CAE: ${formattedVto}`));
        }
      }

      push(addLine());
      const pie = impresion ? impresion.pie : datosVenta.pie;
      wrapWords(pie || "").forEach((l) => push(addCenter(l)));
      push(addLine());
      push(addCenter("PuntoX Software"));
      push(addCenter("www.puntox.com.ar"));

      push(addLine());

      return lines;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [datosVenta, calculatedData, configuracion]);

    // ── Generar URL del QR de AFIP ─────────────────────────────────
    const afipQrUrl = useMemo(() => {
      // El CUIT del QR es el del comercio que emitió (R8)
      const cuitEmisor =
        datosVenta?.datosImpresion?.emisor.cuit || datosVenta?.cuitEmisor;
      if (!datosVenta?.cae || !datosVenta?.caeFchVto || !cuitEmisor)
        return null;

      try {
        // Fecha de emisión del comprobante, no la del día en que se imprime (D9)
        return armarUrlQrArca({
          cuit: cuitEmisor,
          puntoVenta: datosVenta.puntoVentaNum ?? 1,
          cbteNro: datosVenta.cbteNro ?? Number(datosVenta.numeroComprobante),
          tipoCbte: getTipoCbteAfip(datosVenta.tipoComprobante),
          importe: datosVenta.total,
          moneda: "PES",
          cae: datosVenta.cae,
          fechaEmision: datosVenta.fecha,
        });
      } catch {
        return null;
      }
    }, [datosVenta]);

    if (!datosVenta || !calculatedData) return null;
    const sinCae = leyendasSinCae(datosVenta);

    return (
      <div
        ref={ref}
        style={{
          width: "220px",
          maxWidth: "220px",
          margin: "0 auto",
          padding: "0",
          background: "#fff",
          overflow: "hidden",
          boxSizing: "border-box",
        }}
      >
        {/* Logo centrado */}
        {configuracion?.ShowFoto && configuracion?.foto && (
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              width: "75%",
            }}
          >
            <img
              src={configuracion.foto}
              alt="Logo"
              style={{
                maxWidth: "90px",
                height: "auto",
                objectFit: "contain",
              }}
            />
          </div>
        )}

        {sinCae.length > 0 && (
          <div
            data-testid="ticket-no-valido"
            style={{
              fontFamily: "Arial",
              fontSize: "11px",
              fontWeight: 700,
              lineHeight: "1.3",
              textAlign: "center",
              color: "#000",
              border: "1px solid #000",
              padding: "4px",
              margin: "4px 0",
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            {sinCae.map((leyenda) => (
              <div key={leyenda}>{leyenda}</div>
            ))}
          </div>
        )}

        {/* Contenido del ticket renderizado como <pre> */}
        <pre
          style={{
            fontFamily: "Arial",
            fontSize: "12px",
            lineHeight: "1.3",
            margin: 0,
            padding: "0",
            whiteSpace: "pre-wrap",
            wordBreak: "break-all",
            color: "#000",
          }}
        >
          {ticketLines.join("\n")}
        </pre>

        {/* QR AFIP — se muestra SOLO si hay CAE (factura electrónica) */}
        {afipQrUrl && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              marginTop: "10px",
              marginBottom: "6px",
              padding: "8px 0 6px 0",
              borderTop: "1px dashed #000",
              borderBottom: "1px dashed #000",
              width: "100%",
            }}
          >
            <p
              style={{
                fontSize: "9px",
                fontFamily: "Arial",
                margin: "0 0 6px 0",
                textAlign: "center",
                color: "#000",
              }}
            >
              Verificá tu comprobante en AFIP
            </p>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: "100%",
                padding: "4px 0",
              }}
            >
              <QRCodeSVG
                value={afipQrUrl}
                size={124}
                bgColor="#ffffff"
                fgColor="#000000"
                level="M"
                style={{
                  display: "block",
                  margin: "0 auto",
                }}
              />
            </div>
            <p
              style={{
                fontSize: "8px",
                fontFamily: "Arial",
                margin: "6px 0 0 0",
                textAlign: "center",
                color: "#555",
              }}
            >
              afip.gob.ar/fe/qr
            </p>
          </div>
        )}

        {/* Leyenda fiscal (Ley 27.618): al final de todo y con letra chica.
            Sin foto (`datosImpresion` nulo) no hay leyenda. */}
        {datosVenta.datosImpresion?.leyendaFiscal && (
          <p
            data-testid="ticket-leyenda-fiscal"
            style={{
              fontFamily: "Arial",
              fontSize: "8px",
              lineHeight: "1.2",
              textAlign: "center",
              color: "#000",
              margin: "6px 0 4px 0",
              whiteSpace: "normal",
              wordBreak: "normal",
            }}
          >
            {datosVenta.datosImpresion.leyendaFiscal}
          </p>
        )}
      </div>
    );
  },
);

TicketImpresion.displayName = "TicketImpresion";
