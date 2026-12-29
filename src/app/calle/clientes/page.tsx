import { BuscadorClientes } from "@/components/calle/BuscadorClientes";
import { Encabezado } from "@/components/calle/Piezas";

/** Toda la cartera del preventista (SPEC-CALLE-002 D2, D3). */
export default function ClientesCallePage() {
  return (
    <>
      <Encabezado titulo="Mis clientes" />
      <BuscadorClientes etiqueta="Buscar cliente" />
    </>
  );
}
