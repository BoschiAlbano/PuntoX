import { PageHeader } from "@/components/dashboard/PageHeader";
import DetallePedido from "@/components/marketplace/pedidos/DetallePedido";

type Props = { params: Promise<{ id: string }> };

/** Detalle de un pedido de la tienda (SPEC-PROV-005, §5.4): estado, reserva, línea de tiempo y cancelar. */
export default async function PedidoMarketplacePage({ params }: Props) {
  const { id } = await params;
  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Detalle del"
        accentTitle="Pedido"
        description="Lo que pediste, lo que el proveedor reservó y cómo avanza."
      />
      <div className="flex-1 px-4 sm:px-6 pb-6">
        <DetallePedido id={Number(id)} />
      </div>
    </div>
  );
}
