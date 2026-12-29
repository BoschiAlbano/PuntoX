/**
 * Achica una foto en el navegador antes de subirla: las del teléfono pesan más de lo que acepta
 * el servidor (SPEC-CALLE-002, corrección 10).
 */

/** Medida que entra en `maximo` por lado sin deformarse; nunca agranda. */
export function medidaAchicada(ancho: number, alto: number, maximo: number) {
  const escala = Math.min(1, maximo / Math.max(ancho, alto));
  return {
    ancho: Math.max(1, Math.round(ancho * escala)),
    alto: Math.max(1, Math.round(alto * escala)),
  };
}

/** Devuelve la foto en JPG de hasta 1600 px. Lanza si el navegador no puede leerla. */
export async function achicarImagen(foto: File, maximo = 1600): Promise<File> {
  const imagen = await createImageBitmap(foto, { imageOrientation: "from-image" });
  try {
    const { ancho, alto } = medidaAchicada(imagen.width, imagen.height, maximo);
    const lienzo = document.createElement("canvas");
    lienzo.width = ancho;
    lienzo.height = alto;
    const dibujo = lienzo.getContext("2d");
    if (!dibujo) throw new Error("Sin lienzo");
    // Un PNG transparente quedaría negro en JPG
    dibujo.fillStyle = "#fff";
    dibujo.fillRect(0, 0, ancho, alto);
    dibujo.drawImage(imagen, 0, 0, ancho, alto);
    const blob = await new Promise<Blob | null>((listo) => lienzo.toBlob(listo, "image/jpeg", 0.8));
    if (!blob) throw new Error("No se pudo convertir");
    return new File([blob], "visita.jpg", { type: "image/jpeg" });
  } finally {
    imagen.close();
  }
}
