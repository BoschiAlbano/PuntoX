import { PageHeader } from "@/components/dashboard/PageHeader";
import PaginaProveedor from "@/components/marketplace/PaginaProveedor";

type Props = { params: Promise<{ id: string }> };

/** Página de un proveedor vinculado: su perfil, el estado del vínculo y su catálogo (SPEC-PROV-004, D10). */
export default async function ProveedorMarketplacePage({ params }: Props) {
  const { id } = await params;
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Catálogo del"
        accentTitle="Proveedor"
        description="Los artículos que te ofrece este proveedor."
      />
      <div className="flex-1 px-4 sm:px-6 pb-6">
        <PaginaProveedor id={Number(id)} />
      </div>
    </div>
  );
}
