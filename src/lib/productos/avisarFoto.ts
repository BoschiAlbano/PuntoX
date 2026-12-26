import { addToast } from "@heroui/react";

/** Muestra el `avisoFoto` de `POST`/`PATCH /api/productos`: se guardó el artículo, pero no su foto. */
export function avisarSiFaltoLaFoto(respuesta: { avisoFoto?: string } | null | undefined): void {
  if (!respuesta?.avisoFoto) return;
  addToast({
    title: "Se guardó sin la foto",
    description: respuesta.avisoFoto,
    color: "warning",
    timeout: 8000,
  });
}
