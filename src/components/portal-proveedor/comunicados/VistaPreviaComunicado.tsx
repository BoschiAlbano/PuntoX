"use client";

/** El comunicado como lo lee la tienda. Lo usan la revisión antes de enviar y el detalle de la tabla. */
import Image from "next/image";
import { Chip } from "@heroui/react";
import { TEXTO_TIPO, type ArticuloEnlazado, type TipoComunicado } from "./tipos";

interface Props {
  tipo: TipoComunicado;
  titulo: string;
  mensaje: string;
  imagenUrl: string | null;
  articulos: ArticuloEnlazado[];
}

export function VistaPreviaComunicado({ tipo, titulo, mensaje, imagenUrl, articulos }: Props) {
  return (
    <article aria-label="Vista previa" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      {imagenUrl && (
        <div className="relative h-44 w-full bg-slate-50">
          <Image src={imagenUrl} alt="Imagen del comunicado" fill unoptimized className="object-contain" />
        </div>
      )}
      <div className="flex flex-col items-start gap-2 p-4">
        <Chip size="sm" variant="flat" color="primary">
          {TEXTO_TIPO[tipo]}
        </Chip>
        <h3 className="w-full break-words text-base font-bold text-slate-900">{titulo}</h3>
        <p className="w-full whitespace-pre-wrap break-words text-sm text-slate-600">{mensaje}</p>
        {articulos.length > 0 && (
          <ul aria-label="Artículos del comunicado" className="flex flex-wrap gap-1.5">
            {articulos.map((a) => (
              <li key={a.id} className="rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-700">
                {a.descripcion}
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}
