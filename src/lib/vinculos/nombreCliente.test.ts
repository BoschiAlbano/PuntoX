import { describe, it, expect } from "vitest";
import { nombreCliente } from "./nombreCliente";

describe("nombreCliente", () => {
  it("junta nombre y apellido", () => {
    expect(nombreCliente({ Nombre: "Juan", Apellido: "Pérez" })).toBe("Juan Pérez");
  });

  it('un cliente creado desde una tienda (apellido "-") se muestra solo con la razón social', () => {
    expect(nombreCliente({ Nombre: "Almacén Don Pepe SRL", Apellido: "-" })).toBe("Almacén Don Pepe SRL");
  });

  it("sin apellido tampoco deja un espacio de más", () => {
    expect(nombreCliente({ Nombre: " Pepe ", Apellido: " " })).toBe("Pepe");
  });
});
