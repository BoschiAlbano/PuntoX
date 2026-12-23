/**
 * Tests del contexto de la fecha de entrega (SPEC-PROV-007, T04): localidad de entrega,
 * lectura de zonas/perfil/fechas, fecha para un pedido y corrimiento. Con Prisma mockeado.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  correrFechaSiHaceFalta,
  datosDeReparto,
  fechaADb,
  fechaDeDb,
  fechaParaPedido,
  localidadDeEntrega,
  type DbCorrimiento,
} from "./contexto";

const PROVEEDOR = 10;

// Lunes 14/12/2026, 12:00 hora Argentina (15:00 UTC)
const LUNES = new Date("2026-12-14T15:00:00Z");

const ZONA_CENTRO = {
  Id: 5n,
  Nombre: "Centro",
  DiasReparto: [2, 5], // martes y viernes
  Localidades: [{ LocalidadId: 100n }, { LocalidadId: 101n }],
};

const tx = {
  sucursal: { findFirst: vi.fn() },
  persona: { findFirst: vi.fn() },
  zonaReparto: { findMany: vi.fn() },
  perfilProveedor: { findUnique: vi.fn() },
  fechaSinReparto: { findMany: vi.fn() },
  pedidoB2B: { findFirst: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
  pedidoB2BEvento: { create: vi.fn() },
};
const db = tx as unknown as DbCorrimiento;

/** Pedido de la tienda 9 con sucursal 4, tal como lo lee `correrFechaSiHaceFalta`. */
function pedido(cambios: Record<string, unknown> = {}) {
  return {
    FormaEntrega: "REPARTO",
    SucursalEntregaId: 4n,
    PersonaClienteId: 9n,
    FechaEntregaEstimada: null,
    ZonaRepartoId: null,
    ...cambios,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  // La sucursal 4 y la persona 9 están en la localidad 100 (zona Centro)
  tx.sucursal.findFirst.mockResolvedValue({ LocalidadId: 100n });
  tx.persona.findFirst.mockResolvedValue({ LocalidadId: 100n });
  tx.zonaReparto.findMany.mockResolvedValue([ZONA_CENTRO]);
  tx.perfilProveedor.findUnique.mockResolvedValue({
    HorarioCorte: null,
    DiasPreparacion: 1,
    DiasEntregaFueraZona: null,
  });
  tx.fechaSinReparto.findMany.mockResolvedValue([]);
  tx.pedidoB2B.findFirst.mockResolvedValue(pedido());
  tx.pedidoB2B.updateMany.mockResolvedValue({ count: 1 });
  tx.pedidoB2B.count.mockResolvedValue(1);
  tx.pedidoB2BEvento.create.mockResolvedValue({ Id: 1n });
});

describe("fechaDeDb / fechaADb", () => {
  it("lee el @db.Date (medianoche UTC) sin correrlo de día", () => {
    expect(fechaDeDb(new Date("2026-12-15T00:00:00.000Z"))).toBe("2026-12-15");
  });

  it("null en un lado es null en el otro", () => {
    expect(fechaDeDb(null)).toBeNull();
    expect(fechaADb(null)).toBeNull();
  });

  it("arma el Date a medianoche UTC y vuelve igual", () => {
    const d = fechaADb("2026-12-15");
    expect(d.toISOString()).toBe("2026-12-15T00:00:00.000Z");
    expect(fechaDeDb(d)).toBe("2026-12-15");
  });
});

describe("localidadDeEntrega (D3)", () => {
  it("usa la localidad de la sucursal de entrega si la tiene", async () => {
    tx.sucursal.findFirst.mockResolvedValue({ LocalidadId: 200n });
    const r = await localidadDeEntrega(db, { sucursalEntregaId: 4n, personaClienteId: 9n });
    expect(r).toBe(200);
    expect(tx.sucursal.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 4n } })
    );
    expect(tx.persona.findFirst).not.toHaveBeenCalled();
  });

  it("si la sucursal no tiene localidad, usa la del cliente", async () => {
    tx.sucursal.findFirst.mockResolvedValue({ LocalidadId: null });
    tx.persona.findFirst.mockResolvedValue({ LocalidadId: 300n });
    const r = await localidadDeEntrega(db, { sucursalEntregaId: 4n, personaClienteId: 9n });
    expect(r).toBe(300);
    expect(tx.persona.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 9n } })
    );
  });

  it("si la sucursal no existe, usa la del cliente", async () => {
    tx.sucursal.findFirst.mockResolvedValue(null);
    tx.persona.findFirst.mockResolvedValue({ LocalidadId: 300n });
    expect(await localidadDeEntrega(db, { sucursalEntregaId: 4, personaClienteId: 9 })).toBe(300);
  });

  it("sin sucursal de entrega, usa la del cliente sin leer sucursales", async () => {
    tx.persona.findFirst.mockResolvedValue({ LocalidadId: 300n });
    const r = await localidadDeEntrega(db, { sucursalEntregaId: null, personaClienteId: 9n });
    expect(r).toBe(300);
    expect(tx.sucursal.findFirst).not.toHaveBeenCalled();
  });

  it("devuelve null si tampoco hay cliente", async () => {
    tx.persona.findFirst.mockResolvedValue(null);
    expect(await localidadDeEntrega(db, { sucursalEntregaId: null, personaClienteId: 9n })).toBeNull();
  });
});

describe("datosDeReparto", () => {
  it("lee solo zonas activas del proveedor y las devuelve con sus localidades", async () => {
    const r = await datosDeReparto(db, PROVEEDOR, LUNES);
    expect(tx.zonaReparto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: PROVEEDOR, EstaEliminado: false } })
    );
    expect(r.zonas).toEqual([
      { id: 5, nombre: "Centro", diasReparto: [2, 5], localidadIds: [100, 101] },
    ]);
  });

  it("sin perfil usa los valores por defecto", async () => {
    tx.perfilProveedor.findUnique.mockResolvedValue(null);
    const r = await datosDeReparto(db, PROVEEDOR, LUNES);
    expect(r.perfil).toEqual({ horarioCorte: null, diasPreparacion: 1, diasEntregaFueraZona: null });
  });

  it("con perfil lo trae tal cual", async () => {
    tx.perfilProveedor.findUnique.mockResolvedValue({
      HorarioCorte: "18:00",
      DiasPreparacion: 2,
      DiasEntregaFueraZona: 5,
    });
    const r = await datosDeReparto(db, PROVEEDOR, LUNES);
    expect(r.perfil).toEqual({ horarioCorte: "18:00", diasPreparacion: 2, diasEntregaFueraZona: 5 });
  });

  it("pide las fechas sin reparto desde hoy (hora AR) y las pasa a AAAA-MM-DD", async () => {
    // 23:30 del domingo 13/12 en Argentina ya es lunes 14 en UTC: "hoy" es el 13
    const domingoNoche = new Date("2026-12-14T02:30:00Z");
    tx.fechaSinReparto.findMany.mockResolvedValue([
      { Fecha: new Date("2026-12-25T00:00:00.000Z") },
      { Fecha: new Date("2027-01-01T00:00:00.000Z") },
    ]);
    const r = await datosDeReparto(db, PROVEEDOR, domingoNoche);
    const where = tx.fechaSinReparto.findMany.mock.calls[0][0].where;
    expect(where.TenantId).toBe(PROVEEDOR);
    expect((where.Fecha.gte as Date).toISOString()).toBe("2026-12-13T00:00:00.000Z");
    expect(r.fechasSinReparto).toEqual(["2026-12-25", "2027-01-01"]);
  });
});

describe("fechaParaPedido", () => {
  const args = {
    proveedorTenantId: PROVEEDOR,
    sucursalEntregaId: 4n,
    personaClienteId: 9n,
    ahora: LUNES,
  };

  it("con zona: primer día de reparto desde base + preparación, con fechaDb y zonaIdDb", async () => {
    const r = await fechaParaPedido(db, { ...args, formaEntrega: "REPARTO" });
    expect(r.tipo).toBe("ZONA");
    expect(r.fecha).toBe("2026-12-15"); // lunes 14 + 1 día de preparación = martes
    expect(r.zonaId).toBe(5);
    expect(r.fechaDb?.toISOString()).toBe("2026-12-15T00:00:00.000Z");
    expect(r.zonaIdDb).toBe(5n);
  });

  it("fuera de zona con días configurados: fecha aproximada sin zona", async () => {
    tx.sucursal.findFirst.mockResolvedValue({ LocalidadId: 999n });
    tx.perfilProveedor.findUnique.mockResolvedValue({
      HorarioCorte: null,
      DiasPreparacion: 1,
      DiasEntregaFueraZona: 3,
    });
    const r = await fechaParaPedido(db, args);
    expect(r.tipo).toBe("FUERA_DE_ZONA");
    expect(r.fecha).toBe("2026-12-17");
    expect(r.zonaIdDb).toBeNull();
    expect(r.fechaDb?.toISOString()).toBe("2026-12-17T00:00:00.000Z");
  });

  it("fuera de zona sin días configurados: sin fecha", async () => {
    tx.sucursal.findFirst.mockResolvedValue({ LocalidadId: 999n });
    const r = await fechaParaPedido(db, args);
    expect(r.tipo).toBe("SIN_FECHA");
    expect(r.fechaDb).toBeNull();
    expect(r.zonaIdDb).toBeNull();
  });

  it("sin zonas: sin fecha (R6)", async () => {
    tx.zonaReparto.findMany.mockResolvedValue([]);
    const r = await fechaParaPedido(db, args);
    expect(r.tipo).toBe("SIN_ZONAS");
    expect(r.fecha).toBeNull();
    expect(r.fechaDb).toBeNull();
    expect(r.zonaIdDb).toBeNull();
  });

  it("retiro: base + preparación, sin zona, aunque no haya zonas (D11)", async () => {
    tx.zonaReparto.findMany.mockResolvedValue([]);
    const r = await fechaParaPedido(db, { ...args, formaEntrega: "RETIRO" });
    expect(r.tipo).toBe("RETIRO");
    expect(r.fecha).toBe("2026-12-15");
    expect(r.zonaIdDb).toBeNull();
    expect(r.fechaDb?.toISOString()).toBe("2026-12-15T00:00:00.000Z");
  });

  it("respeta las fechas sin reparto del proveedor", async () => {
    tx.fechaSinReparto.findMany.mockResolvedValue([{ Fecha: new Date("2026-12-15T00:00:00.000Z") }]);
    const r = await fechaParaPedido(db, args);
    expect(r.fecha).toBe("2026-12-18"); // el martes 15 no reparte: viernes 18
  });
});

describe("correrFechaSiHaceFalta", () => {
  const args = { pedidoId: 77n, proveedorTenantId: PROVEEDOR, ahora: LUNES, usuarioId: 3n };

  it("relee el pedido del proveedor (R3: nada viene del llamador)", async () => {
    await correrFechaSiHaceFalta(db, args);
    expect(tx.pedidoB2B.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 77n, ProveedorTenantId: PROVEEDOR } })
    );
  });

  it("pedido inexistente o de otro proveedor: 404", async () => {
    tx.pedidoB2B.findFirst.mockResolvedValue(null);
    await expect(correrFechaSiHaceFalta(db, args)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("corre la fecha para adelante y registra FECHA_ENTREGA con el detalle", async () => {
    // El pedido tenía el viernes 11/12 y hoy da el martes 15/12
    tx.pedidoB2B.findFirst.mockResolvedValue(
      pedido({ FechaEntregaEstimada: new Date("2026-12-11T00:00:00.000Z"), ZonaRepartoId: 5n })
    );
    const r = await correrFechaSiHaceFalta(db, args);
    expect(r).toEqual({ cambio: true, anterior: "2026-12-11", nueva: "2026-12-15" });
    expect(tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
      where: { Id: 77n, ProveedorTenantId: PROVEEDOR },
      data: { FechaEntregaEstimada: new Date("2026-12-15T00:00:00.000Z"), ZonaRepartoId: 5n },
    });
    expect(tx.pedidoB2BEvento.create).toHaveBeenCalledTimes(1);
    expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      TenantId: PROVEEDOR,
      PedidoId: 77n,
      Accion: "FECHA_ENTREGA",
      UsuarioId: 3n,
      Detalle: "Del viernes 11/12 al martes 15/12",
    });
  });

  it("no adelanta la fecha (R5): si la nueva es anterior, no toca nada", async () => {
    // Guardada: viernes 18/12; hoy da el martes 15/12
    tx.pedidoB2B.findFirst.mockResolvedValue(
      pedido({ FechaEntregaEstimada: new Date("2026-12-18T00:00:00.000Z"), ZonaRepartoId: 5n })
    );
    const r = await correrFechaSiHaceFalta(db, args);
    expect(r).toEqual({ cambio: false, anterior: "2026-12-18", nueva: "2026-12-18" });
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("misma fecha: no cambia nada", async () => {
    tx.pedidoB2B.findFirst.mockResolvedValue(
      pedido({ FechaEntregaEstimada: new Date("2026-12-15T00:00:00.000Z"), ZonaRepartoId: 5n })
    );
    const r = await correrFechaSiHaceFalta(db, args);
    expect(r.cambio).toBe(false);
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("un pedido sin fecha que ahora tiene una la toma, con 'Sin fecha → …'", async () => {
    const r = await correrFechaSiHaceFalta(db, args);
    expect(r).toEqual({ cambio: true, anterior: null, nueva: "2026-12-15" });
    expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data.Detalle).toBe(
      "Sin fecha → martes 15/12"
    );
  });

  it("sin zonas y con reparto no hay fecha nueva: no cambia nada (R6)", async () => {
    tx.zonaReparto.findMany.mockResolvedValue([]);
    const r = await correrFechaSiHaceFalta(db, args);
    expect(r).toEqual({ cambio: false, anterior: null, nueva: null });
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("sin zonas y con fecha guardada, solo adelante no la borra", async () => {
    tx.zonaReparto.findMany.mockResolvedValue([]);
    tx.pedidoB2B.findFirst.mockResolvedValue(
      pedido({ FechaEntregaEstimada: new Date("2026-12-18T00:00:00.000Z") })
    );
    const r = await correrFechaSiHaceFalta(db, args);
    expect(r.cambio).toBe(false);
    expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
  });

  describe("soloAdelante = false (cambio de forma de entrega, D11)", () => {
    it("puede adelantar la fecha y registra el cambio", async () => {
      // Era reparto el viernes 18/12; pasa a retiro y da el martes 15/12 sin zona
      tx.pedidoB2B.findFirst.mockResolvedValue(
        pedido({
          FormaEntrega: "RETIRO",
          FechaEntregaEstimada: new Date("2026-12-18T00:00:00.000Z"),
          ZonaRepartoId: 5n,
        })
      );
      const r = await correrFechaSiHaceFalta(db, { ...args, soloAdelante: false });
      expect(r).toEqual({ cambio: true, anterior: "2026-12-18", nueva: "2026-12-15" });
      expect(tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
        where: { Id: 77n, ProveedorTenantId: PROVEEDOR },
        data: { FechaEntregaEstimada: new Date("2026-12-15T00:00:00.000Z"), ZonaRepartoId: null },
      });
      expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data.Detalle).toBe(
        "Del viernes 18/12 al martes 15/12"
      );
    });

    it("puede dejar el pedido sin fecha y lo dice en el historial", async () => {
      tx.zonaReparto.findMany.mockResolvedValue([]);
      tx.pedidoB2B.findFirst.mockResolvedValue(
        pedido({ FechaEntregaEstimada: new Date("2026-12-15T00:00:00.000Z") })
      );
      const r = await correrFechaSiHaceFalta(db, { ...args, soloAdelante: false });
      expect(r).toEqual({ cambio: true, anterior: "2026-12-15", nueva: null });
      expect(tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
        where: { Id: 77n, ProveedorTenantId: PROVEEDOR },
        data: { FechaEntregaEstimada: null, ZonaRepartoId: null },
      });
      expect(tx.pedidoB2BEvento.create.mock.calls[0][0].data.Detalle).toBe(
        "martes 15/12 → Sin fecha"
      );
    });

    it("misma fecha y misma zona: no hace nada", async () => {
      tx.pedidoB2B.findFirst.mockResolvedValue(
        pedido({ FechaEntregaEstimada: new Date("2026-12-15T00:00:00.000Z"), ZonaRepartoId: 5n })
      );
      const r = await correrFechaSiHaceFalta(db, { ...args, soloAdelante: false });
      expect(r.cambio).toBe(false);
      expect(tx.pedidoB2B.updateMany).not.toHaveBeenCalled();
      expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
    });

    it("misma fecha pero otra zona: actualiza la zona sin ensuciar el historial", async () => {
      tx.pedidoB2B.findFirst.mockResolvedValue(
        pedido({ FechaEntregaEstimada: new Date("2026-12-15T00:00:00.000Z"), ZonaRepartoId: null })
      );
      const r = await correrFechaSiHaceFalta(db, { ...args, soloAdelante: false });
      expect(r.cambio).toBe(false);
      expect(tx.pedidoB2B.updateMany).toHaveBeenCalledWith({
        where: { Id: 77n, ProveedorTenantId: PROVEEDOR },
        data: { ZonaRepartoId: 5n },
      });
      expect(tx.pedidoB2BEvento.create).not.toHaveBeenCalled();
    });
  });
});
