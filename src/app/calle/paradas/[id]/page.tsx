import { notFound } from "next/navigation";
import { Parada } from "@/components/calle/Parada";

/** Una parada de mis cargas (SPEC-CALLE-003 D5). */
export default async function ParadaCallePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  return <Parada id={id} />;
}
