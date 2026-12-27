import { Suspense } from "react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import Novedades from "@/components/marketplace/Novedades";

/** Novedades de los proveedores que sigue la tienda (SPEC-PROV-012, D11). */
export default function NovedadesPage() {
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader title="Novedades" description="Lo que avisan los proveedores que seguís." />
      <div className="flex-1 relative flex flex-col px-4 sm:px-6 pb-6">
        {/* Novedades lee ?id= con useSearchParams, que pide un límite de Suspense */}
        <Suspense fallback={null}>
          <Novedades />
        </Suspense>
      </div>
    </div>
  );
}
