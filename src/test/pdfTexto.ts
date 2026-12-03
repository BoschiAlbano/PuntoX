/**
 * Ayuda de tests: saca el texto de un PDF generado por `@react-pdf/renderer`
 * sin sumar dependencias.
 *
 * Cómo funciona: cada página tiene un flujo de contenido comprimido con Flate
 * (`node:zlib` lo descomprime). Con la fuente estándar Helvetica el texto sale
 * como arreglos `[<hex> kern <hex> ...] TJ`, un arreglo por tramo de texto, con
 * la codificación WinAnsi (Windows-1252). Solo sirve para PDFs de este proyecto
 * (fuentes estándar, sin subconjuntos): no es un lector de PDF general.
 */
import { inflateSync } from "node:zlib";

/** Los caracteres que WinAnsi ubica entre 0x80 y 0x9F (el resto coincide con Latin-1). */
const WIN_ANSI_ALTO: Record<number, string> = {
  0x80: "€", 0x82: "‚", 0x83: "ƒ", 0x84: "„", 0x85: "…", 0x86: "†", 0x87: "‡",
  0x88: "ˆ", 0x89: "‰", 0x8a: "Š", 0x8b: "‹", 0x8c: "Œ", 0x8e: "Ž", 0x91: "‘",
  0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0x98: "˜",
  0x99: "™", 0x9a: "š", 0x9b: "›", 0x9c: "œ", 0x9e: "ž", 0x9f: "Ÿ",
};

function decodificarWinAnsi(hex: string): string {
  let texto = "";
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const byte = parseInt(hex.slice(i, i + 2), 16);
    texto += WIN_ANSI_ALTO[byte] ?? String.fromCharCode(byte);
  }
  return texto;
}

/** Los tramos de texto de un flujo de contenido, en orden de dibujo. */
function tramosDeFlujo(flujo: string): string[] {
  const tramos: string[] = [];
  // `[<41> 40 <42>] TJ` (con kerning) o `<41> Tj`
  const re = /\[((?:\s*<[0-9a-fA-F]*>\s*-?[\d.]*)+)\]\s*TJ|<([0-9a-fA-F]*)>\s*Tj/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(flujo))) {
    if (m[1] !== undefined) {
      const piezas = [...m[1].matchAll(/<([0-9a-fA-F]*)>/g)].map((p) => decodificarWinAnsi(p[1]));
      tramos.push(piezas.join(""));
    } else {
      tramos.push(decodificarWinAnsi(m[2]));
    }
  }
  return tramos;
}

/** Cuerpo (entre `N 0 obj` y `endobj`) de cada objeto del PDF, por número. */
function objetosDelPdf(pdf: Buffer): Map<number, { inicio: number; fin: number; texto: string }> {
  const bin = pdf.toString("latin1");
  const objetos = new Map<number, { inicio: number; fin: number; texto: string }>();
  const re = /(?:^|\n)(\d+) 0 obj\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(bin))) {
    const inicio = m.index + m[0].length;
    const fin = bin.indexOf("endobj", inicio);
    if (fin === -1) continue;
    objetos.set(Number(m[1]), { inicio, fin, texto: bin.slice(inicio, fin) });
  }
  return objetos;
}

/** Contenido (ya descomprimido, si hacía falta) del flujo de un objeto. */
function flujoDeObjeto(pdf: Buffer, objeto: { inicio: number; fin: number; texto: string }): string {
  const marca = objeto.texto.match(/stream\r?\n/);
  if (!marca || marca.index === undefined) return "";
  const desde = objeto.inicio + marca.index + marca[0].length;
  const hasta = pdf.toString("latin1").indexOf("endstream", desde);
  const bytes = pdf.subarray(desde, hasta === -1 ? objeto.fin : hasta);
  if (/\/FlateDecode/.test(objeto.texto)) return inflateSync(bytes).toString("latin1");
  return bytes.toString("latin1");
}

/**
 * Tramos de texto de cada página, en el orden en que se dibujan. Una página
 * sin texto da un arreglo vacío. Un `<Text>` con varios hijos (por ejemplo
 * `Cód. {codigo}`) se dibuja como varios tramos.
 */
export function tramosPorPagina(pdf: Buffer): string[][] {
  const objetos = objetosDelPdf(pdf);

  // Orden de las páginas: el arreglo /Kids del nodo /Pages
  const nodoPaginas = [...objetos.values()].find((o) => /\/Type \/Pages\b/.test(o.texto));
  const kids = nodoPaginas?.texto.match(/\/Kids\s*\[([^\]]*)\]/)?.[1] ?? "";
  const numerosPagina = [...kids.matchAll(/(\d+) 0 R/g)].map((k) => Number(k[1]));

  return numerosPagina.map((numero) => {
    const pagina = objetos.get(numero);
    const contenidos = pagina?.texto.match(/\/Contents\s*(\[[^\]]*\]|\d+ 0 R)/)?.[1] ?? "";
    const tramos: string[] = [];
    for (const ref of contenidos.matchAll(/(\d+) 0 R/g)) {
      const objeto = objetos.get(Number(ref[1]));
      if (objeto) tramos.push(...tramosDeFlujo(flujoDeObjeto(pdf, objeto)));
    }
    return tramos;
  });
}

/**
 * Texto de cada página: los tramos unidos con un espacio, sin espacios repetidos
 * y con los dos puntos pegados a la etiqueta ("Cliente: Fulano"; el PDF dibuja
 * la etiqueta y su ":" como tramos aparte).
 */
export function textoPorPagina(pdf: Buffer): string[] {
  return tramosPorPagina(pdf).map((tramos) =>
    tramos.join(" ").replace(/\s+/g, " ").replace(/ :/g, ":").trim(),
  );
}

/** Todo el texto del PDF, páginas unidas con un salto de línea. */
export function textoDelPdf(pdf: Buffer): string {
  return textoPorPagina(pdf).join("\n");
}

/** Cantidad de imágenes (logo, QR) que lleva el PDF. */
export function cantidadDeImagenes(pdf: Buffer): number {
  // El canal alfa de un PNG viaja en una imagen aparte (/SMask), que no se cuenta
  const imagenes = [...objetosDelPdf(pdf).entries()].filter(([, o]) => /\/Subtype \/Image\b/.test(o.texto));
  const mascaras = new Set(
    imagenes.flatMap(([, o]) => [...o.texto.matchAll(/\/SMask (\d+) 0 R/g)].map((m) => Number(m[1]))),
  );
  return imagenes.filter(([numero]) => !mascaras.has(numero)).length;
}
