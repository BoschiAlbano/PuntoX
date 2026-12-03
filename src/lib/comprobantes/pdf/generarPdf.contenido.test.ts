// @vitest-environment node
/**
 * `generarPdfComprobante`, `generarQr` y `descargarLogo` mirados por el
 * contenido del PDF (SPEC-COMP-002: D3, §5.4, R10 y los escenarios
 * "Descargar el PDF A4" y "El PDF muestra lo emitido"). Complementa a
 * `generarPdf.test.ts` (que verifica el formato y R10 por URL) sin repetirlo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QRCode from "qrcode";
import sharp from "sharp";
import { cantidadDeImagenes, textoDelPdf } from "@/test/pdfTexto";
import { armarUrlQrArca } from "../qrArca";
import { descargarLogo, generarPdfComprobante, generarQr } from "./generarPdf";
import { ARCA_DE_PRUEBA, representacionDePrueba } from "./representacionDePrueba";

// El PDF se arma solo con la representación: si algo importara la base, este mock rompe el test
vi.mock("@/DB/prisma", () => {
  throw new Error("generar el PDF no debe tocar la base de datos");
});

const SUPABASE = "https://proyecto.supabase.co";
const LOGO = `${SUPABASE}/storage/v1/object/public/logos/tenant-1-logo.webp`;
const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

const fetchOriginal = globalThis.fetch;

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  globalThis.fetch = fetchOriginal;
});

function simularFetch(respuesta: Response | Error): ReturnType<typeof vi.fn> {
  const mock = vi.fn();
  if (respuesta instanceof Error) mock.mockRejectedValue(respuesta);
  else mock.mockResolvedValue(respuesta);
  globalThis.fetch = mock as unknown as typeof fetch;
  return mock;
}

async function imagen(formato: "png" | "jpeg" | "webp" | "gif", ancho = 8): Promise<Buffer> {
  const base = sharp({ create: { width: ancho, height: ancho, channels: 3, background: "#3366ff" } });
  return base[formato]().toBuffer();
}

describe("generarPdfComprobante — contenido y datos de la foto", () => {
  it("escenario 'Descargar el PDF A4': letra, número de ARCA, emisor, receptor, renglones, totales, CAE y QR", async () => {
    const pdf = await generarPdfComprobante(
      representacionDePrueba({
        letra: "A",
        codigoArca: 1,
        puntoVenta: 1,
        numero: 123,
        numeroCompleto: "0001-00000123",
        datos: {
          ...representacionDePrueba().datos,
          receptor: {
            nombre: "María",
            apellido: "González",
            documento: "20123456789",
            tipoDocumento: "CUIT",
            condicionIva: "IVA Responsable Inscripto",
            domicilio: "Belgrano 456",
          },
        },
        totales: { subtotal: 1000, descuento: 0, total: 1210, netoGravado: 1000, iva: [{ alicuota: 21, base: 1000, importe: 210 }] },
        arca: ARCA_DE_PRUEBA,
      }),
    );
    const texto = textoDelPdf(pdf);
    expect(texto).toContain("Cód. 001");
    expect(texto).toContain("Pto. de Venta: 0001");
    expect(texto).toContain("Comp. Nro: 00000123");
    expect(texto).toContain("Pérez Muñoz S.R.L.");
    expect(texto).toContain("González");
    expect(texto).toContain("P-001 Artículo de prueba 1");
    expect(texto).toContain("Neto gravado $ 1.000,00");
    expect(texto).toContain("IVA 21% $ 210,00");
    expect(texto).toContain("Total $ 1.210,00");
    expect(texto).toContain("CAE Nº: 75481234567890");
    expect(cantidadDeImagenes(pdf)).toBe(1);
  });

  it("escenario 'El PDF muestra lo emitido': el cliente sale de la foto y no lee la base", async () => {
    // El mock de "@/DB/prisma" de este archivo rompe si el PDF intenta consultar el cliente actual
    const pdf = await generarPdfComprobante(
      representacionDePrueba({
        datos: {
          ...representacionDePrueba().datos,
          origen: "EMISION",
          receptor: {
            nombre: "María",
            apellido: "González",
            documento: "30111222",
            tipoDocumento: "DNI",
            condicionIva: "Consumidor Final",
            domicilio: null,
          },
        },
      }),
    );
    const texto = textoDelPdf(pdf);
    expect(texto).toContain("González");
    expect(texto).toContain("María");
    expect(texto).not.toContain("Pérez María");
    expect(texto).not.toMatch(/María Pérez/);
  });

  it("el emisor sale de la foto aunque el comercio haya cambiado después", async () => {
    const base = representacionDePrueba();
    const pdf = await generarPdfComprobante(
      representacionDePrueba({
        datos: { ...base.datos, emisor: { ...base.datos.emisor, razonSocial: "Razón Social de la Emisión S.A." } },
      }),
    );
    expect(textoDelPdf(pdf)).toContain("Razón Social de la Emisión S.A.");
  });

  it("el QR se arma con la URL de ARCA de la representación (la fecha de emisión, no la del día)", async () => {
    const espiaQr = vi.spyOn(QRCode, "toBuffer");
    const urlQr = armarUrlQrArca({
      cuit: "30-71234567-8",
      puntoVenta: 1,
      cbteNro: 123,
      tipoCbte: 6,
      importe: 1210,
      moneda: "PES",
      cae: "75481234567890",
      // 1/12 a las 22:30 en Argentina (01:30 UTC del 2/12): emitida el 1, no el 2 ni hoy
      fechaEmision: new Date("2026-12-02T01:30:00.000Z"),
    });
    const pdf = await generarPdfComprobante(
      representacionDePrueba({ fecha: "2026-12-01", arca: { ...ARCA_DE_PRUEBA, urlQr } }),
    );
    expect(espiaQr).toHaveBeenCalledTimes(1);
    expect(espiaQr.mock.calls[0][0]).toBe(urlQr);
    const cargado = JSON.parse(Buffer.from(new URL(urlQr).searchParams.get("p")!, "base64").toString());
    expect(cargado.fecha).toBe("2026-12-01");
    expect(textoDelPdf(pdf)).toContain("Fecha de emisión: 01/12/2026");
  });

  it("sin CAE no arma ningún QR", async () => {
    const espiaQr = vi.spyOn(QRCode, "toBuffer");
    const pdf = await generarPdfComprobante(
      representacionDePrueba({ arca: null, leyendaNoValida: "Comprobante no válido como factura" }),
    );
    expect(espiaQr).not.toHaveBeenCalled();
    expect(cantidadDeImagenes(pdf)).toBe(0);
    expect(textoDelPdf(pdf)).not.toContain("CAE");
  });

  it("si el QR falla, el PDF sale igual con el CAE y sin QR", async () => {
    vi.spyOn(QRCode, "toBuffer").mockRejectedValue(new Error("qr roto") as never);
    const pdf = await generarPdfComprobante(representacionDePrueba({ arca: ARCA_DE_PRUEBA }));
    expect(cantidadDeImagenes(pdf)).toBe(0);
    expect(textoDelPdf(pdf)).toContain("CAE Nº: 75481234567890");
  });
});

describe("generarPdfComprobante — logo (D3 y R10)", () => {
  it("con el logo disponible dibuja una imagen y el contenido sigue completo", async () => {
    simularFetch(new Response(new Uint8Array(await imagen("png"))));
    const pdf = await generarPdfComprobante(representacionDePrueba({ logo: LOGO }));
    expect(cantidadDeImagenes(pdf)).toBe(1);
    expect(textoDelPdf(pdf)).toContain("Pérez Muñoz S.R.L.");
  });

  it("un logo WebP (el que guarda el comercio) se convierte y se dibuja", async () => {
    simularFetch(new Response(new Uint8Array(await imagen("webp"))));
    const pdf = await generarPdfComprobante(representacionDePrueba({ logo: LOGO }));
    expect(cantidadDeImagenes(pdf)).toBe(1);
  });

  it("si el logo no responde, el PDF sale sin logo y con todo lo demás", async () => {
    simularFetch(new Error("sin red"));
    const pdf = await generarPdfComprobante(representacionDePrueba({ logo: LOGO }));
    expect(cantidadDeImagenes(pdf)).toBe(0);
    expect(textoDelPdf(pdf)).toContain("Total $ 1.210,00");
  });

  it("R10: una URL de otro sitio no se pide y el PDF sale sin logo", async () => {
    const pedido = simularFetch(new Response(new Uint8Array(await imagen("png"))));
    for (const url of [
      "https://evil.example.com/logo.png",
      "http://169.254.169.254/latest/meta-data/",
      "https://proyecto.supabase.co/storage/v1/object/public/otro/logo.png",
    ]) {
      const pdf = await generarPdfComprobante(representacionDePrueba({ logo: url }));
      expect(cantidadDeImagenes(pdf)).toBe(0);
      expect(textoDelPdf(pdf)).toContain("Pérez Muñoz S.R.L.");
    }
    expect(pedido).not.toHaveBeenCalled();
  });

  it("sin logo en la representación no pide nada", async () => {
    const pedido = simularFetch(new Response("x"));
    await generarPdfComprobante(representacionDePrueba({ logo: null }));
    expect(pedido).not.toHaveBeenCalled();
  });
});

describe("descargarLogo — formatos y límites (R10)", () => {
  it("un JPG pasa tal cual", async () => {
    const jpg = await imagen("jpeg");
    simularFetch(new Response(new Uint8Array(jpg)));
    const logo = await descargarLogo(LOGO);
    expect(logo?.format).toBe("jpg");
    expect(logo?.data.equals(jpg)).toBe(true);
  });

  it("un WebP se pasa a PNG", async () => {
    simularFetch(new Response(new Uint8Array(await imagen("webp"))));
    const logo = await descargarLogo(LOGO);
    expect(logo?.format).toBe("png");
    expect(logo?.data.subarray(0, 4).equals(FIRMA_PNG)).toBe(true);
  });

  it("un GIF también se pasa a PNG", async () => {
    simularFetch(new Response(new Uint8Array(await imagen("gif"))));
    const logo = await descargarLogo(LOGO);
    expect(logo?.format).toBe("png");
  });

  it("un logo grande se achica a 400 px de ancho; uno chico no se agranda", async () => {
    simularFetch(new Response(new Uint8Array(await imagen("webp", 1200))));
    const grande = await descargarLogo(LOGO);
    expect((await sharp(grande!.data).metadata()).width).toBe(400);

    simularFetch(new Response(new Uint8Array(await imagen("webp", 50))));
    const chico = await descargarLogo(LOGO);
    expect((await sharp(chico!.data).metadata()).width).toBe(50);
  });

  it("bytes que no son una imagen (aunque parezcan un WebP) dan null", async () => {
    simularFetch(new Response(new Uint8Array(Buffer.from("RIFF0000WEBPbasura que no decodifica"))));
    expect(await descargarLogo(LOGO)).toBeNull();
  });

  it("una respuesta vacía da null", async () => {
    simularFetch(new Response(new Uint8Array(0)));
    expect(await descargarLogo(LOGO)).toBeNull();
  });

  it("más de 2 MB: lo anuncia el encabezado content-length", async () => {
    simularFetch(
      new Response(new Uint8Array(await imagen("png")), { headers: { "content-length": String(2 * 1024 * 1024 + 1) } }),
    );
    expect(await descargarLogo(LOGO)).toBeNull();
  });

  it("más de 2 MB: aunque el encabezado no lo diga", async () => {
    const enorme = Buffer.concat([FIRMA_PNG, Buffer.alloc(2 * 1024 * 1024)]);
    simularFetch(new Response(new Uint8Array(enorme)));
    expect(await descargarLogo(LOGO)).toBeNull();
  });

  it("justo 2 MB todavía se acepta", async () => {
    const justo = Buffer.concat([FIRMA_PNG, Buffer.alloc(2 * 1024 * 1024 - FIRMA_PNG.length)]);
    simularFetch(new Response(new Uint8Array(justo)));
    const logo = await descargarLogo(LOGO);
    expect(logo?.format).toBe("png");
  });

  it("una respuesta de error (500) da null", async () => {
    simularFetch(new Response("error", { status: 500 }));
    expect(await descargarLogo(LOGO)).toBeNull();
  });

  it("pide la URL con un tiempo máximo (señal de aborto) y sin seguir redirecciones", async () => {
    const pedido = simularFetch(new Response(new Uint8Array(await imagen("png"))));
    await descargarLogo(LOGO);
    const [url, opciones] = pedido.mock.calls[0];
    expect(url).toBe(LOGO);
    expect(opciones.signal).toBeInstanceOf(AbortSignal);
    expect(opciones.redirect).toBe("error");
  });
});

describe("generarQr", () => {
  it("sin URL devuelve null", async () => {
    expect(await generarQr(null)).toBeNull();
    expect(await generarQr(undefined)).toBeNull();
    expect(await generarQr("")).toBeNull();
  });

  it("con una URL devuelve un PNG cuadrado", async () => {
    const qr = await generarQr(ARCA_DE_PRUEBA.urlQr);
    expect(qr?.format).toBe("png");
    expect(qr?.data.subarray(0, 4).equals(FIRMA_PNG)).toBe(true);
    const { width, height } = await sharp(qr!.data).metadata();
    expect(width).toBe(height);
    expect(width).toBeGreaterThanOrEqual(200);
  });

  it("es determinístico y distinto para otro contenido", async () => {
    const a1 = await generarQr("https://www.afip.gob.ar/fe/qr/?p=AAAA");
    const a2 = await generarQr("https://www.afip.gob.ar/fe/qr/?p=AAAA");
    const b = await generarQr("https://www.afip.gob.ar/fe/qr/?p=BBBB");
    expect(a1!.data.equals(a2!.data)).toBe(true);
    expect(a1!.data.equals(b!.data)).toBe(false);
  });

  it("un contenido que no entra en un QR devuelve null en vez de romper", async () => {
    expect(await generarQr("x".repeat(10_000))).toBeNull();
  });
});
