import { notFound } from "next/navigation";
import { PedidoTomado } from "@/components/calle/PedidoTomado";
import { SoloPreventista } from "@/components/calle/SoloPreventista";

/** Un pedido ya tomado: entregarlo en el momento y compartir sus papeles (SPEC-CALLE-002 D9, D14, D15). */
export default async function PedidoCallePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  return (
    <SoloPreventista tambienVendedor>
      <PedidoTomado id={id} />
    </SoloPreventista>
  );
}
