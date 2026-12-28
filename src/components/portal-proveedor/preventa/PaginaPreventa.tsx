import type { ReactNode } from "react";
import { PageHeader } from "@/components/dashboard/PageHeader";

/** Encabezado y márgenes comunes de las pantallas de preventa. */
export function PaginaPreventa({
  titulo,
  descripcion,
  children,
}: {
  titulo: string;
  descripcion: string;
  children: ReactNode;
}) {
  return (
    <div className="relative flex min-h-full flex-col items-stretch gap-3">
      <PageHeader title={titulo} description={descripcion} />
      <div className="flex-1 px-4 pb-6 sm:px-6">{children}</div>
    </div>
  );
}
