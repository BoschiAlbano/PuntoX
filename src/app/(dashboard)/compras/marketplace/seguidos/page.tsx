import { PageHeader } from "@/components/dashboard/PageHeader";
import ProveedoresSeguidos from "@/components/marketplace/ProveedoresSeguidos";

/** Proveedores que sigue la tienda y qué novedades recibe de cada uno (SPEC-PROV-012, D12). */
export default function SeguidosPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Proveedores"
        accentTitle="que sigo"
        description="Elegí de quién recibís novedades y cuáles."
      />
      <div className="flex-1 relative flex flex-col px-4 sm:px-6 pb-6">
        <ProveedoresSeguidos />
      </div>
    </div>
  );
}
