"use client";

/** Elegir una foto y achicarla antes de mandarla; también recibe la firma en pantalla. */
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { achicarImagen } from "@/lib/utils/achicarImagen";

export function useFoto() {
  const [foto, setFoto] = useState<File | null>(null);
  const [preparando, setPreparando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const vista = useMemo(() => (foto ? URL.createObjectURL(foto) : null), [foto]);
  useEffect(() => () => void (vista && URL.revokeObjectURL(vista)), [vista]);

  const elegir = async (e: ChangeEvent<HTMLInputElement>) => {
    const elegida = e.target.files?.[0];
    // Así se puede volver a elegir la misma
    e.target.value = "";
    if (!elegida) return;
    setError(null);
    setPreparando(true);
    try {
      setFoto(await achicarImagen(elegida));
    } catch {
      setError("No se pudo leer la foto. Probá con otra");
    } finally {
      setPreparando(false);
    }
  };
  return { foto, vista, preparando, error, elegir, usar: setFoto, quitar: () => setFoto(null) };
}
