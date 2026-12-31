import { ClientesNuevos } from "@/components/portal-proveedor/preventa/ClientesNuevos";
import { PaginaPreventa } from "@/components/portal-proveedor/preventa/PaginaPreventa";

/** Los que cargó un vendedor en la calle y falta revisar (SPEC-CALLE-004 D5). */
export default function ClientesNuevosPage() {
  return (
    <PaginaPreventa
      titulo="Clientes nuevos de la calle"
      descripcion="Los que cargaron los vendedores. Hasta que los revises, se les vende solo al contado."
    >
      <ClientesNuevos />
    </PaginaPreventa>
  );
}
