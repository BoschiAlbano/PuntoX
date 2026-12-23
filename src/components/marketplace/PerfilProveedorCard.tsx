"use client";

/**
 * Perfil público de un proveedor: lo único que la tienda ve de él
 * (SPEC-PROV-003, D6, D10). Logo, razón social, fantasía, localidad y descripción.
 */
import { MapPin, Store } from "lucide-react";
import type { PerfilProveedorDto } from "@/hooks/useMarketplace";
import { nombreProveedor } from "./presentacion";

export function LogoProveedor({
  logo,
  nombre,
  className = "h-14 w-14",
}: {
  logo: string | null | undefined;
  nombre: string;
  className?: string;
}) {
  return (
    <div
      className={`${className} shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white flex items-center justify-center`}
    >
      {logo ? (
        // La URL es de Supabase Storage: un <img> común alcanza
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt={`Logo de ${nombre}`} className="h-full w-full object-contain p-1" />
      ) : (
        <Store size={22} className="text-slate-300" aria-hidden />
      )}
    </div>
  );
}

export function PerfilProveedorCard({ proveedor }: { proveedor: PerfilProveedorDto }) {
  const nombre = nombreProveedor(proveedor);
  const mostrarRazon = proveedor.nombreFantasia?.trim() && proveedor.razonSocial !== nombre;

  return (
    <div className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-4">
      <LogoProveedor logo={proveedor.logo} nombre={nombre} className="h-16 w-16" />
      <div className="min-w-0 flex-1">
        <h3 className="text-base font-extrabold text-slate-800 break-words">{nombre}</h3>
        {mostrarRazon && (
          <p className="text-xs text-slate-500 break-words">{proveedor.razonSocial}</p>
        )}
        {proveedor.localidad && (
          <p className="mt-1 flex items-center gap-1 text-xs font-medium text-slate-500">
            <MapPin size={12} aria-hidden />
            {proveedor.localidad}
          </p>
        )}
        {proveedor.descripcion && (
          <p className="mt-2 text-sm text-slate-600 whitespace-pre-line break-words">
            {proveedor.descripcion}
          </p>
        )}
      </div>
    </div>
  );
}
