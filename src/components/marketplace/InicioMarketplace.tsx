"use client";

/**
 * Inicio del Marketplace de la tienda (SPEC-PROV-011, D13): buscador en todo el Marketplace, el
 * acceso al directorio con hasta 8 proveedores que reparten en la zona, y el catálogo de sus
 * proveedores (`Catalogo`) con el acceso a "Mis proveedores". Cada acceso va junto a lo que abre.
 * Sin localidad o sin resultados, las tarjetas de la zona no se muestran.
 * SPEC-PROV-013 (D12): hasta 8 promociones de sus proveedores; si no hay, la sección no se muestra.
 */
import Link from "next/link";
import { Button } from "@heroui/react";
import { BadgePercent, Compass, Search, Store } from "lucide-react";
import { usePromocionesTienda } from "@/hooks/useMarketplace";
import Catalogo from "./Catalogo";
import { TarjetaProveedorDirectorio } from "./ExplorarProveedores";
import { TarjetaPromocion } from "./TarjetaPromocion";
import { useExplorarProveedores } from "./useExplorarProveedores";

const MAX_EN_ZONA = 8;
const MAX_PROMOCIONES = 8;

export default function InicioMarketplace() {
  const enZona = useExplorarProveedores({ soloMiZona: true, page: 1, limit: MAX_EN_ZONA });
  const proveedores =
    enZona.data && enZona.data.zonaDisponible !== false ? enZona.data.data.slice(0, MAX_EN_ZONA) : [];
  const promociones = usePromocionesTienda({ page: 1, limit: MAX_PROMOCIONES }).data?.data ?? [];

  return (
    <div className="flex w-full flex-1 flex-col gap-6">
      <section
        aria-labelledby="inicio-directorio"
        className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="inicio-directorio" className="text-sm font-extrabold text-slate-800">
              Descubrí proveedores
            </h2>
            <p className="text-xs text-slate-500">
              Mirá lo que venden y pediles ser cliente.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              as={Link}
              href="/compras/marketplace/productos"
              variant="flat"
              startContent={<Search size={16} aria-hidden />}
            >
              Buscar en todo el Marketplace
            </Button>
            <Button
              as={Link}
              href="/compras/marketplace/proveedores?tab=explorar"
              color="primary"
              startContent={<Compass size={16} aria-hidden />}
            >
              Explorar proveedores
            </Button>
          </div>
        </div>

        {proveedores.length > 0 && (
          <div aria-label="Proveedores que reparten en tu zona" role="group" className="flex flex-col gap-3">
            <h3 className="text-xs font-bold text-slate-500">Proveedores que reparten en tu zona</h3>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {proveedores.map((p) => (
                <TarjetaProveedorDirectorio key={p.id} proveedor={p} />
              ))}
            </div>
          </div>
        )}
      </section>

      {promociones.length > 0 && (
        <section aria-labelledby="inicio-promociones" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="inicio-promociones" className="text-sm font-extrabold text-slate-800">
              Promociones
            </h2>
            <Button
              as={Link}
              href="/compras/marketplace/promociones"
              size="sm"
              variant="light"
              startContent={<BadgePercent size={14} aria-hidden />}
            >
              Ver todas las promociones
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {promociones.map((p) => (
              <TarjetaPromocion key={p.id} promocion={p} maxArticulos={2} />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="inicio-catalogo" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="inicio-catalogo" className="text-sm font-extrabold text-slate-800">
            Artículos de tus proveedores
          </h2>
          <Button
            as={Link}
            href="/compras/marketplace/proveedores"
            size="sm"
            variant="light"
            startContent={<Store size={14} aria-hidden />}
          >
            Mis proveedores
          </Button>
        </div>
        <Catalogo />
      </section>
    </div>
  );
}
