"use client";

/**
 * Productos públicos de un proveedor para una tienda que todavía no es su cliente (SPEC-PROV-011,
 * D11). Salen del catálogo general filtrado por proveedor: la visibilidad (R1, `PUBLICA`, categoría
 * válida) y los precios (D7) los decide el servidor. Acá no se arma ni se completa ningún dato.
 */
import { useState } from "react";
import { Button, Pagination, Skeleton } from "@heroui/react";
import { PackageSearch } from "lucide-react";
import { TarjetaProductoPublico } from "./TarjetaProductoPublico";
import { useCatalogoGeneral, type ItemGeneralNoClienteDto } from "./useCatalogoGeneral";
import { AvisoError, EstadoVacio } from "./estados";

interface Props {
  proveedorId: number;
  /** Abre la solicitud; `null` si ya hay una pendiente u otro vínculo que no deja pedirla. */
  onSolicitar: (() => void) | null;
}

export function ProductosPublicosProveedor({ proveedorId, onSolicitar }: Props) {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = useCatalogoGeneral({ proveedorId, page });

  // Solo los de este proveedor y sin vínculo: la consulta conserva la respuesta anterior al cambiar
  const items = (data?.data ?? []).filter(
    (i): i is ItemGeneralNoClienteDto => i.relacion === "NO_CLIENTE" && i.proveedor.id === proveedorId,
  );
  const totalPages = data?.pagination.totalPages ?? 0;

  return (
    <section aria-labelledby="productos-publicos" className="flex flex-col gap-3">
      <h3 id="productos-publicos" className="text-sm font-extrabold text-slate-800">
        Productos públicos
      </h3>

      {isLoading && (
        <div
          data-testid="productos-publicos-cargando"
          aria-busy="true"
          className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4"
        >
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-72 rounded-2xl" />
          ))}
        </div>
      )}

      {isError && <AvisoError onReintentar={() => void refetch()}>{error.message}</AvisoError>}

      {data && !isError && items.length === 0 && (
        <EstadoVacio icono={PackageSearch}>Este proveedor todavía no tiene productos públicos</EstadoVacio>
      )}

      {items.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {items.map((item) => (
              <TarjetaProductoPublico key={item.publicacionId} item={item} onSolicitar={onSolicitar} />
            ))}
          </div>
          {totalPages > 1 && (
            <div className="flex justify-center">
              <Pagination
                showControls
                page={page}
                total={totalPages}
                onChange={setPage}
                aria-label="Páginas de productos públicos"
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
