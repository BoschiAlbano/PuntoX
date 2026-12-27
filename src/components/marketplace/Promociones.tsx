"use client";

/** Promociones vigentes de los proveedores de la tienda (SPEC-PROV-013, D12); primero la que termina antes. */
import { useState } from "react";
import Link from "next/link";
import { Button, Pagination, Skeleton } from "@heroui/react";
import { BadgePercent } from "lucide-react";
import { usePromocionesTienda } from "@/hooks/useMarketplace";
import { AvisoError, EstadoVacio } from "./estados";
import { TarjetaPromocion } from "./TarjetaPromocion";

const POR_PAGINA = 12;
const GRILLA = "grid gap-3 sm:grid-cols-2 xl:grid-cols-3";

export default function Promociones() {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = usePromocionesTienda({ page, limit: POR_PAGINA });

  const promociones = data?.data ?? [];
  const totalPages = data?.pagination.totalPages ?? 0;
  // Si terminó alguna, la última página puede dejar de existir
  if (totalPages > 0 && page > totalPages) setPage(totalPages);

  return (
    <div className="flex w-full flex-1 flex-col gap-4">
      {isError && <AvisoError onReintentar={() => void refetch()}>{error.message}</AvisoError>}

      {isLoading && (
        <div data-testid="promociones-cargando" aria-busy="true" className={GRILLA}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-72 rounded-2xl" />
          ))}
        </div>
      )}

      {data && !isError && promociones.length === 0 && (
        <EstadoVacio
          icono={BadgePercent}
          accion={
            <Button as={Link} href="/compras/marketplace/productos" color="primary">
              Ver todos los productos
            </Button>
          }
        >
          Tus proveedores no tienen promociones vigentes para vos en este momento.
        </EstadoVacio>
      )}

      {promociones.length > 0 && (
        <>
          <ul aria-label="Promociones" className={GRILLA}>
            {promociones.map((p) => (
              <li key={p.id}>
                <TarjetaPromocion promocion={p} />
              </li>
            ))}
          </ul>
          {totalPages > 1 && (
            <div className="flex justify-center">
              <Pagination
                showControls
                page={page}
                total={totalPages}
                onChange={setPage}
                aria-label="Páginas de promociones"
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
