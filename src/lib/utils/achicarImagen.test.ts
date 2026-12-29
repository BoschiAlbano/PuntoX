import { describe, expect, it } from "vitest";
import { medidaAchicada } from "./achicarImagen";

describe("medidaAchicada", () => {
  it.each([
    ["apaisada", 4000, 3000, { ancho: 1600, alto: 1200 }],
    ["parada", 3000, 4000, { ancho: 1200, alto: 1600 }],
    ["chica: no se agranda", 800, 600, { ancho: 800, alto: 600 }],
    ["muy angosta", 8000, 2, { ancho: 1600, alto: 1 }],
  ])("%s", (_, ancho, alto, esperado) => {
    expect(medidaAchicada(ancho, alto, 1600)).toEqual(esperado);
  });
});
