import { BuscadorClientes } from "@/components/calle/BuscadorClientes";
import { Encabezado } from "@/components/calle/Piezas";
import { SoloPreventista } from "@/components/calle/SoloPreventista";

/** Toda la cartera del preventista (SPEC-CALLE-002 D2, D3). */
export default function ClientesCallePage() {
  return (
    <SoloPreventista>
      <Encabezado titulo="Mis clientes" />
      <BuscadorClientes etiqueta="Buscar cliente" />
    </SoloPreventista>
  );
}
