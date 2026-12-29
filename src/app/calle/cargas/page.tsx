import { Cargas } from "@/components/calle/Cargas";

/** Mis cargas; `?carga=<id>` elige cuál se ve si hay varias (SPEC-CALLE-003 D5). */
export default async function CargasCallePage({
  searchParams,
}: {
  searchParams: Promise<{ carga?: string | string[] }>;
}) {
  const elegida = Number((await searchParams).carga);
  return <Cargas elegida={Number.isSafeInteger(elegida) ? elegida : null} />;
}
