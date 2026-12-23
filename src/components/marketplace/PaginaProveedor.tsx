"use client";

/**
 * Página de un proveedor para la tienda (SPEC-PROV-004, §5.4, D10, Q4, Q6): perfil,
 * estado del vínculo y su catálogo. Si el proveedor no está disponible, solo el aviso.
 * SPEC-PROV-007 (D14): "Reparte en tu zona: martes y viernes · Corte 18 h" junto a sus datos.
 */
import Link from "next/link";
import { Button, Chip, Skeleton } from "@heroui/react";
import { AlertTriangle, ArrowLeft, MapPin, Truck } from "lucide-react";
import { usePerfilProveedorMarketplace } from "@/hooks/useMarketplace";
import Catalogo from "./Catalogo";
import { LogoProveedor } from "./PerfilProveedorCard";
import { colorEstado, textoEstado } from "./presentacion";

const URL_MIS_PROVEEDORES = "/compras/marketplace/proveedores";

function VolverAMisProveedores() {
  return (
    <Button
      as={Link}
      href={URL_MIS_PROVEEDORES}
      variant="light"
      size="sm"
      className="self-start"
      startContent={<ArrowLeft size={14} aria-hidden />}
    >
      Volver a Mis proveedores
    </Button>
  );
}

export default function PaginaProveedor({ id }: { id: number }) {
  const { data, isLoading, isError, error } = usePerfilProveedorMarketplace(id);

  if (isLoading) {
    return (
      <div data-testid="proveedor-cargando" aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  const noEncontrado =
    !Number.isInteger(id) || (isError && (error as { status?: number })?.status === 404);
  if (noEncontrado) {
    return (
      <div className="flex flex-col items-start gap-3">
        <VolverAMisProveedores />
        <p className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          No encontramos a este proveedor.{" "}
          <Link href={URL_MIS_PROVEEDORES} className="font-bold text-[#0066FF] underline">
            Mis proveedores
          </Link>
        </p>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="flex flex-col items-start gap-3">
        <VolverAMisProveedores />
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>{error instanceof Error ? error.message : "No se pudo cargar el proveedor"}</span>
        </div>
      </div>
    );
  }

  const suspendido = data.estadoVinculo === "SUSPENDIDO";
  const perfil = data.perfil;

  return (
    <div className="flex flex-col gap-4">
      <VolverAMisProveedores />

      <section className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-4">
        <LogoProveedor logo={perfil?.logo} nombre={data.nombre} className="h-16 w-16" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words text-lg font-extrabold text-slate-800">{data.nombre}</h2>
            <Chip size="sm" variant="flat" color={colorEstado(data.estadoVinculo)}>
              {textoEstado(data.estadoVinculo, suspendido ? data.motivoEstado : null)}
            </Chip>
          </div>
          {perfil?.localidad && (
            <p className="mt-1 flex items-center gap-1 text-xs font-medium text-slate-500">
              <MapPin size={12} aria-hidden />
              {perfil.localidad}
            </p>
          )}
          {data.repartoEnTuZona && (
            <p
              data-testid="reparto-en-tu-zona"
              className="mt-1 flex items-center gap-1 text-xs font-medium text-slate-600"
            >
              <Truck size={12} aria-hidden />
              {data.repartoEnTuZona}
            </p>
          )}
          {perfil?.descripcion && (
            <p className="mt-2 whitespace-pre-line break-words text-sm text-slate-600">
              {perfil.descripcion}
            </p>
          )}
        </div>
      </section>

      {suspendido && (
        <p
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800"
        >
          Podés ver el catálogo y pedir: tus pedidos van a revisión del proveedor antes de reservar.
        </p>
      )}

      {data.disponible ? (
        <Catalogo proveedorFijo={id} />
      ) : (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-600">
          El proveedor no está disponible por ahora
        </p>
      )}
    </div>
  );
}
