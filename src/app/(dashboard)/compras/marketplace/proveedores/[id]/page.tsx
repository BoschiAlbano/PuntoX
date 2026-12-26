import { PageHeader } from "@/components/dashboard/PageHeader";
import PaginaProveedor from "@/components/marketplace/PaginaProveedor";

type Props = {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ desde?: string }>;
};

/** Página de un proveedor vinculado: su perfil, el estado del vínculo y su catálogo (SPEC-PROV-004, D10; SPEC-PROV-011, D11). */
export default async function ProveedorMarketplacePage({ params, searchParams }: Props) {
  const { id } = await params;
  const desdeCatalogo = (await searchParams)?.desde === "catalogo";
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Ficha del"
        accentTitle="proveedor"
      />
      <div className="flex-1 px-4 sm:px-6 pb-6">
        <PaginaProveedor id={Number(id)} desdeCatalogo={desdeCatalogo} />
      </div>
    </div>
  );
}
