import { describe, expect, it } from "vitest";
import {
  diaDeSemana,
  proximaVisita,
  reordenar,
  rutaDelDia,
  tocaVisita,
  type ClienteDeRuta,
} from "./ruta";

const cliente = (extra: Partial<ClienteDeRuta> = {}): ClienteDeRuta => ({
  id: 1,
  diasVisita: [1],
  frecuenciaSemanas: 1,
  fechaReferencia: "2026-12-07",
  ordenRuta: null,
  direccion: "Alsina 1",
  ...extra,
});

describe("diaDeSemana", () => {
  it.each([
    ["2026-12-07", 1],
    ["2026-12-13", 7],
    ["2026-12-31", 4],
    ["2027-01-01", 5],
    ["2028-02-29", 2],
  ])("%s es %i", (fecha, dia) => expect(diaDeSemana(fecha)).toBe(dia));
});

describe("tocaVisita (D8)", () => {
  const visitas = (c: ClienteDeRuta, fechas: string[]) => fechas.map((f) => tocaVisita(c, f));

  it("semanal: todos los lunes y ningún otro día", () => {
    expect(visitas(cliente(), ["2026-12-07", "2026-12-08", "2026-12-14", "2027-01-04"])).toEqual([
      true, false, true, true,
    ]);
  });

  it("cada 2 semanas desde el 07/12: el 07 y el 21, no el 14; y sigue bien en el año nuevo", () => {
    const c = cliente({ frecuenciaSemanas: 2 });
    expect(
      visitas(c, ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"]),
    ).toEqual([true, false, true, false, true, false]);
  });

  it("cada 4 semanas", () => {
    const c = cliente({ frecuenciaSemanas: 4 });
    expect(visitas(c, ["2026-12-07", "2026-12-21", "2027-01-04", "2027-02-01"])).toEqual([
      true, false, true, true,
    ]);
  });

  it("C3: lunes y jueves cada 2 semanas caen en la misma semana, aunque la referencia sea jueves", () => {
    const c = cliente({ diasVisita: [1, 4], frecuenciaSemanas: 2, fechaReferencia: "2026-12-10" });
    expect(visitas(c, ["2026-12-14", "2026-12-17", "2026-12-21", "2026-12-24"])).toEqual([
      false, false, true, true,
    ]);
  });

  it("una referencia futura no adelanta visitas, ni en su misma semana", () => {
    const c = cliente({ diasVisita: [1, 4], fechaReferencia: "2026-12-10" });
    expect(visitas(c, ["2026-12-03", "2026-12-07", "2026-12-10"])).toEqual([false, false, true]);
  });

  it("sin días de visita no está en ninguna ruta", () => {
    expect(tocaVisita(cliente({ diasVisita: [] }), "2026-12-07")).toBe(false);
  });
});

describe("rutaDelDia", () => {
  it("ordena por número y después por dirección; sin número, al final", () => {
    const clientes = [
      cliente({ id: 1, direccion: "Zapiola 3" }),
      cliente({ id: 2, direccion: "Alsina 100" }),
      cliente({ id: 3, direccion: "Alsina 20" }),
      cliente({ id: 4, ordenRuta: 2 }),
      cliente({ id: 5, ordenRuta: 1 }),
      cliente({ id: 6, ordenRuta: 1, diasVisita: [2] }),
    ];
    expect(rutaDelDia(clientes, "2026-12-07").map((c) => c.id)).toEqual([5, 4, 3, 2, 1]);
  });
});

describe("proximaVisita", () => {
  it("el mismo día si toca, o el siguiente que corresponda", () => {
    expect(proximaVisita([1, 4], "2026-12-28")).toBe("2026-12-28");
    expect(proximaVisita([1, 4], "2026-12-29")).toBe("2026-12-31");
    expect(proximaVisita([1], "2026-12-29")).toBe("2027-01-04");
    expect(proximaVisita([], "2026-12-29")).toBe("2026-12-29");
  });
});

describe("reordenar (C2)", () => {
  const cartera = [
    { id: 1, ordenRuta: 1, direccion: "a" },
    { id: 2, ordenRuta: 2, direccion: "b" }, // se visita otro día
    { id: 3, ordenRuta: 3, direccion: "c" },
    { id: 4, ordenRuta: null, direccion: "d" },
  ];
  const aplicar = (cambios: { id: number; ordenRuta: number }[]) => {
    const nuevo = cartera.map((c) => ({
      ...c,
      ordenRuta: cambios.find((x) => x.id === c.id)?.ordenRuta ?? c.ordenRuta,
    }));
    return nuevo.sort((a, b) => (a.ordenRuta ?? 99) - (b.ordenRuta ?? 99)).map((c) => c.id);
  };

  it("intercambia lugares solo entre los de la ruta", () => {
    expect(aplicar(reordenar(cartera, [4, 1, 3]))).toEqual([4, 2, 1, 3]);
    expect(reordenar(cartera, [4, 1, 3]).map((c) => c.id)).not.toContain(2);
  });

  it("sin cambios de orden, no toca los que ya tenían su número", () => {
    expect(reordenar(cartera.slice(0, 3), [1, 3])).toEqual([]);
  });
});
