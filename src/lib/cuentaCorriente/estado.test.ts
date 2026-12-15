import { describe, expect, it } from "vitest";
import { estadoCuentaCorriente, type MovimientoCtaCte } from "./estado";

// Helpers: los comprobantes de los escenarios de la spec (SPEC-CTA-001 §6)
const f = (dia: string) => new Date(`${dia}T15:00:00Z`);

const debe = (
  comprobanteId: number,
  fecha: string,
  monto: number,
  vencimiento: string | null,
): MovimientoCtaCte => ({ comprobanteId, fecha: f(fecha), tipo: "DEBE", monto, vencimiento });

const cobro = (
  comprobanteId: number,
  fecha: string,
  monto: number,
  extra: Partial<MovimientoCtaCte> = {},
): MovimientoCtaCte => ({
  comprobanteId,
  fecha: f(fecha),
  tipo: "HABER",
  monto,
  vencimiento: null,
  ...extra,
});

const nc = (comprobanteId: number, fecha: string, monto: number, origenId: number | null) =>
  cobro(comprobanteId, fecha, monto, { origenId });

const pendienteDe = (estado: ReturnType<typeof estadoCuentaCorriente>, id: number) =>
  estado.estadosPago.find((e) => e.comprobanteId === id)!;

// Facturas de octubre y noviembre de los escenarios de 1.2.0 y 1.3.0
const OCT = 1;
const NOV = 2;
const octubre = () => debe(OCT, "2026-10-01", 50_000, "2026-10-16");
const noviembre = () => debe(NOV, "2026-11-01", 85_000, "2026-11-16");

describe("estadoCuentaCorriente: base", () => {
  it("sin movimientos todo es cero", () => {
    expect(estadoCuentaCorriente([], "2026-12-28")).toEqual({
      saldo: 0,
      vencido: 0,
      diasAtraso: 0,
      pendientes: [],
      estadosPago: [],
      enEspera: 0,
    });
  });

  it("Kiosco Central: cobro imputado a lo más viejo (spec 1.1.0)", () => {
    // 15 días de plazo: 01/11 $50.000 vence 16/11; 01/12 $85.000 vence 16/12; cobro de $50.000 el 20/11
    const estado = estadoCuentaCorriente(
      [
        debe(1, "2026-11-01", 50_000, "2026-11-16"),
        debe(2, "2026-12-01", 85_000, "2026-12-16"),
        cobro(3, "2026-11-20", 50_000),
      ],
      "2026-12-28",
    );
    expect(estado.saldo).toBe(85_000);
    expect(estado.vencido).toBe(85_000);
    expect(estado.diasAtraso).toBe(12);
    expect(estado.pendientes).toEqual([
      { comprobanteId: 2, pendiente: 85_000, vencimiento: "2026-12-16", vencida: true },
    ]);
    expect(pendienteDe(estado, 1).estado).toBe("PAGADA");
    expect(pendienteDe(estado, 2).estado).toBe("PENDIENTE");
    expect(estado.enEspera).toBe(0);
  });

  it("venta mixta: solo la parte en cuenta corriente suma al saldo y a lo vencido", () => {
    // $50.000 de venta: $20.000 en efectivo y $30.000 a cuenta corriente → el movimiento trae $30.000
    const estado = estadoCuentaCorriente([debe(1, "2026-12-01", 30_000, "2026-12-16")], "2026-12-20");
    expect(estado.saldo).toBe(30_000);
    expect(estado.vencido).toBe(30_000);
    expect(pendienteDe(estado, 1).total).toBe(30_000);
  });

  it("ordena por fecha aunque lleguen desordenados (desempate por comprobanteId)", () => {
    const desordenado = estadoCuentaCorriente(
      [
        debe(3, "2026-12-01", 100, "2026-12-16"),
        debe(2, "2026-12-01", 100, "2026-12-16"),
        debe(1, "2026-11-01", 100, "2026-11-16"),
        cobro(9, "2026-12-02", 150),
      ],
      "2026-12-28",
    );
    // el cobro paga el 1 completo y la mitad del 2 (id menor entre los de misma fecha)
    expect(desordenado.estadosPago.map((e) => e.comprobanteId)).toEqual([1, 2, 3]);
    expect(pendienteDe(desordenado, 1).pendiente).toBe(0);
    expect(pendienteDe(desordenado, 2).pendiente).toBe(50);
    expect(pendienteDe(desordenado, 3).pendiente).toBe(100);
  });
});

describe("estadoCuentaCorriente: R3 vencido estricto y días de atraso", () => {
  it("lo que vence hoy no está vencido", () => {
    const mov = [debe(1, "2026-12-01", 1000, "2026-12-16")];
    const hoy = estadoCuentaCorriente(mov, "2026-12-16");
    expect(hoy.vencido).toBe(0);
    expect(hoy.diasAtraso).toBe(0);
    expect(hoy.pendientes[0].vencida).toBe(false);
    expect(hoy.saldo).toBe(1000);
  });

  it("al día siguiente figura vencida con 1 día de atraso", () => {
    const manana = estadoCuentaCorriente([debe(1, "2026-12-01", 1000, "2026-12-16")], "2026-12-17");
    expect(manana.vencido).toBe(1000);
    expect(manana.diasAtraso).toBe(1);
    expect(manana.pendientes[0].vencida).toBe(true);
  });

  it("días de atraso cuentan el vencimiento pendiente más viejo", () => {
    const estado = estadoCuentaCorriente(
      [
        debe(1, "2026-10-01", 100, "2026-10-16"),
        debe(2, "2026-11-01", 100, "2026-11-16"),
        debe(3, "2026-12-01", 100, "2026-12-16"),
      ],
      "2026-12-28",
    );
    expect(estado.vencido).toBe(300);
    expect(estado.diasAtraso).toBe(73); // 16/10 → 28/12
  });

  it("si lo más viejo se pagó, los días de atraso pasan a la siguiente vencida", () => {
    const estado = estadoCuentaCorriente(
      [
        debe(1, "2026-10-01", 100, "2026-10-16"),
        debe(2, "2026-11-01", 100, "2026-11-16"),
        cobro(9, "2026-11-02", 100),
      ],
      "2026-12-28",
    );
    expect(estado.vencido).toBe(100);
    expect(estado.diasAtraso).toBe(42); // 16/11 → 28/12
  });

  it("una vencida y otra sin vencer: vencido solo suma la vencida", () => {
    const estado = estadoCuentaCorriente(
      [debe(1, "2026-11-01", 100, "2026-11-16"), debe(2, "2026-12-20", 250, "2027-01-04")],
      "2026-12-28",
    );
    expect(estado.saldo).toBe(350);
    expect(estado.vencido).toBe(100);
    expect(estado.diasAtraso).toBe(42);
  });

  it("cambio de mes: del 28/02 al 02/03 de un año común son 2 días", () => {
    const estado = estadoCuentaCorriente([debe(1, "2027-02-10", 10, "2027-02-28")], "2027-03-02");
    expect(estado.diasAtraso).toBe(2);
  });

  it("cambio de año: del 20/12 al 05/01 son 16 días", () => {
    const estado = estadoCuentaCorriente([debe(1, "2026-12-05", 10, "2026-12-20")], "2027-01-05");
    expect(estado.diasAtraso).toBe(16);
  });

  it("año bisiesto: del 27/02/2028 al 01/03/2028 son 3 días", () => {
    const estado = estadoCuentaCorriente([debe(1, "2028-02-10", 10, "2028-02-27")], "2028-03-01");
    expect(estado.diasAtraso).toBe(3);
  });
});

describe("estadoCuentaCorriente: R2 sin vencimiento nunca vence", () => {
  it("sin vencimiento suma al saldo y nunca a lo vencido", () => {
    const estado = estadoCuentaCorriente([debe(1, "2020-01-01", 5000, null)], "2026-12-28");
    expect(estado.saldo).toBe(5000);
    expect(estado.vencido).toBe(0);
    expect(estado.diasAtraso).toBe(0);
    expect(estado.pendientes).toEqual([
      { comprobanteId: 1, pendiente: 5000, vencimiento: null, vencida: false },
    ]);
  });

  it("sí participa de la imputación: un cobro a lo más viejo la paga primero", () => {
    // A (vieja, sin vencimiento, $50.000) y B (vence 16/12, $85.000)
    const mov = [debe(1, "2026-10-01", 50_000, null), debe(2, "2026-12-01", 85_000, "2026-12-16")];
    const pagaA = estadoCuentaCorriente([...mov, cobro(9, "2026-12-02", 50_000)], "2026-12-28");
    expect(pagaA.vencido).toBe(85_000);
    expect(pendienteDe(pagaA, 1).estado).toBe("PAGADA");

    const parcial = estadoCuentaCorriente([...mov, cobro(9, "2026-12-02", 20_000)], "2026-12-28");
    expect(parcial.vencido).toBe(85_000);
    expect(pendienteDe(parcial, 1).pendiente).toBe(30_000);
    expect(parcial.pendientes[0].vencida).toBe(false);
  });

  it("solo sin vencimiento: aunque pase el tiempo nunca hay atraso", () => {
    const estado = estadoCuentaCorriente(
      [debe(1, "2026-01-01", 100, null), debe(2, "2026-02-01", 200, null)],
      "2030-01-01",
    );
    expect(estado.vencido).toBe(0);
    expect(estado.diasAtraso).toBe(0);
  });
});

describe("estadoCuentaCorriente: Notas de Crédito (R11)", () => {
  it("la NC baja lo vencido", () => {
    const mov = [debe(1, "2026-12-01", 85_000, "2026-12-16")];
    const estado = estadoCuentaCorriente([...mov, nc(5, "2026-12-20", 15_000, 1)], "2026-12-28");
    expect(estado.vencido).toBe(70_000);
    expect(estado.saldo).toBe(70_000);
  });

  it("la NC baja la deuda de su factura, no de la más vieja", () => {
    const estado = estadoCuentaCorriente(
      [octubre(), noviembre(), nc(5, "2026-11-20", 15_000, NOV)],
      "2026-12-28",
    );
    expect(pendienteDe(estado, NOV)).toMatchObject({ pendiente: 70_000, estado: "PARCIAL" });
    expect(pendienteDe(estado, OCT)).toMatchObject({ pendiente: 50_000, estado: "PENDIENTE" });
    expect(estado.saldo).toBe(120_000);
  });

  it("NC de una factura ya pagada: lo que sobra va a la más vieja", () => {
    const estado = estadoCuentaCorriente(
      [
        octubre(),
        noviembre(),
        cobro(7, "2026-11-10", 85_000, { facturaImputadaId: NOV }),
        nc(5, "2026-11-20", 15_000, NOV),
      ],
      "2026-12-28",
    );
    expect(pendienteDe(estado, NOV)).toMatchObject({ pendiente: 0, estado: "PAGADA" });
    expect(pendienteDe(estado, OCT)).toMatchObject({ pendiente: 35_000, estado: "PARCIAL" });
    expect(estado.saldo).toBe(35_000);
  });

  it("NC mayor que su factura: lo que sobra va a la más vieja", () => {
    const estado = estadoCuentaCorriente(
      [octubre(), noviembre(), nc(5, "2026-11-20", 100_000, NOV)],
      "2026-12-28",
    );
    expect(pendienteDe(estado, NOV).pendiente).toBe(0);
    expect(pendienteDe(estado, OCT).pendiente).toBe(35_000);
  });

  it("devolución (haber con origen) se comporta igual que una NC", () => {
    const estado = estadoCuentaCorriente(
      [octubre(), noviembre(), cobro(6, "2026-11-25", 10_000, { origenId: NOV })],
      "2026-12-28",
    );
    expect(pendienteDe(estado, NOV).pendiente).toBe(75_000);
    expect(pendienteDe(estado, OCT).pendiente).toBe(50_000);
  });

  it("NC cuyo origen no es del cliente se ignora y va a lo más viejo", () => {
    const estado = estadoCuentaCorriente(
      [octubre(), noviembre(), nc(5, "2026-11-20", 15_000, 999)],
      "2026-12-28",
    );
    expect(pendienteDe(estado, OCT).pendiente).toBe(35_000);
    expect(pendienteDe(estado, NOV).pendiente).toBe(85_000);
    expect(estado.saldo).toBe(120_000);
  });

  it("NC sin origen (origenId nulo) va a lo más viejo", () => {
    const estado = estadoCuentaCorriente(
      [octubre(), noviembre(), nc(5, "2026-11-20", 15_000, null)],
      "2026-12-28",
    );
    expect(pendienteDe(estado, OCT).pendiente).toBe(35_000);
  });
});

describe("estadoCuentaCorriente: cobro aplicado a una factura (D8)", () => {
  it("cobro aplicado a la factura elegida", () => {
    const estado = estadoCuentaCorriente(
      [octubre(), noviembre(), cobro(7, "2026-11-20", 85_000, { facturaImputadaId: NOV })],
      "2026-12-28",
    );
    expect(pendienteDe(estado, NOV)).toMatchObject({ pendiente: 0, estado: "PAGADA" });
    expect(pendienteDe(estado, OCT)).toMatchObject({ pendiente: 50_000, estado: "PENDIENTE" });
    expect(estado.saldo).toBe(50_000);
    expect(estado.vencido).toBe(50_000);
  });

  it("cobro mayor que la factura: el resto va a la más vieja", () => {
    const estado = estadoCuentaCorriente(
      [octubre(), noviembre(), cobro(7, "2026-11-20", 100_000, { facturaImputadaId: NOV })],
      "2026-12-28",
    );
    expect(pendienteDe(estado, NOV)).toMatchObject({ pendiente: 0, estado: "PAGADA" });
    expect(pendienteDe(estado, OCT)).toMatchObject({ pendiente: 35_000, estado: "PARCIAL" });
    expect(estado.saldo).toBe(35_000);
  });

  it("varios cobros a la misma factura", () => {
    const estado = estadoCuentaCorriente(
      [
        octubre(),
        noviembre(),
        cobro(7, "2026-11-20", 50_000, { facturaImputadaId: NOV }),
        cobro(8, "2026-11-21", 50_000, { facturaImputadaId: NOV }),
      ],
      "2026-12-28",
    );
    // el primero entra entero; del segundo, $35.000 completan la factura y $15.000 van a octubre
    expect(pendienteDe(estado, NOV)).toMatchObject({ pendiente: 0, estado: "PAGADA" });
    expect(pendienteDe(estado, OCT)).toMatchObject({ pendiente: 35_000, estado: "PARCIAL" });
    expect(estado.saldo).toBe(35_000);
  });

  it("factura ya pagada por otro cobro: el nuevo cobro va todo a lo más viejo", () => {
    const estado = estadoCuentaCorriente(
      [
        octubre(),
        noviembre(),
        cobro(7, "2026-11-20", 85_000, { facturaImputadaId: NOV }),
        cobro(8, "2026-11-21", 20_000, { facturaImputadaId: NOV }),
      ],
      "2026-12-28",
    );
    expect(pendienteDe(estado, NOV).estado).toBe("PAGADA");
    expect(pendienteDe(estado, OCT).pendiente).toBe(30_000);
  });

  it("factura que no está entre los DEBE: todo va a lo más viejo", () => {
    const estado = estadoCuentaCorriente(
      [octubre(), noviembre(), cobro(7, "2026-11-20", 20_000, { facturaImputadaId: 12345 })],
      "2026-12-28",
    );
    expect(pendienteDe(estado, OCT).pendiente).toBe(30_000);
    expect(pendienteDe(estado, NOV).pendiente).toBe(85_000);
  });

  it("cobro parcial a una factura: queda 'Pago parcial' con lo que falta", () => {
    const estado = estadoCuentaCorriente(
      [noviembre(), cobro(7, "2026-11-20", 25_000, { facturaImputadaId: NOV })],
      "2026-12-28",
    );
    expect(pendienteDe(estado, NOV)).toEqual({
      comprobanteId: NOV,
      total: 85_000,
      pendiente: 60_000,
      estado: "PARCIAL",
    });
  });

  it("R10: elegir o no una factura cambia lo pendiente, nunca el saldo", () => {
    const base = [octubre(), noviembre()];
    const sinElegir = estadoCuentaCorriente([...base, cobro(7, "2026-11-20", 85_000)], "2026-12-28");
    const elegida = estadoCuentaCorriente(
      [...base, cobro(7, "2026-11-20", 85_000, { facturaImputadaId: NOV })],
      "2026-12-28",
    );
    expect(sinElegir.saldo).toBe(elegida.saldo);
    expect(sinElegir.saldo).toBe(50_000);
    // sin elegir: paga octubre (50.000) y 35.000 de noviembre
    expect(pendienteDe(sinElegir, OCT).pendiente).toBe(0);
    expect(pendienteDe(sinElegir, NOV).pendiente).toBe(50_000);
    // elegida: paga noviembre, octubre queda debiendo
    expect(pendienteDe(elegida, OCT).pendiente).toBe(50_000);
    expect(pendienteDe(elegida, NOV).pendiente).toBe(0);
  });
});

describe("estadoCuentaCorriente: R9 caracterización de 1.1.0", () => {
  /** Regla de D4 sola (1.1.0): todo el haber contra lo más viejo, centavo a centavo. */
  function referencia(movimientos: MovimientoCtaCte[], hoy: string) {
    const debes = movimientos
      .filter((m) => m.tipo === "DEBE")
      .sort((a, b) => a.fecha.getTime() - b.fecha.getTime() || a.comprobanteId - b.comprobanteId);
    let haber = Math.round(
      movimientos.filter((m) => m.tipo === "HABER").reduce((s, m) => s + m.monto, 0) * 100,
    );
    let saldo = -haber;
    const pendientes: { comprobanteId: number; pendiente: number; vencimiento: string | null }[] = [];
    for (const d of debes) {
      const total = Math.round(d.monto * 100);
      saldo += total;
      const aplicado = Math.min(total, haber);
      haber -= aplicado;
      if (total - aplicado > 0) {
        pendientes.push({
          comprobanteId: d.comprobanteId,
          pendiente: (total - aplicado) / 100,
          vencimiento: d.vencimiento,
        });
      }
    }
    const vencidas = pendientes.filter((p) => p.vencimiento !== null && p.vencimiento < hoy);
    return {
      saldo: saldo / 100,
      vencido: vencidas.reduce((s, p) => s + Math.round(p.pendiente * 100), 0) / 100,
      pendientes: pendientes.map((p) => ({ ...p, vencida: vencidas.includes(p) })),
    };
  }

  const escenarios: Record<string, MovimientoCtaCte[]> = {
    "un cobro parcial": [octubre(), noviembre(), cobro(7, "2026-11-20", 30_000)],
    "cobro que paga lo más viejo y parte de lo siguiente": [
      octubre(),
      noviembre(),
      cobro(7, "2026-11-20", 100_000),
    ],
    "NC y cobros sin factura ni origen": [
      octubre(),
      noviembre(),
      nc(5, "2026-11-20", 15_000, null),
      cobro(7, "2026-11-22", 40_000),
      cobro(8, "2026-12-01", 10_000),
    ],
    "con comprobantes sin vencimiento": [
      debe(1, "2026-09-01", 1000.5, null),
      debe(2, "2026-10-01", 2000.25, "2026-10-16"),
      debe(3, "2026-11-01", 3000.1, "2026-11-16"),
      cobro(7, "2026-11-22", 2500.3),
    ],
    "saldo a favor": [octubre(), cobro(7, "2026-10-20", 70_000)],
  };

  for (const [nombre, movimientos] of Object.entries(escenarios)) {
    it(`idéntico a imputar todo a lo más viejo: ${nombre}`, () => {
      const real = estadoCuentaCorriente(movimientos, "2026-12-28");
      const esperado = referencia(movimientos, "2026-12-28");
      expect(real.saldo).toBe(esperado.saldo);
      expect(real.vencido).toBe(esperado.vencido);
      expect(real.pendientes).toEqual(esperado.pendientes);
      expect(real.enEspera).toBe(0);
    });
  }
});

describe("estadoCuentaCorriente: orden entre (1) y (2)", () => {
  // F y G de $100; cobro de $80 a F y NC de $50 a F: a F le entran 100 y sobran 30 que van a lo más viejo
  const F = 10;
  const G = 11;
  const movs = (): MovimientoCtaCte[] => [
    debe(F, "2026-11-01", 100, "2026-11-16"),
    debe(G, "2026-11-02", 100, "2026-11-17"),
    cobro(20, "2026-11-10", 80, { facturaImputadaId: F }),
    nc(21, "2026-11-11", 50, F),
  ];

  it("lo pendiente es el mismo sin importar qué haber llegue primero", () => {
    const a = estadoCuentaCorriente(movs(), "2026-12-28");
    const b = estadoCuentaCorriente([...movs()].reverse(), "2026-12-28");
    expect(a.pendientes).toEqual(b.pendientes);
    expect(a.estadosPago).toEqual(b.estadosPago);
    expect(a.saldo).toBe(b.saldo);
    expect(pendienteDe(a, F).pendiente).toBe(0);
    expect(pendienteDe(a, G).pendiente).toBe(70);
  });

  it("la NC a su factura y el cobro a otra: lo pendiente no depende del orden", () => {
    const mov = [
      debe(F, "2026-11-01", 100, "2026-11-16"),
      debe(G, "2026-11-02", 100, "2026-11-17"),
      cobro(20, "2026-11-10", 150, { facturaImputadaId: G }),
      nc(21, "2026-11-11", 30, G),
    ];
    const a = estadoCuentaCorriente(mov, "2026-12-28");
    const b = estadoCuentaCorriente([mov[3], mov[2], mov[1], mov[0]], "2026-12-28");
    expect(a.estadosPago).toEqual(b.estadosPago);
    // G absorbe 100 (cobro 100 + NC 0 de lo que cabe); sobran 80 que van a F
    expect(pendienteDe(a, G).pendiente).toBe(0);
    expect(pendienteDe(a, F).pendiente).toBe(20);
  });
});

describe("estadoCuentaCorriente: cobros que esperan la factura (R12, D10)", () => {
  it("el cobro que espera baja el saldo pero no lo vencido", () => {
    const estado = estadoCuentaCorriente(
      [octubre(), cobro(7, "2026-12-20", 24_000, { esperaFactura: true })],
      "2026-12-28",
    );
    expect(estado.saldo).toBe(26_000);
    expect(estado.vencido).toBe(50_000);
    expect(estado.enEspera).toBe(24_000);
    expect(pendienteDe(estado, OCT)).toMatchObject({ pendiente: 50_000, estado: "PENDIENTE" });
  });

  it("lo vencido puede ser mayor que el saldo", () => {
    const estado = estadoCuentaCorriente(
      [octubre(), cobro(7, "2026-12-20", 60_000, { esperaFactura: true })],
      "2026-12-28",
    );
    expect(estado.saldo).toBe(-10_000);
    expect(estado.vencido).toBe(50_000);
    expect(estado.enEspera).toBe(60_000);
  });

  it("varios cobros en espera se suman", () => {
    const estado = estadoCuentaCorriente(
      [
        octubre(),
        cobro(7, "2026-12-20", 10_000, { esperaFactura: true }),
        cobro(8, "2026-12-21", 5_000, { esperaFactura: true }),
      ],
      "2026-12-28",
    );
    expect(estado.enEspera).toBe(15_000);
    expect(estado.saldo).toBe(35_000);
  });

  it("resuelto con la factura del pedido: la factura queda pagada y lo vencido no cambia", () => {
    // el pedido se factura por $24.000 (no vencida todavía) y el mismo cobro ahora apunta a esa factura
    const pedido = 30;
    const estado = estadoCuentaCorriente(
      [
        octubre(),
        debe(pedido, "2026-12-22", 24_000, "2026-12-29"),
        cobro(7, "2026-12-20", 24_000, { facturaImputadaId: pedido, esperaFactura: false }),
      ],
      "2026-12-28",
    );
    expect(pendienteDe(estado, pedido)).toMatchObject({ pendiente: 0, estado: "PAGADA" });
    expect(estado.vencido).toBe(50_000);
    expect(estado.saldo).toBe(50_000);
    expect(estado.enEspera).toBe(0);
  });

  it("resuelto sin factura (el pedido se anuló): va a lo más viejo", () => {
    const estado = estadoCuentaCorriente(
      [octubre(), cobro(7, "2026-12-20", 24_000, { esperaFactura: false })],
      "2026-12-28",
    );
    expect(pendienteDe(estado, OCT)).toMatchObject({ pendiente: 26_000, estado: "PARCIAL" });
    expect(estado.vencido).toBe(26_000);
    expect(estado.saldo).toBe(26_000);
    expect(estado.enEspera).toBe(0);
  });

  it("el cobro en espera no cambia lo pendiente aunque haya otro cobro con factura", () => {
    const conEspera = estadoCuentaCorriente(
      [
        octubre(),
        noviembre(),
        cobro(7, "2026-11-20", 85_000, { facturaImputadaId: NOV }),
        cobro(8, "2026-12-01", 99_999, { esperaFactura: true }),
      ],
      "2026-12-28",
    );
    const sinEspera = estadoCuentaCorriente(
      [octubre(), noviembre(), cobro(7, "2026-11-20", 85_000, { facturaImputadaId: NOV })],
      "2026-12-28",
    );
    expect(conEspera.pendientes).toEqual(sinEspera.pendientes);
    expect(conEspera.estadosPago).toEqual(sinEspera.estadosPago);
    expect(conEspera.vencido).toBe(sinEspera.vencido);
  });
});

describe("estadoCuentaCorriente: saldo a favor y redondeo", () => {
  it("si el haber supera al debe, el saldo es negativo y no hay vencido", () => {
    const estado = estadoCuentaCorriente(
      [debe(1, "2026-10-01", 1000, "2026-10-16"), cobro(7, "2026-10-20", 1500)],
      "2026-12-28",
    );
    expect(estado.saldo).toBe(-500);
    expect(estado.vencido).toBe(0);
    expect(estado.diasAtraso).toBe(0);
    expect(estado.pendientes).toEqual([]);
    expect(pendienteDe(estado, 1).estado).toBe("PAGADA");
  });

  it("solo haberes (cliente con NC y sin ventas): saldo a favor", () => {
    const estado = estadoCuentaCorriente([cobro(7, "2026-10-20", 300)], "2026-12-28");
    expect(estado.saldo).toBe(-300);
    expect(estado.vencido).toBe(0);
    expect(estado.estadosPago).toEqual([]);
  });

  it("trabaja en centavos: 0,1 + 0,2 - 0,3 da exactamente 0", () => {
    const estado = estadoCuentaCorriente(
      [debe(1, "2026-10-01", 0.1, "2026-10-16"), debe(2, "2026-10-02", 0.2, "2026-10-17"), cobro(7, "2026-10-20", 0.3)],
      "2026-12-28",
    );
    expect(estado.saldo).toBe(0);
    expect(estado.vencido).toBe(0);
    expect(estado.pendientes).toEqual([]);
  });

  it("devuelve importes con 2 decimales", () => {
    const estado = estadoCuentaCorriente(
      [debe(1, "2026-10-01", 10.1, "2026-10-16"), debe(2, "2026-10-02", 20.2, "2026-10-17")],
      "2026-12-28",
    );
    expect(estado.saldo).toBe(30.3);
    expect(estado.vencido).toBe(30.3);
  });

  it("acepta importes que llegan como texto (Decimal de Prisma)", () => {
    const estado = estadoCuentaCorriente(
      [debe(1, "2026-10-01", "1234.56" as unknown as number, "2026-10-16")],
      "2026-12-28",
    );
    expect(estado.saldo).toBe(1234.56);
  });
});
