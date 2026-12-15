import { describe, it, expect } from "vitest";
import { esConsumidorFinal } from "./consumidorFinal";

describe("esConsumidorFinal", () => {
  it("reconoce al Consumidor Final por nombre y apellido", () => {
    expect(esConsumidorFinal({ Nombre: "Consumidor", Apellido: "Final" })).toBe(true);
  });

  it("no confunde a otros clientes ni a un nombre parcial", () => {
    expect(esConsumidorFinal({ Nombre: "Ana", Apellido: "Pérez" })).toBe(false);
    expect(esConsumidorFinal({ Nombre: "Consumidor", Apellido: "Pérez" })).toBe(false);
    expect(esConsumidorFinal({ Nombre: "Ana", Apellido: "Final" })).toBe(false);
  });

  it("sin persona o sin datos: falso", () => {
    expect(esConsumidorFinal(null)).toBe(false);
    expect(esConsumidorFinal(undefined)).toBe(false);
    expect(esConsumidorFinal({})).toBe(false);
  });
});
