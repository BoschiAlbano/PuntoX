import { notFound } from "next/navigation";
import { Pedido } from "@/components/calle/Pedido";

/** Tomar un pedido; con `?agregar=<id>`, sumar a uno que ya existe (SPEC-CALLE-002 D7, D12). */
export default async function PedidoCallePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ agregar?: string | string[] }>;
}) {
  const id = Number((await params).id);
  const { agregar } = await searchParams;
  const pedido = agregar === undefined ? null : Number(agregar);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  if (pedido !== null && (!Number.isSafeInteger(pedido) || pedido <= 0)) notFound();
  return <Pedido clienteId={id} agregarA={pedido} />;
}
