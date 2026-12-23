import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { sendEmail } from "@/lib/email/send";
import { destinatariosAdministradores } from "@/lib/email/destinatarios";
import { resumenVentas } from "@/lib/analiticas/ventas";
import { estadoDeClientes } from "@/lib/cuentaCorriente";
import type { EstadoCtaCte } from "@/lib/cuentaCorriente";
import {
  ENTIDAD_TIPO_RESUMEN,
  diaAnteriorArgentina,
  mensajeResumen,
  procesarResumenDiario,
} from "./diario";

vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: { findMany: vi.fn() },
    notificacion: { findFirst: vi.fn(), create: vi.fn() },
    caja: { count: vi.fn(), findMany: vi.fn() },
    persona: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }));
// El saldo y el vencido salen del cálculo único (tiene sus tests y el de R1)
vi.mock("@/lib/cuentaCorriente", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cuentaCorriente")>()),
  estadoDeClientes: vi.fn(),
}));
// Las ventas netas se calculan en lib/analiticas/ventas (tiene sus tests)
vi.mock("@/lib/analiticas/ventas", () => ({ resumenVentas: vi.fn() }));

const estado = (saldo: number, vencido = 0, diasAtraso = 0): EstadoCtaCte => ({
  saldo,
  vencido,
  diasAtraso,
  pendientes: [],
  estadosPago: [],
  enEspera: 0,
});
const persona = (id: bigint, nombre: string, apellido: string, limite?: number) => ({
  Id: id,
  Nombre: nombre,
  Apellido: apellido,
  Persona_Cliente: { TieneLimiteCompra: limite !== undefined, MontoMaximoCtaCte: limite ?? 0 },
});

const ventas = (ingresos: number, tickets: number) => ({
  ingresos,
  tickets,
  descuentos: 0,
  iva: 0,
  notasCredito: 0,
  notasDebito: 0,
  margen: 0,
});
vi.mock("@/lib/email/destinatarios", () => ({
  destinatariosAdministradores: vi.fn(),
}));

// 26/11/2026 07:00 ART = 10:00 UTC (hora del cron)
const AHORA = new Date("2026-11-26T10:00:00Z");

describe("diaAnteriorArgentina", () => {
  it("cubre el día anterior completo en hora Argentina", () => {
    const { fecha, desde, hasta } = diaAnteriorArgentina(AHORA);
    expect(fecha).toBe("2026-11-25");
    expect(desde.toISOString()).toBe("2026-11-25T03:00:00.000Z"); // 00:00 ART
    expect(hasta.toISOString()).toBe("2026-11-26T03:00:00.000Z"); // 00:00 ART del día siguiente
  });

  it("a las 23:30 ART (02:30 UTC del día siguiente) el 'ayer' sigue siendo correcto", () => {
    expect(diaAnteriorArgentina(new Date("2026-11-27T02:30:00Z")).fecha).toBe("2026-11-25");
  });

  it("cruza meses", () => {
    expect(diaAnteriorArgentina(new Date("2026-12-01T10:00:00Z")).fecha).toBe("2026-11-30");
  });
});

describe("mensajeResumen", () => {
  it("arma el texto según los datos", () => {
    expect(mensajeResumen({ ventasCount: 0, ventasTotal: 0, stockBajoCount: 0, cajasAbiertas: 0 })).toBe(
      "Sin ventas registradas.",
    );
    expect(
      mensajeResumen({ ventasCount: 3, ventasTotal: 1500.5, stockBajoCount: 2, cajasAbiertas: 1 }),
    ).toBe("3 ventas por $1.500,50. 2 productos con stock bajo. 1 caja sigue abierta.");
  });
});

describe("procesarResumenDiario", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.configuracion.findMany).mockResolvedValue([
      { TenantId: 5n, Tenant: { Nombre: "Kiosco Ana" } },
    ] as any);
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue(null);
    vi.mocked(resumenVentas).mockResolvedValue(ventas(1000, 4));
    // Única consulta SQL: stock bajo (el saldo sale del cálculo único)
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as any);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([] as any);
    vi.mocked(estadoDeClientes).mockResolvedValue(new Map());
    vi.mocked(prisma.caja.count).mockResolvedValue(0);
    vi.mocked(prisma.caja.findMany).mockResolvedValue([] as any);
    vi.mocked(destinatariosAdministradores).mockResolvedValue({
      adminIds: [10n],
      emails: ["duenio@kiosco.com"],
    });
    vi.mocked(sendEmail).mockResolvedValue({ ok: true, id: "em_1" });
  });

  it("filtra las ventas del día anterior y manda notificación + email", async () => {
    const res = await procesarResumenDiario(AHORA);

    expect(res).toEqual({ fecha: "2026-11-25", procesados: 1, emailsEnviados: 1, errores: 0 });
    const filtro = vi.mocked(resumenVentas).mock.calls[0][0] as any;
    expect(filtro.tenantId).toBe(5n);
    expect(filtro.fecha.gte.toISOString()).toBe("2026-11-25T03:00:00.000Z");
    expect(filtro.fecha.lt.toISOString()).toBe("2026-11-26T03:00:00.000Z");

    const notif = vi.mocked(prisma.notificacion.create).mock.calls[0][0].data as any;
    expect(notif).toMatchObject({
      TenantId: 5n,
      Titulo: "Resumen del 25/11/2026",
      EntidadTipo: ENTIDAD_TIPO_RESUMEN,
      EntidadId: "2026-11-25",
      Tipo: "INFO",
    });

    const email = vi.mocked(sendEmail).mock.calls[0][0];
    expect(email.to).toEqual(["duenio@kiosco.com"]);
    expect(email.subject).toBe("Resumen del 25/11/2026 · Kiosco Ana");
    expect(email.html).toContain("$1.000,00");
    expect(email.html).toContain("$250,00"); // ticket promedio
  });

  it("suma stock bajo, clientes sobre su límite y cajas con diferencia", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
      { nombre: "Coca 2L", sucursal: "Centro", stock: 1, minimo: 6, total: 7 },
      { nombre: "Yerba 1kg", sucursal: "Centro", stock: 2, minimo: 5, total: 7 },
    ] as any);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([persona(1n, "Juan", "Pérez", 10000)] as any);
    vi.mocked(estadoDeClientes).mockResolvedValue(new Map([["1", estado(15000)]]));
    vi.mocked(prisma.caja.findMany).mockResolvedValue([
      // esperado 1000 + 5000 − 0 = 6000; contado 5800 → faltan 200
      { MontoInicial: 1000, MontoCierre: 5800, TotalEntradaEfectivo: 5000, TotalSalidaEfectivo: 0, Sucursal: { Nombre: "Centro" } },
      // sin diferencia: no aparece
      { MontoInicial: 0, MontoCierre: 300, TotalEntradaEfectivo: 300, TotalSalidaEfectivo: 0, Sucursal: { Nombre: "Norte" } },
    ] as any);

    await procesarResumenDiario(AHORA);

    const notif = vi.mocked(prisma.notificacion.create).mock.calls[0][0].data as any;
    expect(notif.Mensaje).toBe(
      "4 ventas por $1.000,00. 7 productos con stock bajo. 1 cliente superó su límite de crédito. 1 caja cerró con diferencia.",
    );
    const html = vi.mocked(sendEmail).mock.calls[0][0].html;
    expect(html).toContain("Stock bajo (7)");
    expect(html).toContain("Coca 2L · Centro");
    expect(html).toContain("y 5 más");
    expect(html).toContain("Clientes sobre su límite de crédito (1)");
    expect(html).toContain("$15.000,00 / límite $10.000,00");
    expect(html).toContain("Cajas cerradas con diferencia (1)");
    expect(html).toContain("Faltan $200,00");
    expect(html).not.toContain("Norte");
  });

  describe("saldo con el cálculo único (SPEC-CTA-001)", () => {
    const html = () => vi.mocked(sendEmail).mock.calls[0][0].html;

    it("sin clientes con movimientos no calcula estados ni agrega secciones", async () => {
      await procesarResumenDiario(AHORA);

      expect(estadoDeClientes).not.toHaveBeenCalled();
      expect(html()).not.toContain("Clientes con deuda vencida");
      expect(html()).not.toContain("Clientes sobre su límite");
      const notif = vi.mocked(prisma.notificacion.create).mock.calls[0][0].data as any;
      expect(notif.Mensaje).toBe("4 ventas por $1.000,00.");
    });

    it("busca los clientes del comercio con movimientos y calcula con el día de hoy (Argentina)", async () => {
      vi.mocked(prisma.persona.findMany).mockResolvedValue([persona(1n, "Ana", "Gómez")] as any);
      vi.mocked(estadoDeClientes).mockResolvedValue(new Map([["1", estado(0)]]));

      await procesarResumenDiario(AHORA);

      const where = vi.mocked(prisma.persona.findMany).mock.calls[0][0]!.where as any;
      expect(where.TenantId).toBe(5n);
      expect(where.EstaEliminado).toBe(false);
      // No se filtra por ActivarCtaCte (R14)
      expect(JSON.stringify(where, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).not.toContain(
        "ActivarCtaCte",
      );
      expect(estadoDeClientes).toHaveBeenCalledWith(prisma, 5n, [1n], "2026-11-26");
    });

    it("la sección de límite usa el saldo único: la NC ya no suma deuda", async () => {
      vi.mocked(prisma.persona.findMany).mockResolvedValue([
        persona(1n, "Juan", "Pérez", 10000), // saldo 9.000 (tras NC): no supera
        persona(2n, "Ana", "Gómez", 10000), // 12.000: se pasa 2.000
        persona(3n, "Luis", "Paz", 5000), // 20.000: se pasa 15.000
        persona(4n, "Sin", "Límite"), // 99.000 pero sin límite
      ] as any);
      vi.mocked(estadoDeClientes).mockResolvedValue(
        new Map([
          ["1", estado(9000)],
          ["2", estado(12000)],
          ["3", estado(20000)],
          ["4", estado(99000)],
        ]),
      );

      await procesarResumenDiario(AHORA);

      expect(html()).toContain("Clientes sobre su límite de crédito (2)");
      // El que más se pasó va primero
      expect(html().indexOf("Luis Paz")).toBeGreaterThan(-1);
      expect(html().indexOf("Luis Paz")).toBeLessThan(html().indexOf("Ana Gómez"));
      expect(html()).toContain("$20.000,00 / límite $5.000,00");
      expect(html()).not.toContain("Juan Pérez");
      expect(html()).not.toContain("Sin Límite");
      const notif = vi.mocked(prisma.notificacion.create).mock.calls[0][0].data as any;
      expect(notif.Mensaje).toContain("2 clientes superaron su límite de crédito.");
    });

    it("lista los clientes con deuda vencida por días de atraso (desempate por monto) y entre límite y stock", async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { nombre: "Coca 2L", sucursal: null, stock: 1, minimo: 6, total: 1 },
      ] as any);
      vi.mocked(prisma.persona.findMany).mockResolvedValue([
        persona(1n, "Ana", "Reciente"),
        persona(2n, "Beto", "Antiguo"),
        persona(3n, "Carla", "Grande"),
        persona(4n, "Dani", "AlDia"),
      ] as any);
      vi.mocked(estadoDeClientes).mockResolvedValue(
        new Map([
          ["1", estado(1000, 1000, 3)],
          ["2", estado(5000, 5000, 40)],
          ["3", estado(90000, 90000, 3)],
          ["4", estado(2000, 0, 0)],
        ]),
      );

      await procesarResumenDiario(AHORA);

      const h = html();
      expect(h).toContain("Clientes con deuda vencida (3)");
      const orden = ["Beto Antiguo", "Carla Grande", "Ana Reciente"].map((n) => h.indexOf(n));
      expect(orden.every((i) => i > -1)).toBe(true);
      expect(orden).toEqual([...orden].sort((a, b) => a - b));
      expect(h).not.toContain("Dani AlDia");
      expect(h).toContain("$5.000,00 · 40 días de atraso");
      expect(h).toContain("$1.000,00 · 3 días de atraso");
      expect(h.indexOf("Clientes con deuda vencida")).toBeLessThan(h.indexOf("Stock bajo"));
    });

    it("con más de 5 clientes vencidos muestra los 5 más atrasados y 'y N más'", async () => {
      const ids = [1n, 2n, 3n, 4n, 5n, 6n, 7n];
      vi.mocked(prisma.persona.findMany).mockResolvedValue(ids.map((i) => persona(i, `Cliente${i}`, "X")) as any);
      vi.mocked(estadoDeClientes).mockResolvedValue(
        new Map(ids.map((i) => [i.toString(), estado(100, 100, Number(i))])),
      );

      await procesarResumenDiario(AHORA);

      const h = html();
      expect(h).toContain("Clientes con deuda vencida (7)");
      expect(h).toContain("Cliente7 X");
      expect(h).toContain("Cliente3 X");
      expect(h).not.toContain("Cliente2 X");
      expect(h).not.toContain("Cliente1 X");
      expect(h).toContain("y 2 más");
    });
  });

  it("sin ventas crea la notificación pero no manda email", async () => {
    vi.mocked(resumenVentas).mockResolvedValue(ventas(0, 0));
    const res = await procesarResumenDiario(AHORA);
    expect(prisma.notificacion.create).toHaveBeenCalledTimes(1);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(res.emailsEnviados).toBe(0);
  });

  it("no repite si ya se generó el resumen de ese día", async () => {
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue({ Id: 1n } as any);
    const res = await procesarResumenDiario(AHORA);
    expect(res.procesados).toBe(0);
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("solo procesa comercios activos con el resumen activado", async () => {
    await procesarResumenDiario(AHORA);
    expect(prisma.configuracion.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          NotificacionesResumenDiario: true,
          EstaEliminado: false,
          Tenant: { EstaActivo: true, EstaEliminado: false },
        },
      }),
    );
  });

  it("un error en un comercio no frena a los demás", async () => {
    vi.mocked(prisma.configuracion.findMany).mockResolvedValue([
      { TenantId: 5n, Tenant: { Nombre: "A" } },
      { TenantId: 6n, Tenant: { Nombre: "B" } },
    ] as any);
    vi.mocked(resumenVentas)
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce(ventas(10, 1));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await procesarResumenDiario(AHORA);
    expect(res).toMatchObject({ procesados: 1, errores: 1 });
    errorSpy.mockRestore();
  });
});
