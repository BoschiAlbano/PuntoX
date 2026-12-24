import { describe, expect, it } from "vitest";
import {
  calcularFechaEntrega,
  esPosterior,
  textoCambioFecha,
  textoCarrito,
  textoDia,
  textoDiasReparto,
  textoEntregaFueraZona,
  textoPedido,
  textoZonaTienda,
  type EntradaFechaEntrega,
  type PerfilEntrada,
  type ZonaEntrada,
} from "./fechaEntrega";

// Calendario de diciembre 2026: jueves 10, viernes 11, lunes 14, martes 15, miércoles 16.
// Diciembre 31 es jueves y el 1/1/2027 es viernes.

const QUILMES = 100;
const BERNAL = 101;
const LANUS = 200;

const CENTRO: ZonaEntrada = {
  id: 1,
  nombre: "Centro",
  diasReparto: [2, 5], // martes y viernes
  localidadIds: [QUILMES, BERNAL],
};

const PERFIL: PerfilEntrada = {
  horarioCorte: "18:00",
  diasPreparacion: 1,
  diasEntregaFueraZona: null,
};

/** Momento en hora Argentina ("2026-12-10", "11:00"), sin depender de la zona del servidor. */
function ar(dia: string, hora: string): Date {
  return new Date(`${dia}T${hora}:00-03:00`);
}

function calcular(parcial: Partial<EntradaFechaEntrega> & { ahora: Date }) {
  return calcularFechaEntrega({
    localidadId: QUILMES,
    formaEntrega: "REPARTO",
    zonas: [CENTRO],
    perfil: PERFIL,
    fechasSinReparto: [],
    ...parcial,
  });
}

describe("calcularFechaEntrega: reparto con zona (D4)", () => {
  it("antes del corte: jueves 11 h llega el viernes 11/12", () => {
    const r = calcular({ ahora: ar("2026-12-10", "11:00") });
    expect(r).toMatchObject({
      fecha: "2026-12-11",
      tipo: "ZONA",
      zonaId: 1,
      zonaNombre: "Centro",
      corte: "18:00",
      diasReparto: [2, 5],
      antesDelCorte: true,
    });
  });

  it("después del corte: jueves 19 h llega el martes 15/12", () => {
    const r = calcular({ ahora: ar("2026-12-10", "19:00") });
    expect(r.fecha).toBe("2026-12-15");
    expect(r.antesDelCorte).toBe(false);
  });

  it("el corte es estricto: a las 18:00 en punto ya es después", () => {
    const r = calcular({ ahora: ar("2026-12-10", "18:00") });
    expect(r.fecha).toBe("2026-12-15");
    expect(r.antesDelCorte).toBe(false);
  });

  it("un minuto antes del corte todavía es antes", () => {
    const r = calcular({ ahora: ar("2026-12-10", "17:59") });
    expect(r.fecha).toBe("2026-12-11");
    expect(r.antesDelCorte).toBe(true);
  });

  it("corte con minutos (18:30)", () => {
    expect(calcular({
      ahora: ar("2026-12-10", "18:29"),
      perfil: { ...PERFIL, horarioCorte: "18:30" },
    }).fecha).toBe("2026-12-11");
    expect(calcular({
      ahora: ar("2026-12-10", "18:30"),
      perfil: { ...PERFIL, horarioCorte: "18:30" },
    }).fecha).toBe("2026-12-15");
  });

  it("sin corte: el día base es siempre hoy, aun de noche", () => {
    const perfil = { ...PERFIL, horarioCorte: null };
    const r = calcular({ ahora: ar("2026-12-10", "23:59"), perfil });
    expect(r.fecha).toBe("2026-12-11");
    expect(r.corte).toBeNull();
    expect(r.antesDelCorte).toBe(false);
  });

  it("un corte inválido se trata como sin corte", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "23:00"),
      perfil: { ...PERFIL, horarioCorte: "25:99" },
    });
    expect(r.fecha).toBe("2026-12-11");
    expect(r.corte).toBeNull();
  });

  it("preparación 0: si hoy es día de reparto, llega hoy", () => {
    const zona = { ...CENTRO, diasReparto: [4] }; // jueves
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      zonas: [zona],
      perfil: { ...PERFIL, diasPreparacion: 0 },
    });
    expect(r.fecha).toBe("2026-12-10");
  });

  it("preparación 0 sin día de reparto hoy: el siguiente", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      perfil: { ...PERFIL, diasPreparacion: 0 },
    });
    expect(r.fecha).toBe("2026-12-11");
  });

  it("preparación 1 y 3", () => {
    // jueves + 1 = viernes
    expect(calcular({ ahora: ar("2026-12-10", "11:00") }).fecha).toBe("2026-12-11");
    // jueves + 3 = domingo → el próximo martes
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      perfil: { ...PERFIL, diasPreparacion: 3 },
    });
    expect(r.fecha).toBe("2026-12-15");
  });

  it("fecha sin reparto: el viernes 11/12 cargado pasa al martes 15/12", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      fechasSinReparto: ["2026-12-11"],
    });
    expect(r.fecha).toBe("2026-12-15");
  });

  it("varias fechas sin reparto seguidas", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      fechasSinReparto: ["2026-12-11", "2026-12-15"],
    });
    expect(r.fecha).toBe("2026-12-18"); // el viernes siguiente
  });

  it("una fecha sin reparto que no es día de reparto no cambia nada", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      fechasSinReparto: ["2026-12-12", "2026-12-14"],
    });
    expect(r.fecha).toBe("2026-12-11");
  });

  it("cruza la semana: viernes después del corte llega el martes", () => {
    const r = calcular({ ahora: ar("2026-12-11", "19:00") });
    expect(r.fecha).toBe("2026-12-15");
  });

  it("cruza el mes: pedido el 30/12 llega en enero", () => {
    // 30/12 (miércoles) 11 h + 1 día = jueves 31; próximo martes/viernes = 1/1
    const r = calcular({ ahora: ar("2026-12-30", "11:00") });
    expect(r.fecha).toBe("2027-01-01");
  });

  it("cruza el año: jueves 31/12 antes del corte, zona de lunes", () => {
    const zona = { ...CENTRO, diasReparto: [1] };
    const r = calcular({ ahora: ar("2026-12-31", "11:00"), zonas: [zona] });
    expect(r.fecha).toBe("2027-01-04");
  });

  it("cruza el año por el corte: 31/12 a las 19 h", () => {
    // base 1/1 (viernes) + 1 = sábado 2/1 → martes 5/1
    const r = calcular({ ahora: ar("2026-12-31", "19:00") });
    expect(r.fecha).toBe("2027-01-05");
  });

  it("la localidad Bernal usa la misma zona", () => {
    const r = calcular({ ahora: ar("2026-12-10", "11:00"), localidadId: BERNAL });
    expect(r).toMatchObject({ tipo: "ZONA", zonaId: 1, fecha: "2026-12-11" });
  });

  it("elige la zona de la localidad entre varias", () => {
    const sur: ZonaEntrada = {
      id: 2,
      nombre: "Sur",
      diasReparto: [3], // miércoles
      localidadIds: [LANUS],
    };
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      zonas: [CENTRO, sur],
      localidadId: LANUS,
    });
    expect(r).toMatchObject({ tipo: "ZONA", zonaId: 2, zonaNombre: "Sur", fecha: "2026-12-16" });
    expect(r.diasReparto).toEqual([3]);
  });

  it("ordena y deduplica los días de reparto del resultado", () => {
    const zona = { ...CENTRO, diasReparto: [5, 2, 5] };
    const r = calcular({ ahora: ar("2026-12-10", "11:00"), zonas: [zona] });
    expect(r.diasReparto).toEqual([2, 5]);
  });

  it("domingo es el día 7", () => {
    const zona = { ...CENTRO, diasReparto: [7] };
    const r = calcular({ ahora: ar("2026-12-10", "11:00"), zonas: [zona] });
    expect(r.fecha).toBe("2026-12-13");
  });

  it("no depende de la hora de la fecha 'ahora' en UTC (hora Argentina vs UTC)", () => {
    // 22 h del jueves en Argentina = 01 h del viernes en UTC
    const ahora = new Date("2026-12-11T01:00:00Z");
    const r = calcular({ ahora });
    expect(r.antesDelCorte).toBe(false); // jueves 22 h está después del corte
    expect(r.fecha).toBe("2026-12-15");
  });

  it("hora Argentina vs UTC: sin corte y todos los días, 22 h AR sigue siendo jueves", () => {
    const zona = { ...CENTRO, diasReparto: [1, 2, 3, 4, 5, 6, 7] };
    const r = calcular({
      ahora: new Date("2026-12-11T01:00:00Z"),
      zonas: [zona],
      perfil: { ...PERFIL, horarioCorte: null, diasPreparacion: 0 },
    });
    expect(r.fecha).toBe("2026-12-10"); // jueves, no viernes
  });

  it("hora Argentina vs UTC: 00:30 AR del viernes (03:30 UTC) ya es viernes", () => {
    const zona = { ...CENTRO, diasReparto: [1, 2, 3, 4, 5, 6, 7] };
    const r = calcular({
      ahora: new Date("2026-12-11T03:30:00Z"),
      zonas: [zona],
      perfil: { ...PERFIL, horarioCorte: null, diasPreparacion: 0 },
    });
    expect(r.fecha).toBe("2026-12-11");
  });

  it("hora Argentina vs UTC: 02:59 UTC del viernes sigue siendo jueves 23:59 AR", () => {
    const zona = { ...CENTRO, diasReparto: [1, 2, 3, 4, 5, 6, 7] };
    const r = calcular({
      ahora: new Date("2026-12-11T02:59:00Z"),
      zonas: [zona],
      perfil: { ...PERFIL, horarioCorte: null, diasPreparacion: 0 },
    });
    expect(r.fecha).toBe("2026-12-10");
  });

  it("sin día de reparto en 60 días: sin fecha, pero con zona", () => {
    const todos: string[] = [];
    for (let i = 0; i < 70; i++) {
      todos.push(new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10));
    }
    const r = calcular({ ahora: ar("2026-12-10", "11:00"), fechasSinReparto: todos });
    expect(r).toMatchObject({ tipo: "SIN_FECHA", fecha: null, zonaId: 1 });
  });

  it("encuentra un día de reparto lejano dentro de los 60 días", () => {
    // bloquea todo menos el viernes 8/1 (día 29 desde el 11/12)
    const todos: string[] = [];
    for (let i = 0; i < 70; i++) {
      const d = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
      if (d !== "2027-01-08") todos.push(d);
    }
    const r = calcular({ ahora: ar("2026-12-10", "11:00"), fechasSinReparto: todos });
    expect(r.fecha).toBe("2027-01-08");
  });

  it("una zona sin días de reparto no da fecha", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      zonas: [{ ...CENTRO, diasReparto: [] }],
    });
    expect(r).toMatchObject({ tipo: "SIN_FECHA", fecha: null, zonaId: 1 });
  });
});

describe("calcularFechaEntrega: fuera de zona (D5)", () => {
  it("con días fuera de zona: día base + días (antes del corte)", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      localidadId: LANUS,
      perfil: { ...PERFIL, diasEntregaFueraZona: 5 },
    });
    expect(r).toMatchObject({
      tipo: "FUERA_DE_ZONA",
      fecha: "2026-12-15",
      zonaId: null,
      zonaNombre: null,
      diasReparto: null,
    });
  });

  it("después del corte el día base es mañana", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "19:00"),
      localidadId: LANUS,
      perfil: { ...PERFIL, diasEntregaFueraZona: 5 },
    });
    expect(r.fecha).toBe("2026-12-16");
  });

  it("no corre la fecha por las fechas sin reparto", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      localidadId: LANUS,
      perfil: { ...PERFIL, diasEntregaFueraZona: 5 },
      fechasSinReparto: ["2026-12-15"],
    });
    expect(r.fecha).toBe("2026-12-15");
  });

  it("cruza el año", () => {
    const r = calcular({
      ahora: ar("2026-12-30", "11:00"),
      localidadId: LANUS,
      perfil: { ...PERFIL, diasEntregaFueraZona: 5 },
    });
    expect(r.fecha).toBe("2027-01-04");
  });

  it("con 0 días fuera de zona, el día base", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      localidadId: LANUS,
      perfil: { ...PERFIL, diasEntregaFueraZona: 0 },
    });
    expect(r).toMatchObject({ tipo: "FUERA_DE_ZONA", fecha: "2026-12-10" });
  });

  it("textoEntregaFueraZona: 0 es en el día, 1 es singular", () => {
    expect(textoEntregaFueraZona(0)).toBe("Entrega en el día");
    expect(textoEntregaFueraZona(1)).toBe("1 día");
    expect(textoEntregaFueraZona(5)).toBe("5 días");
  });

  it("sin días fuera de zona: sin fecha", () => {
    const r = calcular({ ahora: ar("2026-12-10", "11:00"), localidadId: LANUS });
    expect(r).toMatchObject({ tipo: "SIN_FECHA", fecha: null, zonaId: null });
  });

  it("sin localidad (null) se trata como fuera de zona", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      localidadId: null,
      perfil: { ...PERFIL, diasEntregaFueraZona: 2 },
    });
    expect(r).toMatchObject({ tipo: "FUERA_DE_ZONA", fecha: "2026-12-12" });
  });
});

describe("calcularFechaEntrega: sin zonas (D6, D13)", () => {
  it("reparto sin zonas: sin fecha", () => {
    const r = calcular({ ahora: ar("2026-12-10", "11:00"), zonas: [] });
    expect(r).toMatchObject({ tipo: "SIN_ZONAS", fecha: null, zonaId: null });
  });

  it("aunque haya días fuera de zona, sin zonas no hay fecha", () => {
    const r = calcular({
      ahora: ar("2026-12-10", "11:00"),
      zonas: [],
      perfil: { ...PERFIL, diasEntregaFueraZona: 5 },
    });
    expect(r).toMatchObject({ tipo: "SIN_ZONAS", fecha: null });
  });
});

describe("calcularFechaEntrega: retiro (D11)", () => {
  it("lunes 14/12 a las 10 h: listo el martes 15/12", () => {
    const r = calcular({ ahora: ar("2026-12-14", "10:00"), formaEntrega: "RETIRO" });
    expect(r).toMatchObject({
      tipo: "RETIRO",
      fecha: "2026-12-15",
      zonaId: null,
      zonaNombre: null,
      diasReparto: null,
      antesDelCorte: true,
    });
  });

  it("después del corte: lunes 19 h listo el miércoles 16/12", () => {
    const r = calcular({ ahora: ar("2026-12-14", "19:00"), formaEntrega: "RETIRO" });
    expect(r.fecha).toBe("2026-12-16");
    expect(r.antesDelCorte).toBe(false);
  });

  it("en el corte en punto ya es después", () => {
    const r = calcular({ ahora: ar("2026-12-14", "18:00"), formaEntrega: "RETIRO" });
    expect(r.fecha).toBe("2026-12-16");
  });

  it("ignora los días de reparto de la zona (retira un día que no se reparte)", () => {
    // lunes + 1 = martes, y miércoles no es de reparto: la zona no importa
    const r = calcular({ ahora: ar("2026-12-15", "10:00"), formaEntrega: "RETIRO" });
    expect(r.fecha).toBe("2026-12-16");
  });

  it("una fecha sin reparto lo corre: martes 15/12 cargado → miércoles 16/12", () => {
    const r = calcular({
      ahora: ar("2026-12-14", "10:00"),
      formaEntrega: "RETIRO",
      fechasSinReparto: ["2026-12-15"],
    });
    expect(r.fecha).toBe("2026-12-16");
  });

  it("fechas sin reparto seguidas", () => {
    const r = calcular({
      ahora: ar("2026-12-14", "10:00"),
      formaEntrega: "RETIRO",
      fechasSinReparto: ["2026-12-15", "2026-12-16", "2026-12-17"],
    });
    expect(r.fecha).toBe("2026-12-18");
  });

  it("sin corte y con preparación 0: retira hoy", () => {
    const r = calcular({
      ahora: ar("2026-12-14", "23:00"),
      formaEntrega: "RETIRO",
      perfil: { ...PERFIL, horarioCorte: null, diasPreparacion: 0 },
    });
    expect(r.fecha).toBe("2026-12-14");
  });

  it("preparación 3 días", () => {
    const r = calcular({
      ahora: ar("2026-12-14", "10:00"),
      formaEntrega: "RETIRO",
      perfil: { ...PERFIL, diasPreparacion: 3 },
    });
    expect(r.fecha).toBe("2026-12-17");
  });

  it("funciona sin zonas (excepción a D6)", () => {
    const r = calcular({ ahora: ar("2026-12-14", "10:00"), formaEntrega: "RETIRO", zonas: [] });
    expect(r).toMatchObject({ tipo: "RETIRO", fecha: "2026-12-15", zonaId: null });
  });

  it("funciona con la tienda fuera de zona y no usa los días fuera de zona", () => {
    const r = calcular({
      ahora: ar("2026-12-14", "10:00"),
      formaEntrega: "RETIRO",
      localidadId: LANUS,
      perfil: { ...PERFIL, diasEntregaFueraZona: 5 },
    });
    expect(r).toMatchObject({ tipo: "RETIRO", fecha: "2026-12-15", zonaId: null });
  });

  it("cruza el año", () => {
    const r = calcular({ ahora: ar("2026-12-31", "19:00"), formaEntrega: "RETIRO" });
    expect(r.fecha).toBe("2027-01-02");
  });

  it("hora Argentina vs UTC: jueves 22 h AR cuenta como después del corte", () => {
    const r = calcular({
      ahora: new Date("2026-12-11T01:00:00Z"),
      formaEntrega: "RETIRO",
    });
    expect(r.antesDelCorte).toBe(false);
    expect(r.fecha).toBe("2026-12-12"); // base viernes + 1
  });

  it("sin día libre en 60 días: sin fecha", () => {
    const todos: string[] = [];
    for (let i = 0; i < 80; i++) {
      todos.push(new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10));
    }
    const r = calcular({
      ahora: ar("2026-12-14", "10:00"),
      formaEntrega: "RETIRO",
      fechasSinReparto: todos,
    });
    expect(r).toMatchObject({ tipo: "RETIRO", fecha: null });
  });
});

describe("textoDia", () => {
  it("día de la semana, día y mes", () => {
    expect(textoDia("2026-12-11")).toBe("viernes 11/12");
    expect(textoDia("2026-12-15")).toBe("martes 15/12");
    expect(textoDia("2026-12-16")).toBe("miércoles 16/12");
    expect(textoDia("2026-12-12")).toBe("sábado 12/12");
    expect(textoDia("2026-12-13")).toBe("domingo 13/12");
    expect(textoDia("2026-12-14")).toBe("lunes 14/12");
    expect(textoDia("2026-12-10")).toBe("jueves 10/12");
  });

  it("sin ceros a la izquierda", () => {
    expect(textoDia("2027-01-05")).toBe("martes 5/1");
  });
});

describe("textoDiasReparto", () => {
  it("uno, dos y tres o más días", () => {
    expect(textoDiasReparto([2])).toBe("martes");
    expect(textoDiasReparto([2, 5])).toBe("martes y viernes");
    expect(textoDiasReparto([1, 3, 5])).toBe("lunes, miércoles y viernes");
  });

  it("ordena y deduplica", () => {
    expect(textoDiasReparto([5, 2, 5])).toBe("martes y viernes");
  });

  it("vacío", () => {
    expect(textoDiasReparto([])).toBe("");
  });
});

describe("textoCarrito", () => {
  const ahoraAntes = ar("2026-12-10", "11:00");
  const ahoraDespues = ar("2026-12-10", "19:00");

  it("zona antes del corte", () => {
    expect(textoCarrito(calcular({ ahora: ahoraAntes }))).toBe(
      "Si pedís antes de las 18 h, te llega el viernes 11/12"
    );
  });

  it("zona antes del corte con minutos", () => {
    const r = calcular({ ahora: ahoraAntes, perfil: { ...PERFIL, horarioCorte: "18:30" } });
    expect(textoCarrito(r)).toBe("Si pedís antes de las 18:30 h, te llega el viernes 11/12");
  });

  it("zona después del corte", () => {
    expect(textoCarrito(calcular({ ahora: ahoraDespues }))).toBe("Te llega el martes 15/12");
  });

  it("zona sin corte", () => {
    const r = calcular({ ahora: ahoraAntes, perfil: { ...PERFIL, horarioCorte: null } });
    expect(textoCarrito(r)).toBe("Te llega el viernes 11/12");
  });

  it("fuera de zona con fecha aproximada", () => {
    const r = calcular({
      ahora: ahoraAntes,
      localidadId: LANUS,
      perfil: { ...PERFIL, diasEntregaFueraZona: 5 },
    });
    expect(textoCarrito(r)).toBe(
      "Fuera de las zonas de reparto: fecha aproximada, martes 15/12"
    );
  });

  it("fuera de zona sin fecha", () => {
    const r = calcular({ ahora: ahoraAntes, localidadId: LANUS });
    expect(textoCarrito(r)).toBe("Fuera de las zonas de reparto: consultá con el proveedor");
  });

  it("zona sin día de reparto: no dice que está fuera de zona", () => {
    const r = calcular({ ahora: ahoraAntes, zonas: [{ ...CENTRO, diasReparto: [] }] });
    expect(textoCarrito(r)).toBe("Consultá con el proveedor la fecha de entrega");
  });

  it("retiro con sucursal y sin ella", () => {
    const r = calcular({ ahora: ar("2026-12-14", "10:00"), formaEntrega: "RETIRO" });
    expect(textoCarrito(r, { sucursalRetiro: "Casa Central" })).toBe(
      "Listo para retirar en Casa Central desde el martes 15/12"
    );
    expect(textoCarrito(r)).toBe("Listo para retirar en el local desde el martes 15/12");
  });

  it("retiro sin fecha: sin texto", () => {
    expect(
      textoCarrito({
        fecha: null,
        zonaId: null,
        zonaNombre: null,
        tipo: "RETIRO",
        corte: null,
        diasReparto: null,
        antesDelCorte: false,
      })
    ).toBeNull();
  });

  it("sin zonas: nada", () => {
    expect(textoCarrito(calcular({ ahora: ahoraAntes, zonas: [] }))).toBeNull();
  });
});

describe("textoPedido", () => {
  it("reparto con zona", () => {
    expect(textoPedido({ fecha: "2026-12-11", formaEntrega: "REPARTO", zonaId: 1 })).toBe(
      "Entrega estimada: viernes 11/12"
    );
  });

  it("reparto sin zona: aproximada", () => {
    expect(textoPedido({ fecha: "2026-12-15", formaEntrega: "REPARTO", zonaId: null })).toBe(
      "Entrega estimada: martes 15/12 (aproximada)"
    );
  });

  it("retiro", () => {
    expect(textoPedido({ fecha: "2026-12-15", formaEntrega: "RETIRO", zonaId: null })).toBe(
      "Para retirar desde el martes 15/12"
    );
  });

  it("sin fecha", () => {
    expect(textoPedido({ fecha: null, formaEntrega: "REPARTO", zonaId: 1 })).toBeNull();
    expect(textoPedido({ fecha: null, formaEntrega: "RETIRO", zonaId: null })).toBeNull();
  });
});

describe("textoZonaTienda (D14)", () => {
  const ahora = ar("2026-12-10", "11:00");

  it("en zona con corte", () => {
    expect(textoZonaTienda(calcular({ ahora }))).toBe(
      "Reparte en tu zona: martes y viernes · Corte 18 h"
    );
  });

  it("en zona sin corte", () => {
    const r = calcular({ ahora, perfil: { ...PERFIL, horarioCorte: null } });
    expect(textoZonaTienda(r)).toBe("Reparte en tu zona: martes y viernes");
  });

  it("fuera de zona, con o sin fecha aproximada", () => {
    const frase = "Tu localidad está fuera de sus zonas de reparto";
    expect(textoZonaTienda(calcular({ ahora, localidadId: LANUS }))).toBe(frase);
    expect(
      textoZonaTienda(
        calcular({ ahora, localidadId: LANUS, perfil: { ...PERFIL, diasEntregaFueraZona: 3 } })
      )
    ).toBe(frase);
  });

  it("zona sin días de reparto: sin texto", () => {
    const r = calcular({ ahora, zonas: [{ ...CENTRO, diasReparto: [] }] });
    expect(textoZonaTienda(r)).toBeNull();
  });

  it("sin zonas: nada", () => {
    expect(textoZonaTienda(calcular({ ahora, zonas: [] }))).toBeNull();
  });

  it("retiro: nada", () => {
    expect(textoZonaTienda(calcular({ ahora, formaEntrega: "RETIRO" }))).toBeNull();
  });
});

describe("textoCambioFecha y esPosterior", () => {
  it("texto del historial", () => {
    expect(textoCambioFecha("2026-12-11", "2026-12-15")).toBe(
      "Del viernes 11/12 al martes 15/12"
    );
  });

  it("esPosterior solo es verdadero hacia adelante", () => {
    expect(esPosterior("2026-12-15", "2026-12-11")).toBe(true);
    expect(esPosterior("2026-12-11", "2026-12-15")).toBe(false);
    expect(esPosterior("2026-12-11", "2026-12-11")).toBe(false);
    expect(esPosterior("2027-01-02", "2026-12-31")).toBe(true);
  });

  it("sin fecha nueva no hay corrimiento; sin fecha actual, cualquiera cuenta", () => {
    expect(esPosterior(null, "2026-12-11")).toBe(false);
    expect(esPosterior(null, null)).toBe(false);
    expect(esPosterior("2026-12-11", null)).toBe(true);
  });
});
