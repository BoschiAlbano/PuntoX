/**
 * Genera el PDF A4 de un comprobante (SPEC-COMP-002, D3) a partir de su
 * representación. Solo usa los datos de la representación: el logo se baja con
 * un tiempo máximo y el QR se arma con la URL de ARCA que ya trae.
 * Si el logo o el QR fallan, el PDF sale igual, sin ellos.
 */
import { createElement, type ReactElement } from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import QRCode from "qrcode";
import type { RepresentacionComprobante } from "../representacion";
import { FacturaA4, type ImagenPdf } from "./FacturaA4";

/** Tiempo máximo para bajar el logo. */
export const TIEMPO_MAXIMO_LOGO_MS = 3000;
/** Tamaño máximo del logo que se acepta (2 MB). */
const TAMANIO_MAXIMO_LOGO = 2 * 1024 * 1024;
/** Ancho máximo del logo en el PDF (px): sobra para imprimir a 120 pt. */
const ANCHO_MAXIMO_LOGO = 400;

const FIRMA_PNG = [0x89, 0x50, 0x4e, 0x47];
const FIRMA_JPG = [0xff, 0xd8, 0xff];

function empiezaCon(data: Buffer, firma: number[]): boolean {
  return firma.every((byte, i) => data[i] === byte);
}

/** Ruta pública del bucket de logos en el Storage de Supabase (R10). */
const RUTA_LOGOS = "/storage/v1/object/public/logos/";

/**
 * R10: solo https, del host exacto del Supabase del proyecto
 * (`NEXT_PUBLIC_SUPABASE_URL`) y del bucket público `logos`. El logo lo carga el
 * comercio; sin esta regla el servidor pediría cualquier URL. Sin la variable
 * de entorno no se descarga nada.
 */
function urlLogoPermitida(url: string): boolean {
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabase) return false;
  try {
    const u = new URL(url);
    const permitido = new URL(supabase);
    if (u.protocol !== "https:" || u.host !== permitido.host) return false;
    if (u.username || u.password) return false;
    if (!u.pathname.startsWith(RUTA_LOGOS)) return false;
    // Sin subir de carpeta, ni escrito ni codificado
    let decodificada = u.pathname;
    try {
      decodificada = decodeURIComponent(u.pathname);
    } catch {
      return false;
    }
    return !decodificada.split("/").includes("..") && !url.includes("..");
  } catch {
    return false;
  }
}

/**
 * Baja el logo (máximo `TIEMPO_MAXIMO_LOGO_MS`) y lo deja en PNG o JPG, que son
 * los formatos del PDF. Un WebP (el que guarda el comercio) se pasa a PNG con
 * `sharp`. Devuelve null ante cualquier problema: el PDF sale sin logo.
 */
export async function descargarLogo(url: string | null): Promise<ImagenPdf | null> {
  if (!url || !urlLogoPermitida(url)) return null;

  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), TIEMPO_MAXIMO_LOGO_MS);
  try {
    const respuesta = await fetch(url, { signal: controlador.signal, redirect: "error" });
    if (!respuesta.ok) return null;
    const largo = Number(respuesta.headers.get("content-length") ?? 0);
    if (largo > TAMANIO_MAXIMO_LOGO) return null;

    // El tiempo máximo cubre también la descarga del cuerpo
    const original = Buffer.from(await respuesta.arrayBuffer());
    if (original.length === 0 || original.length > TAMANIO_MAXIMO_LOGO) return null;

    if (empiezaCon(original, FIRMA_PNG)) return { data: original, format: "png" };
    if (empiezaCon(original, FIRMA_JPG)) return { data: original, format: "jpg" };

    // WebP, GIF, etc.: se pasa a PNG (sharp se importa recién acá, como en imageOptimizer)
    const sharp = (await import("sharp")).default;
    const png = await sharp(original)
      .resize({ width: ANCHO_MAXIMO_LOGO, withoutEnlargement: true })
      .png()
      .toBuffer();
    return { data: png, format: "png" };
  } catch {
    return null;
  } finally {
    clearTimeout(temporizador);
  }
}

/** El QR de ARCA como PNG; sin URL (o si falla) devuelve null. */
export async function generarQr(url: string | null | undefined): Promise<ImagenPdf | null> {
  if (!url) return null;
  try {
    const data = await QRCode.toBuffer(url, { type: "png", errorCorrectionLevel: "M", margin: 1, width: 360 });
    return { data, format: "png" };
  } catch {
    return null;
  }
}

/** Genera el PDF A4 del comprobante. */
export async function generarPdfComprobante(
  representacion: RepresentacionComprobante,
): Promise<Buffer> {
  const [logo, qr] = await Promise.all([
    descargarLogo(representacion.logo),
    generarQr(representacion.arca?.urlQr),
  ]);

  const documento = createElement(FacturaA4, { representacion, logo, qr }) as unknown as ReactElement<DocumentProps>;
  return renderToBuffer(documento);
}
