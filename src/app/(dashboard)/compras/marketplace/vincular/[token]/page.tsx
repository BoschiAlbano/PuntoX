import { PageHeader } from "@/components/dashboard/PageHeader";
import VincularInvitacion from "@/components/marketplace/VincularInvitacion";

type Props = { params: Promise<{ token: string }> };

/**
 * Aceptar la invitación de un proveedor (SPEC-PROV-003, D4). A esta pantalla
 * llega la tienda desde el link del proveedor, después de iniciar sesión.
 */
export default async function VincularPage({ params }: Props) {
  const { token } = await params;
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Invitación de"
        accentTitle="un proveedor"
        description="Aceptá para empezar a comprarle por PuntoX."
      />
      <div className="flex-1 px-4 sm:px-6 pb-6">
        <VincularInvitacion token={token} />
      </div>
    </div>
  );
}
