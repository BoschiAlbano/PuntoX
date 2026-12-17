import { describe, expect, it, vi } from "vitest";
import type prismaReal from "@/DB/prisma";
import { TIPO_COMPROBANTE_COMPRA, TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import {
  estadoDeClientes,
  hoyArgentina,
  leerMovimientosCtaCte,
  type DbCtaCte,
} from "./movimientos";
import { crearComprobanteSimulado, type ComprobanteSim } from "./dbSimulada.testutil";

const T = TIPO_COMPROBANTE_VENTA;
const TENANT = 1n;
const CLIENTE = 10n;

const f = (dia: string) => new Date(`${dia}T15:00:00Z`);
const dia = (d: string) => new Date(`${d}T00:00:00.000Z`); // @db.Date

const cc = (monto: number, clienteId = CLIENTE) => ({
  TipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
  Monto: monto,
  ClienteId: clienteId,
});
const efectivo = (monto: number) => ({ TipoPago: TIPO_PAGO.EFECTIVO, Monto: monto });

/** DB simulada con solo `comprobante`: la lectura no consulta nada más (R14). */
function dbCon(comprobantes: ComprobanteSim[]) {
  const sim = crearComprobanteSimulado(comprobantes);
  const db = { comprobante: { findMany: vi.fn(sim.findMany) } } as unknown as DbCtaCte;
  return { db, llamadas: sim.llamadas, findMany: (db.comprobante as any).findMany as ReturnType<typeof vi.fn> };
}

describe("leerMovimientosCtaCte (D3)", () => {
  it("con una lista de clientes vacía devuelve un Map vacío sin consultar", async () => {
    const { db, findMany } = dbCon([]);
    const r = await leerMovimientosCtaCte(db, TENANT, []);
    expect(r.size).toBe(0);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("suma al DEBE facturas A/B/C, presupuestos, remitos y Notas de Débito", async () => {
    const tipos = [T.FACTURA_A, T.FACTURA_B, T.FACTURA_C, T.PRESUPUESTO, T.REMITO, T.NOTA_DEBITO];
    const comprobantes = tipos.map((tipo, i) => ({
      Id: BigInt(100 + i),
      TenantId: TENANT,
      TipoComprobante: tipo,
      Fecha: f("2026-12-01"),
      FormaPago: [cc(1000 + i)],
    }));
    const { db } = dbCon(comprobantes);
    const movs = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    expect(movs).toHaveLength(6);
    expect(movs.every((m) => m.tipo === "DEBE")).toBe(true);
    expect(movs.map((m) => m.monto).sort()).toEqual([1000, 1001, 1002, 1003, 1004, 1005]);
  });

  it("no suma otros tipos de comprobante (compras) aunque tengan una forma de pago de cuenta corriente", async () => {
    const { db } = dbCon([
      {
        Id: 1n,
        TenantId: TENANT,
        TipoComprobante: TIPO_COMPROBANTE_COMPRA.COMPRA,
        Fecha: f("2026-12-01"),
        FormaPago: [cc(500)],
      },
    ]);
    const r = await leerMovimientosCtaCte(db, TENANT, [CLIENTE]);
    expect(r.size).toBe(0);
  });

  it("suma al HABER los cobros (tipo 7, por su Total) con factura imputada y espera", async () => {
    const { db } = dbCon([
      {
        Id: 20n,
        TenantId: TENANT,
        TipoComprobante: T.CUENTA_CORRIENTE_CLIENTE,
        Fecha: f("2026-12-05"),
        Total: "24000.00",
        // La forma de pago del cobro es cómo pagó (efectivo): no es cuenta corriente
        FormaPago: [efectivo(24000)],
        cobro: { ClienteId: CLIENTE, FacturaImputadaId: 5n, EsperaFactura: true },
      },
      {
        Id: 21n,
        TenantId: TENANT,
        TipoComprobante: T.CUENTA_CORRIENTE_CLIENTE,
        Fecha: f("2026-12-06"),
        Total: 1000,
        cobro: { ClienteId: CLIENTE },
      },
    ]);
    const movs = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    expect(movs).toEqual([
      {
        comprobanteId: 20,
        fecha: f("2026-12-05"),
        tipo: "HABER",
        monto: 24000,
        vencimiento: null,
        facturaImputadaId: 5,
        esperaFactura: true,
      },
      {
        comprobanteId: 21,
        fecha: f("2026-12-06"),
        tipo: "HABER",
        monto: 1000,
        vencimiento: null,
        facturaImputadaId: null,
        esperaFactura: false,
      },
    ]);
  });

  it("suma al HABER la parte en cuenta corriente de las Notas de Crédito, con su origen", async () => {
    const { db } = dbCon([
      {
        Id: 30n,
        TenantId: TENANT,
        TipoComprobante: T.NOTA_CREDITO,
        Fecha: f("2026-12-07"),
        FormaPago: [efectivo(5000), cc(15000)],
        origenId: 7n,
      },
      {
        Id: 31n,
        TenantId: TENANT,
        TipoComprobante: T.NOTA_CREDITO,
        Fecha: f("2026-12-08"),
        FormaPago: [cc(100)],
      },
    ]);
    const movs = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    expect(movs[0]).toMatchObject({ comprobanteId: 30, tipo: "HABER", monto: 15000, origenId: 7, vencimiento: null });
    // NC sin fila de origen: origenId null (va a lo más viejo)
    expect(movs[1]).toMatchObject({ comprobanteId: 31, tipo: "HABER", monto: 100, origenId: null });
  });

  it("suma al HABER la parte en cuenta corriente de una Devolución, con su origen (D7)", async () => {
    const { db, llamadas } = dbCon([
      {
        Id: 40n,
        TenantId: TENANT,
        TipoComprobante: T.DEVOLUCION,
        Fecha: f("2026-12-09"),
        FormaPago: [efectivo(2000), cc(10000)],
        origenId: 8n,
      },
      {
        Id: 41n,
        TenantId: TENANT,
        TipoComprobante: T.DEVOLUCION,
        Fecha: f("2026-12-10"),
        FormaPago: [efectivo(500)],
        origenId: 8n,
      },
    ]);
    const movs = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    // La devolución toda de contado no genera movimiento
    expect(movs).toHaveLength(1);
    expect(movs[0]).toMatchObject({ comprobanteId: 40, tipo: "HABER", monto: 10000, origenId: 8, vencimiento: null });
    // Pide el tipo 11 y su fila de origen
    const donde = llamadas[0].where.TipoComprobante.in as number[];
    expect(donde).toContain(T.DEVOLUCION);
    expect(donde).toContain(T.NOTA_CREDITO);
  });

  it("la NC sigue tomando su origen de la fila de la NC, no de la de devolución", async () => {
    const { db } = dbCon([
      {
        Id: 42n,
        TenantId: TENANT,
        TipoComprobante: T.NOTA_CREDITO,
        Fecha: f("2026-12-09"),
        FormaPago: [cc(700)],
        origenId: 9n,
      },
    ]);
    const movs = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    expect(movs[0]).toMatchObject({ tipo: "HABER", origenId: 9 });
  });

  it("de una venta mixta toma solo la parte en cuenta corriente", async () => {
    const { db } = dbCon([
      {
        Id: 40n,
        TenantId: TENANT,
        TipoComprobante: T.FACTURA_B,
        Fecha: f("2026-12-01"),
        FormaPago: [efectivo(20000), cc(30000)],
      },
    ]);
    const movs = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    expect(movs).toHaveLength(1);
    expect(movs[0].monto).toBe(30000);
  });

  it("una venta toda de contado no genera movimiento", async () => {
    const { db } = dbCon([
      { Id: 41n, TenantId: TENANT, TipoComprobante: T.FACTURA_B, Fecha: f("2026-12-01"), FormaPago: [efectivo(500)] },
    ]);
    expect((await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).size).toBe(0);
  });

  it("suma en un solo movimiento las varias formas de pago en cuenta corriente de un comprobante", async () => {
    const { db } = dbCon([
      {
        Id: 50n,
        TenantId: TENANT,
        TipoComprobante: T.FACTURA_A,
        Fecha: f("2026-12-01"),
        FormaPago: [cc(10000.1), cc(20000.2), efectivo(1)],
      },
    ]);
    const movs = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    expect(movs).toHaveLength(1);
    expect(movs[0].monto).toBe(30000.3);
  });

  it("el vencimiento sale de la columna @db.Date sin correrse un día (PD3)", async () => {
    const { db } = dbCon([
      {
        Id: 60n,
        TenantId: TENANT,
        TipoComprobante: T.FACTURA_B,
        Fecha: f("2026-12-01"),
        FormaPago: [cc(100)],
        FechaVencimientoPago: dia("2026-12-16"),
      },
      { Id: 61n, TenantId: TENANT, TipoComprobante: T.FACTURA_B, Fecha: f("2026-12-02"), FormaPago: [cc(100)] },
    ]);
    const movs = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    expect(movs.map((m) => m.vencimiento)).toEqual(["2026-12-16", null]);
  });

  it("filtra por comercio y excluye los eliminados (R7)", async () => {
    const { db, llamadas } = dbCon([
      { Id: 70n, TenantId: TENANT, TipoComprobante: T.FACTURA_B, Fecha: f("2026-12-01"), FormaPago: [cc(100)] },
      // Otro comercio, mismo cliente (id repetido a propósito)
      { Id: 71n, TenantId: 2n, TipoComprobante: T.FACTURA_B, Fecha: f("2026-12-01"), FormaPago: [cc(999)] },
      {
        Id: 72n,
        TenantId: 2n,
        TipoComprobante: T.CUENTA_CORRIENTE_CLIENTE,
        Fecha: f("2026-12-01"),
        Total: 999,
        cobro: { ClienteId: CLIENTE },
      },
      {
        Id: 73n,
        TenantId: TENANT,
        EstaEliminado: true,
        TipoComprobante: T.FACTURA_B,
        Fecha: f("2026-12-01"),
        FormaPago: [cc(888)],
      },
      {
        Id: 74n,
        TenantId: TENANT,
        EstaEliminado: true,
        TipoComprobante: T.CUENTA_CORRIENTE_CLIENTE,
        Fecha: f("2026-12-01"),
        Total: 888,
        cobro: { ClienteId: CLIENTE },
      },
    ]);
    const movs = (await leerMovimientosCtaCte(db, TENANT, [CLIENTE])).get("10")!;
    expect(movs.map((m) => m.comprobanteId)).toEqual([70]);
    // Las dos consultas llevan el TenantId y excluyen eliminados
    expect(llamadas).toHaveLength(2);
    for (const l of llamadas) {
      expect(l.where.TenantId).toBe(TENANT);
      expect(l.where.EstaEliminado).toBe(false);
    }
  });

  it("R14: no mira ActivarCtaCte ni consulta clientes (solo lee comprobantes)", async () => {
    const { db, llamadas } = dbCon([
      { Id: 80n, TenantId: TENANT, TipoComprobante: T.FACTURA_B, Fecha: f("2026-12-01"), FormaPago: [cc(40000)] },
    ]);
    const r = await leerMovimientosCtaCte(db, TENANT, [CLIENTE]);
    expect(r.get("10")).toHaveLength(1);
    const texto = JSON.stringify(llamadas, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(texto).not.toContain("ActivarCtaCte");
    expect(texto).not.toContain("Persona_Cliente");
  });

  it("lee por lotes: dos consultas para varios clientes, separados por cliente (PD2)", async () => {
    const { db, findMany } = dbCon([
      { Id: 90n, TenantId: TENANT, TipoComprobante: T.FACTURA_B, Fecha: f("2026-12-01"), FormaPago: [cc(100, 10n)] },
      { Id: 91n, TenantId: TENANT, TipoComprobante: T.FACTURA_B, Fecha: f("2026-12-01"), FormaPago: [cc(200, 11n)] },
      { Id: 92n, TenantId: TENANT, TipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, Fecha: f("2026-12-02"), Total: 50, cobro: { ClienteId: 11n } },
      // Cliente que no se pidió
      { Id: 93n, TenantId: TENANT, TipoComprobante: T.FACTURA_B, Fecha: f("2026-12-01"), FormaPago: [cc(300, 99n)] },
    ]);
    const r = await leerMovimientosCtaCte(db, TENANT, [10n, 11n, 12n, 10n]);
    expect(findMany).toHaveBeenCalledTimes(2);
    expect([...r.keys()].sort()).toEqual(["10", "11"]);
    expect(r.get("10")!.map((m) => m.monto)).toEqual([100]);
    expect(r.get("11")!.map((m) => `${m.tipo}:${m.monto}`).sort()).toEqual(["DEBE:200", "HABER:50"]);
  });

  it("acepta el cliente de Prisma o una transacción (tipo)", () => {
    // Chequeo de tipos: el cliente real de la app sirve como `db`
    const aceptaPrisma = (db: typeof prismaReal): DbCtaCte => db;
    expect(typeof aceptaPrisma).toBe("function");
  });
});

describe("estadoDeClientes", () => {
  it("un cliente sin movimientos devuelve el estado vacío con saldo 0", async () => {
    const { db } = dbCon([]);
    const r = await estadoDeClientes(db, TENANT, [CLIENTE], "2026-12-28");
    expect(r.get("10")).toEqual({
      saldo: 0,
      vencido: 0,
      diasAtraso: 0,
      pendientes: [],
      estadosPago: [],
      enEspera: 0,
    });
  });

  it("calcula saldo, vencido y días de atraso (escenario de la spec: cobros a lo más viejo)", async () => {
    const { db } = dbCon([
      {
        Id: 1n,
        TenantId: TENANT,
        TipoComprobante: T.FACTURA_B,
        Fecha: f("2026-11-01"),
        FormaPago: [cc(50000)],
        FechaVencimientoPago: dia("2026-11-16"),
      },
      {
        Id: 2n,
        TenantId: TENANT,
        TipoComprobante: T.FACTURA_B,
        Fecha: f("2026-12-01"),
        FormaPago: [cc(85000)],
        FechaVencimientoPago: dia("2026-12-16"),
      },
      { Id: 3n, TenantId: TENANT, TipoComprobante: T.CUENTA_CORRIENTE_CLIENTE, Fecha: f("2026-11-20"), Total: 50000, cobro: { ClienteId: CLIENTE } },
    ]);
    const e = (await estadoDeClientes(db, TENANT, [CLIENTE], "2026-12-28")).get("10")!;
    expect(e.saldo).toBe(85000);
    expect(e.vencido).toBe(85000);
    expect(e.diasAtraso).toBe(12);
  });

  it("devuelve una entrada por cada cliente pedido, tenga o no movimientos", async () => {
    const { db } = dbCon([
      { Id: 1n, TenantId: TENANT, TipoComprobante: T.REMITO, Fecha: f("2026-12-01"), FormaPago: [cc(40000, 10n)] },
    ]);
    const r = await estadoDeClientes(db, TENANT, [10n, 11n], "2026-12-28");
    expect(r.get("10")!.saldo).toBe(40000);
    expect(r.get("11")!.saldo).toBe(0);
  });
});

describe("estadoDeClientes con una Devolución (escenario 2 de SPEC-COMP-003)", () => {
  it("presupuesto de 50.000 a cuenta corriente + deuda más vieja: devolver 10.000 baja ese presupuesto a 40.000 y la vieja no cambia", async () => {
    const VIEJA = 1n;
    const PRESUPUESTO = 2n;
    const { db } = dbCon([
      {
        Id: VIEJA,
        TenantId: TENANT,
        TipoComprobante: T.FACTURA_B,
        Fecha: f("2026-10-01"),
        FormaPago: [cc(30000)],
        FechaVencimientoPago: dia("2026-10-16"),
      },
      {
        Id: PRESUPUESTO,
        TenantId: TENANT,
        TipoComprobante: T.PRESUPUESTO,
        Fecha: f("2026-12-01"),
        FormaPago: [cc(50000)],
        FechaVencimientoPago: dia("2026-12-16"),
      },
      {
        Id: 3n,
        TenantId: TENANT,
        TipoComprobante: T.DEVOLUCION,
        Fecha: f("2026-12-10"),
        FormaPago: [cc(10000)],
        origenId: PRESUPUESTO,
      },
    ]);
    const e = (await estadoDeClientes(db, TENANT, [CLIENTE], "2026-12-28")).get("10")!;
    const pend = (id: bigint) => e.estadosPago.find((x) => x.comprobanteId === Number(id))!;
    expect(pend(PRESUPUESTO)).toMatchObject({ pendiente: 40000, estado: "PARCIAL" });
    expect(pend(VIEJA)).toMatchObject({ pendiente: 30000, estado: "PENDIENTE" });
    expect(e.saldo).toBe(70000);
  });
});

describe("hoyArgentina", () => {
  it("cuenta el día en hora Argentina, no en UTC", () => {
    // 01:00 UTC del 15/12 son las 22:00 del 14/12 en Argentina
    expect(hoyArgentina(new Date("2026-12-15T01:00:00Z"))).toBe("2026-12-14");
    expect(hoyArgentina(new Date("2026-12-15T04:00:00Z"))).toBe("2026-12-15");
  });
});
