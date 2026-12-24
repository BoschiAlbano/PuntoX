"use client";

/**
 * Inicio del Marketplace de la tienda (SPEC-PROV-011, D13): accesos a "Mis proveedores", a
 * explorar proveedores y al catálogo general, hasta 8 "Proveedores que reparten en tu zona" y el
 * catálogo de siempre (`Catalogo`, sin cambios). Sin localidad o sin resultados, la franja de zona
 * no se muestra.
 */
import Link from "next/link";
import { Button } from "@heroui/react";
import { Compass, Store } from "lucide-react";
import Catalogo from "./Catalogo";
import { TarjetaProveedorDirectorio } from "./ExplorarProveedores";
import { useExplorarProveedores } from "./useExplorarProveedores";

const MAX_EN_ZONA = 8;

export default function InicioMarketplace() {
  const enZona = useExplorarProveedores({ soloMiZona: true, page: 1, limit: MAX_EN_ZONA });
  const proveedores =
    enZona.data && enZona.data.zonaDisponible !== false ? enZona.data.data.slice(0, MAX_EN_ZONA) : [];

  return (
    <div className="flex w-full flex-1 flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        <Button
          as={Link}
          href="/compras/marketplace/proveedores"
          variant="flat"
          startContent={<Store size={16} aria-hidden />}
        >
          Mis proveedores
        </Button>
        <Button
          as={Link}
          href="/compras/marketplace/proveedores?tab=explorar"
          variant="flat"
          color="primary"
          startContent={<Compass size={16} aria-hidden />}
        >
          Explorar proveedores
        </Button>
        <Button as={Link} href="/compras/marketplace/productos" variant="flat">
          Ver todos los productos
        </Button>
      </div>

      {proveedores.length > 0 && (
        <section aria-label="Proveedores que reparten en tu zona" className="flex flex-col gap-3">
          <h2 className="text-sm font-extrabold text-slate-800">Proveedores que reparten en tu zona</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {proveedores.map((p) => (
              <TarjetaProveedorDirectorio key={p.id} proveedor={p} />
            ))}
          </div>
        </section>
      )}

      <Catalogo />
    </div>
  );
}
