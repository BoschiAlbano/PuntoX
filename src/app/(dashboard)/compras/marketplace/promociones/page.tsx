import { PageHeader } from "@/components/dashboard/PageHeader";
import Promociones from "@/components/marketplace/Promociones";

/** Promociones de los proveedores de la tienda (SPEC-PROV-013, D12). */
export default function PromocionesMarketplacePage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader title="Promociones" description="Las promociones vigentes de tus proveedores." />
      <div className="flex-1 relative flex flex-col px-4 sm:px-6 pb-6">
        <Promociones />
      </div>
    </div>
  );
}
