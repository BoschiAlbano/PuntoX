// @vitest-environment node
/**
 * Contenido del PDF A4 (SPEC-COMP-002, §5.4 y escenarios de §6): se genera el
 * PDF de verdad y se lee su texto (`src/test/pdfTexto.ts`, sin dependencias
 * nuevas: los flujos de contenido se descomprimen con `node:zlib`).
 */
import { describe, it, expect } from "vitest";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { createElement, type ReactElement } from "react";
import sharp from "sharp";
import { LEYENDA_FACTURA_A_MONOTRIBUTO } from "@/lib/constants/afip";
import { cantidadDeImagenes, textoDelPdf, textoPorPagina, tramosPorPagina } from "@/test/pdfTexto";
import type { RepresentacionComprobante } from "../representacion";
import { FacturaA4, limpiarTexto, type ImagenPdf } from "./FacturaA4";
import { ARCA_DE_PRUEBA, renglonDePrueba, representacionDePrueba } from "./representacionDePrueba";

/** PNG de 1x1 píxel. */
const PNG_1X1: ImagenPdf = {
  data: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ),
  format: "png",
};

async function dibujar(
  representacion: RepresentacionComprobante,
  extra: { qr?: ImagenPdf | null; logo?: ImagenPdf | null } = {},
): Promise<Buffer> {
  return renderToBuffer(
    createElement(FacturaA4, { representacion, ...extra }) as unknown as ReactElement<DocumentProps>,
  );
}

type Receptor = NonNullable<RepresentacionComprobante["datos"]["receptor"]>;

/** Pone el receptor de la foto. */
function conReceptor(receptor: Receptor | null): Pick<RepresentacionComprobante, "datos"> {
  return { datos: { ...representacionDePrueba().datos, receptor } };
}

const CLIENTE: Receptor = {
  nombre: "María",
  apellido: "González",
  documento: "20123456789",
  tipoDocumento: "CUIT",
  condicionIva: "IVA Responsable Inscripto",
  domicilio: "Belgrano 456, Godoy Cruz",
};

/** Factura A con CAE, descuento y dos alícuotas. */
function facturaA(extra: Partial<RepresentacionComprobante> = {}): RepresentacionComprobante {
  return representacionDePrueba({
    letra: "A",
    codigoArca: 1,
    puntoVenta: 1,
    numero: 123,
    numeroCompleto: "0001-00000123",
    ...conReceptor(CLIENTE),
    renglones: [
      { codigo: "ART-1", descripcion: "Yerba mate 1 kg", cantidad: 2, precioUnitario: 500, alicuota: 21, subtotal: 1000 },
      { codigo: "ART-2", descripcion: "Pan lactal", cantidad: 1.5, precioUnitario: 200, alicuota: 10.5, subtotal: 300 },
    ],
    totales: {
      subtotal: 1300,
      descuento: 130,
      total: 1366.65,
      netoGravado: 1170,
      iva: [
        { alicuota: 21, base: 900, importe: 189 },
        { alicuota: 10.5, base: 270, importe: 28.35 },
      ],
    },
    arca: ARCA_DE_PRUEBA,
    ...extra,
  });
}

describe("PDF A4 — Factura A (§5.4)", () => {
  it("encabezado: recuadro con la letra A, código 001 y el número que autorizó ARCA", async () => {
    const tramos = tramosPorPagina(await dibujar(facturaA()))[0];
    const texto = textoDelPdf(await dibujar(facturaA()));
    expect(tramos).toContain("A");
    expect(texto).toContain("Cód. 001");
    expect(tramos).toContain("FACTURA");
    expect(texto).toContain("Pto. de Venta: 0001");
    expect(texto).toContain("Comp. Nro: 00000123");
    expect(texto).toContain("Fecha de emisión: 03/12/2026");
  });

  it("emisor de la foto: razón social, fantasía, domicilio, condición IVA, CUIT, IIBB e inicio de actividades", async () => {
    const texto = textoDelPdf(await dibujar(facturaA()));
    expect(texto).toContain("Pérez Muñoz S.R.L.");
    expect(texto).toContain("Almacén Don Ñandú");
    expect(texto).toContain("Domicilio: Av. San Martín 1234, Mendoza");
    expect(texto).toContain("Condición frente al IVA: IVA Responsable Inscripto");
    expect(texto).toContain("CUIT: 30-71234567-8");
    expect(texto).toContain("Ingresos Brutos: 901-123456-7");
    expect(texto).toContain("Inicio de actividades: 01/03/2018");
  });

  it("receptor de la foto: nombre, CUIT con guiones, condición IVA y domicilio", async () => {
    const texto = textoDelPdf(await dibujar(facturaA()));
    expect(texto).toContain("González");
    expect(texto).toContain("María");
    expect(texto).toContain("CUIT: 20-12345678-9");
    expect(texto).toContain("Belgrano 456, Godoy Cruz");
    expect(texto).toMatch(/Cliente:.*Condición frente al IVA: IVA Responsable Inscripto.*Domicilio: Belgrano/);
  });

  it("condición de venta: Contado y Cuenta corriente", async () => {
    expect(textoDelPdf(await dibujar(facturaA()))).toContain("Condición de venta: Contado");
    expect(textoDelPdf(await dibujar(facturaA({ condicionVenta: "Cuenta corriente" })))).toContain(
      "Condición de venta: Cuenta corriente",
    );
  });

  it("renglones con % IVA y precios netos", async () => {
    const pdf = await dibujar(facturaA());
    const texto = textoDelPdf(pdf);
    // Encabezado de la tabla
    expect(texto).toContain("Código Descripción Cant. Precio unit. (neto) % IVA Subtotal (neto)");
    // Cada renglón: código, descripción, cantidad, precio, alícuota y subtotal
    expect(texto).toContain("ART-1 Yerba mate 1 kg 2 500,00 21 1.000,00");
    expect(texto).toContain("ART-2 Pan lactal 1,5 200,00 10,5 300,00");
  });

  it("totales: subtotal, descuento, neto gravado, IVA 21 % y 10,5 % y total", async () => {
    const texto = textoDelPdf(await dibujar(facturaA()));
    expect(texto).toContain("Subtotal neto $ 1.300,00");
    expect(texto).toContain("Descuento $ 130,00");
    expect(texto).toContain("Neto gravado $ 1.170,00");
    expect(texto).toContain("IVA 21% $ 189,00");
    expect(texto).toContain("IVA 10,5% $ 28,35");
    expect(texto).toContain("Total $ 1.366,65");
  });

  it("CAE y fecha de vencimiento", async () => {
    const texto = textoDelPdf(await dibujar(facturaA()));
    expect(texto).toContain("CAE Nº: 75481234567890");
    expect(texto).toContain("Fecha de vencimiento del CAE: 13/12/2026");
  });

  it("sin fecha de vencimiento del CAE no dibuja esa línea, pero sí el CAE", async () => {
    const texto = textoDelPdf(await dibujar(facturaA({ arca: { ...ARCA_DE_PRUEBA, vencimientoCae: null } })));
    expect(texto).toContain("CAE Nº: 75481234567890");
    expect(texto).not.toContain("vencimiento del CAE");
  });

  it("leyenda de la Ley 27.618 completa (aunque ocupe varios renglones) y el pie configurado", async () => {
    const texto = textoDelPdf(
      await dibujar(facturaA({ leyendaFiscal: LEYENDA_FACTURA_A_MONOTRIBUTO, pie: "Gracias por su compra, ¡vuelva pronto!" })),
    );
    expect(texto).toContain(LEYENDA_FACTURA_A_MONOTRIBUTO);
    expect(texto).toContain("Gracias por su compra, ¡vuelva pronto!");
  });

  it("sin leyenda ni pie no dibuja esos bloques", async () => {
    const texto = textoDelPdf(await dibujar(facturaA()));
    expect(texto).not.toContain("27.618");
    expect(texto).not.toContain("Gracias");
  });

  it("el QR va dentro del bloque de ARCA: con CAE y QR lleva una imagen; sin QR, ninguna", async () => {
    expect(cantidadDeImagenes(await dibujar(facturaA(), { qr: PNG_1X1 }))).toBe(1);
    expect(cantidadDeImagenes(await dibujar(facturaA()))).toBe(0);
    // Sin CAE no hay bloque de ARCA: el QR no se dibuja aunque llegue
    expect(cantidadDeImagenes(await dibujar(facturaA({ arca: null }), { qr: PNG_1X1 }))).toBe(0);
  });

  it("con logo lleva una imagen más", async () => {
    // Un logo distinto del QR (el PDF junta las imágenes idénticas en una sola)
    const logo: ImagenPdf = {
      data: await sharp({ create: { width: 4, height: 4, channels: 3, background: "#ff0000" } }).png().toBuffer(),
      format: "png",
    };
    expect(cantidadDeImagenes(await dibujar(facturaA(), { qr: PNG_1X1, logo }))).toBe(2);
    expect(cantidadDeImagenes(await dibujar(facturaA(), { logo }))).toBe(1);
  });
});

describe("PDF A4 — receptor de la foto (escenario 'El PDF muestra lo emitido')", () => {
  it("muestra el nombre de cliente de la foto, no otro", async () => {
    // La representación solo trae la foto: el cliente "actual" (María Pérez) no está en ningún lado
    const texto = textoDelPdf(
      await dibujar(representacionDePrueba(conReceptor({ ...CLIENTE, nombre: "María", apellido: "González", tipoDocumento: "DNI", documento: "30111222" }))),
    );
    expect(texto).toContain("González");
    expect(texto).toContain("María");
    expect(texto).not.toContain("Pérez María");
    expect(texto).not.toMatch(/María Pérez|Pérez,? María/);
  });

  // Escenario §6: "dice María González" (nombre y después apellido, como el ticket `TicketImpresion`).
  it('dice "María González" en ese orden (nombre y apellido, como el ticket)', async () => {
    const texto = textoDelPdf(await dibujar(representacionDePrueba(conReceptor(CLIENTE))));
    expect(texto).toContain("María González");
  });

  it("DNI con puntos de miles", async () => {
    const texto = textoDelPdf(
      await dibujar(representacionDePrueba(conReceptor({ ...CLIENTE, tipoDocumento: "DNI", documento: "12345678" }))),
    );
    expect(texto).toContain("DNI: 12.345.678");
  });

  it("cliente con documento pero sin domicilio ni condición IVA: no dibuja esas líneas", async () => {
    const texto = textoDelPdf(
      await dibujar(representacionDePrueba(conReceptor({ ...CLIENTE, condicionIva: null, domicilio: null }))),
    );
    expect(texto).toContain("CUIT: 20-12345678-9");
    expect(texto).not.toContain("Belgrano");
    // Solo queda la condición IVA del emisor
    expect(texto.match(/Condición frente al IVA/g)).toHaveLength(1);
  });
});

describe("PDF A4 — Factura B, Factura C y Consumidor Final", () => {
  it("Factura B: letra B, código 006, sin columnas ni totales de IVA, precios sin '(neto)'", async () => {
    const pdf = await dibujar(representacionDePrueba({ arca: ARCA_DE_PRUEBA, puntoVenta: 1, numeroCompleto: "0001-00000001" }));
    const tramos = tramosPorPagina(pdf)[0];
    const texto = textoDelPdf(pdf);
    expect(tramos).toContain("B");
    expect(tramos).not.toContain("A");
    expect(texto).toContain("Cód. 006");
    expect(texto).not.toContain("% IVA");
    expect(texto).not.toContain("(neto)");
    expect(texto).not.toContain("Neto gravado");
    expect(texto).not.toMatch(/IVA \d/);
    expect(texto).toContain("Código Descripción Cant. Precio unit. Subtotal P-001");
    expect(texto).toContain("Total $ 1.210,00");
  });

  it("Factura B: aunque la representación traiga IVA discriminado, no se dibuja", async () => {
    const texto = textoDelPdf(
      await dibujar(
        representacionDePrueba({
          totales: { subtotal: 1210, descuento: 0, total: 1210, netoGravado: 1000, iva: [{ alicuota: 21, base: 1000, importe: 210 }] },
        }),
      ),
    );
    expect(texto).not.toContain("Neto gravado");
    expect(texto).not.toContain("IVA 21%");
  });

  it("Factura C: letra C, código 011, sin columnas de IVA", async () => {
    const pdf = await dibujar(representacionDePrueba({ letra: "C", codigoArca: 11, puntoVenta: 2, numeroCompleto: "0002-00000007", numero: 7 }));
    const tramos = tramosPorPagina(pdf)[0];
    const texto = textoDelPdf(pdf);
    expect(tramos).toContain("C");
    expect(texto).toContain("Cód. 011");
    expect(texto).toContain("Pto. de Venta: 0002");
    expect(texto).toContain("Comp. Nro: 00000007");
    expect(texto).not.toContain("% IVA");
    expect(texto).not.toContain("Neto gravado");
  });

  it("Nota de Crédito A: título del tipo con tilde y código 003", async () => {
    const pdf = await dibujar(facturaA({ tipo: "NOTA DE CRÉDITO", codigoArca: 3 }));
    expect(tramosPorPagina(pdf)[0]).toContain("NOTA DE CRÉDITO");
    expect(textoDelPdf(pdf)).toContain("Cód. 003");
  });

  it("Consumidor Final sin receptor: dice 'Consumidor Final' y no dibuja documento ni domicilio", async () => {
    const pdf = await dibujar(representacionDePrueba(conReceptor(null)));
    const texto = textoDelPdf(pdf);
    expect(texto).toContain("Cliente: Consumidor Final");
    expect(texto).toMatch(/Cliente: Consumidor Final Condición frente al IVA: Consumidor Final Condición de venta/);
    expect(texto).not.toMatch(/DNI:|Documento:/);
    // El único "CUIT:" es el del emisor
    expect(texto.match(/CUIT:/g)).toHaveLength(1);
  });

  it("receptor sin nombre ni apellido: 'Consumidor Final'", async () => {
    const texto = textoDelPdf(
      await dibujar(representacionDePrueba(conReceptor({ ...CLIENTE, nombre: "", apellido: "", documento: null, tipoDocumento: null }))),
    );
    expect(texto).toContain("Cliente: Consumidor Final");
  });
});

describe("PDF A4 — presupuesto y remito (no fiscales)", () => {
  const presupuesto = () =>
    representacionDePrueba({
      tipo: "PRESUPUESTO",
      letra: null,
      codigoArca: null,
      puntoVenta: null,
      numero: 45,
      numeroCompleto: "00000045",
      leyendaNoValida: "Documento no válido como factura",
    });

  it("lleva una 'X' en el recuadro, sin código de ARCA", async () => {
    const pdf = await dibujar(presupuesto());
    const tramos = tramosPorPagina(pdf)[0];
    expect(tramos).toContain("X");
    expect(tramos).toContain("PRESUPUESTO");
    expect(textoDelPdf(pdf)).not.toContain("Cód.");
    expect(tramos).not.toContain("A");
    expect(tramos).not.toContain("B");
  });

  it("lleva 'Documento no válido como factura' en el cuerpo y en el pie de página", async () => {
    const texto = textoDelPdf(await dibujar(presupuesto()));
    expect(texto).toContain("DOCUMENTO NO VÁLIDO COMO FACTURA");
    expect(texto).toContain("Documento no válido como factura");
  });

  it("sin punto de venta muestra solo el número interno, sin CAE ni QR", async () => {
    const pdf = await dibujar(presupuesto(), { qr: PNG_1X1 });
    const texto = textoDelPdf(pdf);
    expect(texto).toContain("Nº 00000045");
    expect(texto).not.toContain("Pto. de Venta");
    expect(texto).not.toContain("CAE");
    expect(cantidadDeImagenes(pdf)).toBe(0);
  });

  it("remito: también 'X' y la leyenda", async () => {
    const pdf = await dibujar({ ...presupuesto(), tipo: "REMITO" });
    expect(tramosPorPagina(pdf)[0]).toContain("REMITO");
    expect(tramosPorPagina(pdf)[0]).toContain("X");
    expect(textoDelPdf(pdf)).toContain("DOCUMENTO NO VÁLIDO COMO FACTURA");
  });
});

describe("PDF A4 — devolución (SPEC-COMP-003, no fiscal)", () => {
  const devolucion = () =>
    representacionDePrueba({
      tipo: "DEVOLUCIÓN",
      letra: null,
      codigoArca: null,
      puntoVenta: null,
      numero: 7,
      numeroCompleto: "00000007",
      leyendaNoValida: "Documento no válido como factura",
      referencia: "Devolución del Presupuesto N.º 00000120",
    });

  it("lleva 'X', la leyenda de no válido y su origen, sin código, CAE ni QR", async () => {
    const pdf = await dibujar(devolucion(), { qr: PNG_1X1 });
    const texto = textoDelPdf(pdf);
    expect(tramosPorPagina(pdf)[0]).toContain("X");
    expect(texto).toContain("DEVOLUCIÓN");
    expect(texto).toContain("DOCUMENTO NO VÁLIDO COMO FACTURA");
    expect(texto).toContain("Devolución del Presupuesto N.º 00000120");
    expect(texto).toContain("Nº 00000007");
    expect(texto).not.toContain("Cód.");
    expect(texto).not.toContain("CAE");
    expect(cantidadDeImagenes(pdf)).toBe(0);
  });
});

describe("PDF A4 — factura que no pasó por ARCA (R4)", () => {
  it("sin CAE: 'Comprobante no válido como factura' y sin CAE ni QR, aunque llegue un QR", async () => {
    const pdf = await dibujar(
      representacionDePrueba({ arca: null, leyendaNoValida: "Comprobante no válido como factura" }),
      { qr: PNG_1X1 },
    );
    const texto = textoDelPdf(pdf);
    expect(texto).toContain("COMPROBANTE NO VÁLIDO COMO FACTURA");
    expect(texto).toContain("Comprobante no válido como factura");
    expect(texto).not.toContain("CAE");
    expect(cantidadDeImagenes(pdf)).toBe(0);
  });

  it("una factura con CAE no lleva ninguna leyenda de no válido", async () => {
    const texto = textoDelPdf(await dibujar(facturaA()));
    expect(texto.toLowerCase()).not.toContain("no válido");
  });
});

describe("PDF A4 — tildes, ñ y caracteres que la fuente no dibuja", () => {
  it("tildes, ñ y signos del español se leen bien", async () => {
    const pdf = await dibujar(
      representacionDePrueba({
        renglones: [
          { ...renglonDePrueba(1), codigo: "Ñ-1", descripcion: "Ñoquis de papá — ¿frescos? 50º “caseros”" },
        ],
        pie: "Atención: lunes a sábados, 9–13 h",
      }),
    );
    const texto = textoDelPdf(pdf);
    expect(texto).toContain("Pérez Muñoz S.R.L.");
    expect(texto).toContain("Almacén Don Ñandú");
    expect(texto).toContain("Ñ-1 Ñoquis de papá — ¿frescos? 50º “caseros”");
    expect(texto).toContain("Atención: lunes a sábados, 9–13 h");
  });

  it("emojis y alfabetos raros salen como '?' y el PDF se genera igual", async () => {
    const pdf = await dibujar(
      representacionDePrueba({
        renglones: [{ ...renglonDePrueba(1), descripcion: "Café ☕ 日本 😀" }],
      }),
    );
    expect(textoDelPdf(pdf)).toContain("Café ? ?? ?");
  });

  it("el nombre del cliente con emoji no rompe el PDF", async () => {
    const pdf = await dibujar(representacionDePrueba(conReceptor({ ...CLIENTE, nombre: "Ana 🎉" })));
    expect(textoDelPdf(pdf)).toContain("Ana ?");
  });
});

describe("limpiarTexto", () => {
  it("conserva todo Latin-1 (tildes, ñ, ¿, ¡, º, ª, NBSP)", () => {
    expect(limpiarTexto("áéíóúüñÁÉÍÓÚÜÑ ¿¡ º ª   ½")).toBe("áéíóúüñÁÉÍÓÚÜÑ ¿¡ º ª   ½");
  });

  it("conserva la puntuación de Windows-1252 que sí dibuja Helvetica", () => {
    expect(limpiarTexto("“a” ‘b’ – — … € ™ •")).toBe("“a” ‘b’ – — … € ™ •");
  });

  it("un emoji (un par sustituto) pasa a un solo '?'", () => {
    expect(limpiarTexto("😀")).toBe("?");
    expect(limpiarTexto("a😀b🎉c")).toBe("a?b?c");
  });

  it("alfabetos y símbolos fuera de WinAnsi pasan a '?'", () => {
    expect(limpiarTexto("日本語")).toBe("???");
    expect(limpiarTexto("Привет")).toBe("??????");
    expect(limpiarTexto("Łódź ☕ ✓")).toBe("?ód? ? ?");
  });

  it("los caracteres de control pasan a espacio y el salto de línea se conserva", () => {
    expect(limpiarTexto("a\tb\u0000c\u007fd\u0085e")).toBe("a b c d e");
    expect(limpiarTexto("línea 1\nlínea 2")).toBe("línea 1\nlínea 2");
  });

  it("vacío queda vacío", () => {
    expect(limpiarTexto("")).toBe("");
  });
});

describe("PDF A4 — muchos renglones (paginación)", () => {
  const renglones = Array.from({ length: 45 }, (_, i) => renglonDePrueba(i + 1));
  const COLUMNAS = ["Código", "Descripción", "Cant.", "Precio unit.", "Subtotal"];

  it("más de 30 renglones pasan a 2 páginas", async () => {
    const pdf = await dibujar(representacionDePrueba({ renglones: renglones.slice(0, 40) }));
    expect(tramosPorPagina(pdf)).toHaveLength(2);
  });

  it("el encabezado de la tabla se repite en cada página", async () => {
    const paginas = tramosPorPagina(await dibujar(representacionDePrueba({ renglones: renglones.slice(0, 40) })));
    for (const tramos of paginas) {
      expect(tramos).toEqual(expect.arrayContaining(COLUMNAS));
      expect(tramos.filter((t) => t === "Descripción")).toHaveLength(1);
    }
  });

  it("el encabezado repetido también lleva '% IVA' en la Factura A", async () => {
    const paginas = textoPorPagina(
      await dibujar(facturaA({ renglones: renglones.slice(0, 40).map((r) => ({ ...r })) })),
    );
    expect(paginas.length).toBeGreaterThanOrEqual(2);
    for (const texto of paginas) {
      expect(texto).toContain("Código Descripción Cant. Precio unit. (neto) % IVA Subtotal (neto)");
    }
  });

  it("no se pierde ni se repite ningún renglón", async () => {
    const paginas = tramosPorPagina(await dibujar(representacionDePrueba({ renglones })));
    const codigos = paginas.flat().filter((t) => /^P-\d{3}$/.test(t));
    expect(codigos).toEqual(renglones.map((r) => r.codigo));
  });

  it("los totales y el cierre salen una sola vez, en la última página y con renglones arriba", async () => {
    const paginas = tramosPorPagina(
      await dibujar(representacionDePrueba({ renglones, arca: ARCA_DE_PRUEBA, leyendaFiscal: "Leyenda de prueba" })),
    );
    expect(paginas.length).toBeGreaterThanOrEqual(2);
    const ultima = paginas.at(-1)!;
    expect(ultima).toContain("Total");
    expect(ultima.some((t) => /^P-\d{3}$/.test(t))).toBe(true);
    for (const anteriores of paginas.slice(0, -1)) {
      expect(anteriores).not.toContain("Total");
      expect(anteriores).not.toContain("Descuento");
    }
    expect(paginas.flat().filter((t) => t === "Total")).toHaveLength(1);
    expect(textoPorPagina(await dibujar(representacionDePrueba({ renglones, arca: ARCA_DE_PRUEBA }))).at(-1)).toContain("CAE Nº: 75481234567890");
  });

  it("'Página x de y' en cada página", async () => {
    const textos = textoPorPagina(await dibujar(representacionDePrueba({ renglones: renglones.slice(0, 40) })));
    expect(textos).toHaveLength(2);
    expect(textos[0]).toContain("Página 1 de 2");
    expect(textos[1]).toContain("Página 2 de 2");
  });

  it("la leyenda de no válido va en el pie de todas las páginas", async () => {
    const textos = textoPorPagina(
      await dibujar(
        representacionDePrueba({ renglones: renglones.slice(0, 40), arca: null, leyendaNoValida: "Comprobante no válido como factura" }),
      ),
    );
    expect(textos).toHaveLength(2);
    for (const texto of textos) expect(texto).toContain("Comprobante no válido como factura");
  });

  it("un comprobante corto cabe en una página con 'Página 1 de 1'", async () => {
    const textos = textoPorPagina(await dibujar(representacionDePrueba()));
    expect(textos).toHaveLength(1);
    expect(textos[0]).toContain("Página 1 de 1");
  });

  it("sin renglones el PDF sale igual, con los totales", async () => {
    const texto = textoDelPdf(await dibujar(representacionDePrueba({ renglones: [] })));
    expect(texto).toContain("Total $ 1.210,00");
  });
});
