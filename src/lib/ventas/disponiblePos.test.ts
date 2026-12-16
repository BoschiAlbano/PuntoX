import { describe, it, expect } from "vitest";
import { disponiblePos, reservadasPos, textoReservadas } from "./disponiblePos";

describe("disponiblePos", () => {
  it("usa el Disponible del servidor cuando viene", () => {
    expect(disponiblePos({ Stock: 10, Disponible: 7 })).toBe(7);
  });

  it("sin Disponible cae al stock físico (R9)", () => {
    expect(disponiblePos({ Stock: 10 })).toBe(10);
    expect(disponiblePos({ Stock: "12.5" })).toBe(12.5);
  });

  it("acepta un disponible negativo (stock negativo permitido)", () => {
    expect(disponiblePos({ Stock: 2, Disponible: -3 })).toBe(-3);
  });

  it("sin datos devuelve 0", () => {
    expect(disponiblePos({})).toBe(0);
    expect(disponiblePos({ Stock: null })).toBe(0);
  });
});

describe("reservadasPos / textoReservadas", () => {
  it("devuelve lo reservado o 0", () => {
    expect(reservadasPos({ CantidadReservada: 4 })).toBe(4);
    expect(reservadasPos({})).toBe(0);
    expect(reservadasPos({ CantidadReservada: -2 })).toBe(0);
  });

  it("singular y plural", () => {
    expect(textoReservadas(1)).toBe("1 reservada");
    expect(textoReservadas(8)).toBe("8 reservadas");
  });
});
