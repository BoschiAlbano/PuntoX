import { notFound } from "next/navigation";
import { Ficha } from "@/components/calle/Ficha";

/** Ficha de un cliente de mi cartera (SPEC-CALLE-002 D4). */
export default async function FichaCallePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  return <Ficha id={id} />;
}
