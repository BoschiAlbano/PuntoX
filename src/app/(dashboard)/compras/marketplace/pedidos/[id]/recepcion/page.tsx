import { PageHeader } from "@/components/dashboard/PageHeader";
import PantallaRecepcion from "@/components/marketplace/recepcion/PantallaRecepcion";

type Props = { params: Promise<{ id: string }> };

/** Recepción de un pedido en la tienda (SPEC-PROV-009, D2): contar y confirmar lo que llegó. */
export default async function RecepcionPedidoPage({ params }: Props) {
  const { id } = await params;
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Recibir el"
        accentTitle="Pedido"
        description="Contá lo que llegó, asociá los artículos y confirmá para sumar el stock."
      />
      <div className="flex-1 px-4 sm:px-6 pb-6">
        <PantallaRecepcion id={Number(id)} />
      </div>
    </div>
  );
}
