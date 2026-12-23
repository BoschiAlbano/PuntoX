// @vitest-environment node
/**
 * Contenido de la hoja de carga impresa (SPEC-PROV-008, T10, D4 y PD11): se genera el PDF de
 * verdad y se lee su texto (`src/test/pdfTexto.ts`), como en `FacturaA4.contenido.test.tsx`.
 */
import { describe, expect, it } from "vitest";
import { textoDelPdf, textoPorPagina } from "@/test/pdfTexto";
import { generarPdfHoja } from "./generarPdfHoja";
import { hojaDePrueba } from "./hojaDePrueba";
import { escaparHtml, htmlTicketHoja } from "./htmlTicketHoja";
import { cantidadAr, fechaCorta, nombreArchivoHoja, textoCobro } from "./textos";

describe("PDF A4 de la hoja de carga", () => {
  it("encabezado: número, día, depósito, zona, vehículo y chofer", async () => {
    const texto = textoDelPdf(await generarPdfHoja(hojaDePrueba()));
    expect(texto).toContain("Hoja de carga N.º 15 · martes 15/12");
    expect(texto).toContain("Depósito: Depósito Central");
    expect(texto).toContain("Zona: Zona Norte");
    expect(texto).toContain("Vehículo: Kangoo AB 123 CD");
    expect(texto).toContain("Chofer: Juan Pérez");
    expect(texto).toContain("Observaciones: Salir antes de las 8");
  });

  it("'Para cargar': total por artículo con código, descripción, rubro/ubicación y cantidad", async () => {
    const texto = textoDelPdf(await generarPdfHoja(hojaDePrueba()));
    expect(texto).toContain("Para cargar");
    expect(texto).toContain("Código Descripción Rubro / Ubicación Cantidad");
    expect(texto).toContain("101 Coca-Cola 2,25 L Bebidas · Pasillo 2 18 Caja");
    expect(texto).toContain("200 Yerba mate Ñandú 1 kg Almacén 7,5 Unidad");
  });

  it("'Paradas' en orden, con cliente, dirección, teléfono, comprobante, bultos, pago y notas", async () => {
    const texto = textoDelPdf(await generarPdfHoja(hojaDePrueba()));
    const primera = texto.indexOf("1. Almacén Don José");
    const segunda = texto.indexOf("2. Kiosco La Esquina");
    const tercera = texto.indexOf("3. Despensa Lucía");
    expect(primera).toBeGreaterThan(-1);
    expect(segunda).toBeGreaterThan(primera);
    expect(tercera).toBeGreaterThan(segunda);
    expect(texto).toContain("Dirección: Belgrano 456, Godoy Cruz");
    expect(texto).toContain("Teléfono: 261 555-1234");
    expect(texto).toContain("Comprobante: Factura B 0001-00000123");
    expect(texto).toContain("Bultos: 12");
    expect(texto).toContain("Condición de pago: Contra entrega");
    expect(texto).toContain("Notas: Tocar timbre dos veces");
    expect(texto).toContain("Pedido: N.º 0012");
  });

  it("dice 'Cobrar $124.630' si hay saldo; si no, 'Anticipado' o 'Pagado'", async () => {
    const texto = textoDelPdf(await generarPdfHoja(hojaDePrueba()));
    expect(texto).toContain("Cobrar $124.630");
    expect(texto).toContain("Anticipado");
    expect(texto).toContain("Pagado");
    expect(texto.match(/Cobrar/g)).toHaveLength(1);
  });

  it("cada parada lleva una línea para el resultado", async () => {
    const texto = textoDelPdf(await generarPdfHoja(hojaDePrueba()));
    expect(texto.match(/Resultado:/g)).toHaveLength(3);
  });

  it("sin datos opcionales no dibuja esas líneas", async () => {
    const base = hojaDePrueba();
    const texto = textoDelPdf(
      await generarPdfHoja(
        hojaDePrueba({ carga: { ...base.carga, zona: null, vehiculo: null, chofer: null, observaciones: null } }),
      ),
    );
    expect(texto).not.toContain("Zona:");
    expect(texto).not.toContain("Vehículo:");
    expect(texto).not.toContain("Chofer:");
    // La parada 3 no tiene dirección ni teléfono; la 2 no tiene teléfono
    expect(texto.match(/Dirección:/g)).toHaveLength(2);
    expect(texto.match(/Teléfono:/g)).toHaveLength(1);
  });

  it("emojis en un nombre salen como '?' y el PDF se genera igual", async () => {
    const base = hojaDePrueba();
    const texto = textoDelPdf(
      await generarPdfHoja(
        hojaDePrueba({ paradas: [{ ...base.paradas[0], cliente: { id: 5, nombre: "Súper 🎉" } }] }),
      ),
    );
    expect(texto).toContain("1. Súper ?");
  });

  it("sin artículos ni paradas avisa que no hay nada", async () => {
    const texto = textoDelPdf(await generarPdfHoja(hojaDePrueba({ totalPorArticulo: [], paradas: [] })));
    expect(texto).toContain("No hay artículos facturados para cargar.");
    expect(texto).toContain("La carga no tiene paradas.");
  });

  it("muchas paradas pasan a más páginas, con 'Página x de y'", async () => {
    const base = hojaDePrueba();
    const paradas = Array.from({ length: 30 }, (_, i) => ({
      ...base.paradas[0],
      paradaId: 100 + i,
      orden: i + 1,
      cliente: { id: 100 + i, nombre: `Cliente ${i + 1}` },
    }));
    const paginas = textoPorPagina(await generarPdfHoja(hojaDePrueba({ paradas })));
    expect(paginas.length).toBeGreaterThanOrEqual(2);
    paginas.forEach((p, i) => expect(p).toContain(`Página ${i + 1} de ${paginas.length}`));
    const todo = paginas.join(" ");
    for (let i = 1; i <= 30; i++) expect(todo).toContain(`${i}. Cliente ${i}`);
  });
});

describe("Ticket de 80 mm de la hoja de carga (HTML de impresión)", () => {
  it("es una página HTML con el tamaño de 80 mm y abre la impresión al cargar", () => {
    const html = htmlTicketHoja(hojaDePrueba());
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("size: 80mm auto");
    expect(html).toContain("window.print()");
  });

  it("lleva el encabezado, el total por artículo y las paradas con 'Cobrar $…'", () => {
    const html = htmlTicketHoja(hojaDePrueba());
    expect(html).toContain("Hoja de carga N.º 15");
    expect(html).toContain("martes 15/12");
    expect(html).toContain("<b>Chofer:</b> Juan Pérez");
    expect(html).toContain("Para cargar");
    expect(html).toContain("<b>18 Caja</b> Coca-Cola 2,25 L");
    expect(html).toContain("Cód. 101 · Bebidas · Pasillo 2");
    expect(html).toContain("Paradas");
    expect(html).toContain("1. Almacén Don José");
    expect(html).toContain("Cobrar $124.630");
    expect(html).toContain("Anticipado");
    expect(html.match(/Resultado:/g)).toHaveLength(3);
  });

  it("las paradas salen en su orden", () => {
    const html = htmlTicketHoja(hojaDePrueba());
    const a = html.indexOf("1. Almacén Don José");
    const b = html.indexOf("2. Kiosco La Esquina");
    const c = html.indexOf("3. Despensa Lucía");
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });

  it("escapa el HTML de nombres y notas (no se puede inyectar nada)", () => {
    const base = hojaDePrueba();
    const html = htmlTicketHoja(
      hojaDePrueba({
        paradas: [
          { ...base.paradas[0], cliente: { id: 5, nombre: "<script>alert(1)</script>" }, notas: 'a "b" & <i>c</i>' },
        ],
      }),
    );
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("a &quot;b&quot; &amp; &lt;i&gt;c&lt;/i&gt;");
    // El único script es el de impresión
    expect(html.match(/<script>/g)).toHaveLength(1);
  });

  it("sin artículos ni paradas avisa que no hay nada", () => {
    const html = htmlTicketHoja(hojaDePrueba({ totalPorArticulo: [], paradas: [] }));
    expect(html).toContain("No hay artículos facturados.");
    expect(html).toContain("La carga no tiene paradas.");
  });

  it("escaparHtml", () => {
    expect(escaparHtml(`<a href="x">&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
  });
});

describe("textos de la hoja", () => {
  it("fechaCorta: día de la semana y día/mes", () => {
    expect(fechaCorta("2026-12-15")).toBe("martes 15/12");
    expect(fechaCorta("2026-01-04")).toBe("domingo 04/01");
    expect(fechaCorta(null)).toBeNull();
  });

  it("cantidadAr: sin ceros de más y con coma decimal", () => {
    expect(cantidadAr(12)).toBe("12");
    expect(cantidadAr(7.5)).toBe("7,5");
    expect(cantidadAr(1234.25)).toBe("1.234,25");
  });

  it("cantidadAr: hasta 3 decimales, con separador de miles (SPEC-STOCK-002, A10)", () => {
    expect(cantidadAr(9.645)).toBe("9,645");
    expect(cantidadAr(9.5)).toBe("9,5");
    expect(cantidadAr(12)).toBe("12");
    expect(cantidadAr(1234.355)).toBe("1.234,355");
  });

  it("textoCobro: cobrar, anticipado o pagado", () => {
    expect(textoCobro({ montoACobrar: 124630, condicionPago: "CONTRA_ENTREGA" })).toBe("Cobrar $124.630");
    expect(textoCobro({ montoACobrar: 5370.5, condicionPago: "CTA_CTE" })).toBe("Cobrar $5.370,50");
    expect(textoCobro({ montoACobrar: 0, condicionPago: "ANTICIPADO" })).toBe("Anticipado");
    expect(textoCobro({ montoACobrar: 0, condicionPago: "CTA_CTE" })).toBe("Pagado");
  });

  it("nombreArchivoHoja", () => {
    expect(nombreArchivoHoja(15)).toBe("hoja-de-carga-15.pdf");
  });
});
