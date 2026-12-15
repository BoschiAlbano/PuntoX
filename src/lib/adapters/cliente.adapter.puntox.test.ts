/**
 * El adaptador de clientes deja pasar el vínculo con PuntoX solo si la API lo trae
 * (SPEC-PROV-003, T07).
 */
import { describe, it, expect } from "vitest";
import { clienteAdapter } from "./cliente.adapter";

const crudo = { Id: 1, Nombre: "Ana", Apellido: "Paz", LocalidadId: 1 };

describe("clienteAdapter: VinculoPuntoX", () => {
  it("pasa el vínculo del proveedor", () => {
    const c = clienteAdapter({ ...crudo, VinculoPuntoX: { id: "4", estado: "APROBADO" } });
    expect(c.VinculoPuntoX).toEqual({ id: 4, estado: "APROBADO" });
  });

  it("conserva null para un proveedor con el cliente sin vínculo", () => {
    expect(clienteAdapter({ ...crudo, VinculoPuntoX: null }).VinculoPuntoX).toBeNull();
  });

  it("sin el dato (tiendas) no agrega la clave", () => {
    expect(clienteAdapter(crudo)).not.toHaveProperty("VinculoPuntoX");
  });
});
