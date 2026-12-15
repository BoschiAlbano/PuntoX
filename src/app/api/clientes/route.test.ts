/**
 * Tests para la API de clientes (GET, POST, PATCH).
 * Estructura de referencia: src/app/api/marcas/route.test.ts
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import {
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { crearComprobanteSimulado } from "@/lib/cuentaCorriente/dbSimulada.testutil";

// Transacción simulada: lo que se escribe en Persona y Persona_Cliente
const tx = vi.hoisted(() => ({
  persona: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
  persona_Cliente: { create: vi.fn(), update: vi.fn() },
}));

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    persona: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
    localidad: { findFirst: vi.fn() },
    condicionIva: { findFirst: vi.fn() },
    // El saldo sale de src/lib/cuentaCorriente (lee solo comprobantes)
    comprobante: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/pagination", () => ({
  parsePaginationParams: vi.fn(() => ({ page: 1, limit: 20, skip: 0 })),
  createPaginationResponse: vi.fn((data: unknown[], total: number) => ({
    data,
    pagination: {
      page: 1,
      limit: 20,
      total,
      totalPages: total ? 1 : 0,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  })),
}));

const sesion = () =>
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 1,
    usuarioId: 1,
    user: {} as any,
    sucursalId: 0,
    isSuperAdmin: false,
    permissions: ["clientes"],
  } as any);

const f = (dia: string) => new Date(`${dia}T15:00:00Z`);
const cc = (monto: number, clienteId = 7n) => ({
  TipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
  Monto: monto,
  ClienteId: clienteId,
});

describe("GET /api/clientes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.comprobante.findMany).mockResolvedValue([]);
  });

  it("retorna 403 si no tiene permiso CLIENTES", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/clientes");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 200 con data y pagination cuando tiene permiso", async () => {
    sesion();
    vi.mocked(prisma.persona.count).mockResolvedValue(0);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([]);
    const req = new NextRequest("http://localhost:3000/api/clientes");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.data).toBeDefined();
    expect(data.pagination).toBeDefined();
    expect(Array.isArray(data.data)).toBe(true);
  });

  it("calcula SaldoCtaCte como ventas a cuenta menos cobros (cálculo único)", async () => {
    sesion();
    vi.mocked(prisma.persona.count).mockResolvedValue(1);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([
      { Id: 7n, Nombre: "Ana", Apellido: "Paz", LocalidadId: 1n },
    ] as any);
    const sim = crearComprobanteSimulado([
      { Id: 1n, TenantId: 1n, TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B, Fecha: f("2026-12-01"), FormaPago: [cc(1000)] },
      { Id: 2n, TenantId: 1n, TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B, Fecha: f("2026-12-02"), FormaPago: [cc(500.5)] },
      { Id: 3n, TenantId: 1n, TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE, Fecha: f("2026-12-03"), Total: 300, cobro: { ClienteId: 7n } },
    ]);
    vi.mocked(prisma.comprobante.findMany).mockImplementation(sim.findMany as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/clientes"));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.data[0].SaldoCtaCte).toBe(1200.5);
    expect(data.data[0].VencidoCtaCte).toBe(0);
    expect(data.data[0].DiasAtrasoCtaCte).toBe(0);
  });

  it("la Nota de Crédito a cuenta corriente resta de la deuda (Q2)", async () => {
    sesion();
    vi.mocked(prisma.persona.count).mockResolvedValue(1);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([
      { Id: 7n, Nombre: "Ana", Apellido: "Paz", LocalidadId: 1n },
    ] as any);
    const sim = crearComprobanteSimulado([
      { Id: 1n, TenantId: 1n, TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B, Fecha: f("2026-12-01"), FormaPago: [cc(1000)] },
      { Id: 2n, TenantId: 1n, TipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO, Fecha: f("2026-12-02"), FormaPago: [cc(300)], origenId: 1n },
    ]);
    vi.mocked(prisma.comprobante.findMany).mockImplementation(sim.findMany as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/clientes"));
    const data = await res.json();
    // Antes sumaba la NC como deuda (1300); ahora la resta
    expect(data.data[0].SaldoCtaCte).toBe(700);
  });

  it("devuelve vencido y días de atraso de una factura con vencimiento pasado", async () => {
    sesion();
    vi.mocked(prisma.persona.count).mockResolvedValue(1);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([
      { Id: 7n, Nombre: "Ana", Apellido: "Paz", LocalidadId: 1n },
    ] as any);
    const sim = crearComprobanteSimulado([
      {
        Id: 1n,
        TenantId: 1n,
        TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
        Fecha: f("2020-01-01"),
        FechaVencimientoPago: new Date("2020-01-10T00:00:00.000Z"),
        FormaPago: [cc(800)],
      },
    ]);
    vi.mocked(prisma.comprobante.findMany).mockImplementation(sim.findMany as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/clientes"));
    const data = await res.json();
    expect(data.data[0].SaldoCtaCte).toBe(800);
    expect(data.data[0].VencidoCtaCte).toBe(800);
    expect(data.data[0].DiasAtrasoCtaCte).toBeGreaterThan(365);
  });

  it("el saldo se lee solo del comercio de la sesión y de los clientes de la página", async () => {
    sesion();
    vi.mocked(prisma.persona.count).mockResolvedValue(2);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([
      { Id: 7n, Nombre: "Ana", Apellido: "Paz", LocalidadId: 1n },
      { Id: 8n, Nombre: "Beto", Apellido: "Paz", LocalidadId: 1n },
    ] as any);
    const sim = crearComprobanteSimulado([
      // Mismo cliente pero de otro comercio: no cuenta
      { Id: 1n, TenantId: 2n, TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B, Fecha: f("2026-12-01"), FormaPago: [cc(999)] },
    ]);
    vi.mocked(prisma.comprobante.findMany).mockImplementation(sim.findMany as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/clientes"));
    const data = await res.json();
    expect(data.data.map((c: any) => c.SaldoCtaCte)).toEqual([0, 0]);
    expect(sim.llamadas.length).toBeGreaterThan(0);
    for (const llamada of sim.llamadas) {
      expect(llamada.where.TenantId).toBe(1n);
    }
  });

  it("incluye DiasPlazoPago de Persona_Cliente en lo que pide a la base", async () => {
    sesion();
    vi.mocked(prisma.persona.count).mockResolvedValue(0);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([]);
    await GET(new NextRequest("http://localhost:3000/api/clientes"));
    const args = vi.mocked(prisma.persona.findMany).mock.calls[0][0] as any;
    expect(args.select.Persona_Cliente.select.DiasPlazoPago).toBe(true);
  });
});

describe("POST /api/clientes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 403 si no tiene permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/clientes", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 400 con error y details cuando el body es inválido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["clientes"],
    });
    const req = new NextRequest("http://localhost:3000/api/clientes", {
      method: "POST",
      body: JSON.stringify({
        Nombre: "",
        Apellido: "X",
        Direccion: "Y",
        Mail: "a@b.com",
        LocalidadId: 1,
        CondicionIvaId: 1,
      }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBe("Datos inválidos");
    expect(data.details).toBeDefined();
    expect(Array.isArray(data.details)).toBe(true);
  });
});

describe("GET /api/clientes?Id= (pantalla de edición)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.comprobante.findMany).mockResolvedValue([]);
  });

  it("devuelve el DiasPlazoPago del cliente", async () => {
    sesion();
    vi.mocked(prisma.persona.count).mockResolvedValue(1);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([
      {
        Id: 77n,
        Nombre: "Ana",
        Apellido: "Paz",
        LocalidadId: 1n,
        Persona_Cliente: { ActivarCtaCte: true, DiasPlazoPago: 30 },
      },
    ] as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/clientes?Id=77"));
    const data = await res.json();
    expect(data.data[0].Persona_Cliente.DiasPlazoPago).toBe(30);
  });

  it("filtra por ese registro, aunque esté inactivo", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, user: {} } as any);
    vi.mocked(prisma.persona.count).mockResolvedValue(0);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([]);
    await GET(new NextRequest("http://localhost:3000/api/clientes?Id=77"));
    const where = vi.mocked(prisma.persona.findMany).mock.calls[0][0]!.where!;
    expect(where).toMatchObject({ Id: 77n, TenantId: 1n });
    expect(where).not.toHaveProperty("EstaEliminado");
  });
});

const cuerpoAlta = (extra: Record<string, unknown> = {}) => ({
  Nombre: "Ana",
  Apellido: "Paz",
  Direccion: "Calle 1",
  Mail: "ana@test.com",
  LocalidadId: 1,
  CondicionIvaId: 1,
  ...extra,
});

const postAlta = (body: unknown) =>
  POST(
    new NextRequest("http://localhost:3000/api/clientes", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );

/** Prepara las validaciones previas del alta y la lectura final. */
function prepararAlta() {
  sesion();
  vi.mocked(prisma.localidad.findFirst).mockResolvedValue({ Id: 1n } as any);
  vi.mocked(prisma.condicionIva.findFirst).mockResolvedValue({ Id: 1n } as any);
  vi.mocked(prisma.persona.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
  tx.persona.create.mockResolvedValue({ Id: 50n });
  tx.persona.findUnique.mockImplementation(async () => ({
    Id: 50n,
    Nombre: "Ana",
    Apellido: "Paz",
    Mail: "ana@test.com",
    LocalidadId: 1n,
    Persona_Cliente: {
      CondicionIvaId: 1n,
      ActivarCtaCte: true,
      DiasPlazoPago:
        tx.persona_Cliente.create.mock.calls.at(-1)?.[0].data.DiasPlazoPago ?? null,
    },
  }));
}

describe("POST /api/clientes: plazo de pago (D1, PD7)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prepararAlta();
  });

  it.each([0, 30, 365])("acepta un plazo de %i días con cuenta corriente", async (dias) => {
    const res = await postAlta(cuerpoAlta({ ActivarCtaCte: true, DiasPlazoPago: dias }));
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(tx.persona_Cliente.create.mock.calls[0][0].data.DiasPlazoPago).toBe(dias);
    expect(data.cliente.diasPlazoPago).toBe(dias);
  });

  it.each([null, ""])("el plazo vacío (%j) se guarda como null", async (vacio) => {
    const res = await postAlta(cuerpoAlta({ ActivarCtaCte: true, DiasPlazoPago: vacio }));
    expect(res.status).toBe(201);
    expect(tx.persona_Cliente.create.mock.calls[0][0].data.DiasPlazoPago).toBeNull();
  });

  it("sin plazo en el body el alta queda sin plazo", async () => {
    const res = await postAlta(cuerpoAlta({ ActivarCtaCte: true }));
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(tx.persona_Cliente.create.mock.calls[0][0].data.DiasPlazoPago).toBeNull();
    expect(data.cliente.diasPlazoPago).toBeNull();
  });

  it.each([366, -1, 1.5, "30", "abc"])("rechaza el plazo %j", async (dias) => {
    const res = await postAlta(cuerpoAlta({ ActivarCtaCte: true, DiasPlazoPago: dias }));
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBe("Datos inválidos");
    expect(tx.persona_Cliente.create).not.toHaveBeenCalled();
  });

  it("rechaza un plazo sin cuenta corriente activada", async () => {
    const res = await postAlta(cuerpoAlta({ ActivarCtaCte: false, DiasPlazoPago: 30 }));
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toMatch(/cuenta corriente/i);
    expect(tx.persona_Cliente.create).not.toHaveBeenCalled();
  });

  it("rechaza un plazo si el body no trae ActivarCtaCte (queda apagada)", async () => {
    const res = await postAlta(cuerpoAlta({ DiasPlazoPago: 0 }));
    expect(res.status).toBe(400);
    expect(tx.persona_Cliente.create).not.toHaveBeenCalled();
  });

  it("rechaza un plazo en el Consumidor Final", async () => {
    const res = await postAlta(
      cuerpoAlta({ Nombre: "Consumidor", Apellido: "Final", ActivarCtaCte: true, DiasPlazoPago: 30 }),
    );
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toMatch(/Consumidor Final/);
    expect(tx.persona_Cliente.create).not.toHaveBeenCalled();
  });

  it("el alta sin cuenta corriente ni plazo sigue funcionando", async () => {
    const res = await postAlta(cuerpoAlta());
    expect(res.status).toBe(201);
    expect(tx.persona_Cliente.create.mock.calls[0][0].data.DiasPlazoPago).toBeNull();
  });
});

const patch = (body: unknown) =>
  PATCH(
    new NextRequest("http://localhost:3000/api/clientes", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  );

/** Cliente existente con la cuenta corriente `activa` y el nombre dado. */
function prepararEdicion(activa: boolean, nombre = "Ana", apellido = "Paz") {
  sesion();
  vi.mocked(prisma.persona.findFirst).mockResolvedValue({
    Id: 50n,
    Nombre: nombre,
    Apellido: apellido,
    Persona_Cliente: { Id: 50n, ActivarCtaCte: activa },
  } as any);
  vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
  tx.persona.findUnique.mockResolvedValue({
    Id: 50n,
    Nombre: nombre,
    Apellido: apellido,
    LocalidadId: 1n,
    Persona_Cliente: { CondicionIvaId: 1n, ActivarCtaCte: activa, DiasPlazoPago: 15 },
  });
}

describe("PATCH /api/clientes: plazo de pago (D1, PD7)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("guarda el plazo en un cliente con cuenta corriente guardada (sin ActivarCtaCte en el body)", async () => {
    prepararEdicion(true);
    const res = await patch({ Id: 50, DiasPlazoPago: 15 });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(tx.persona_Cliente.update.mock.calls[0][0].data.DiasPlazoPago).toBe(15);
    expect(data.cliente.diasPlazoPago).toBe(15);
  });

  it("acepta 0 (contado) y 365", async () => {
    prepararEdicion(true);
    expect((await patch({ Id: 50, DiasPlazoPago: 0 })).status).toBe(200);
    expect(tx.persona_Cliente.update.mock.calls[0][0].data.DiasPlazoPago).toBe(0);
    expect((await patch({ Id: 50, DiasPlazoPago: 365 })).status).toBe(200);
  });

  it("el plazo null limpia el plazo", async () => {
    prepararEdicion(true);
    const res = await patch({ Id: 50, DiasPlazoPago: null });
    expect(res.status).toBe(200);
    expect(tx.persona_Cliente.update.mock.calls[0][0].data.DiasPlazoPago).toBeNull();
  });

  it.each([366, -1, 2.5])("rechaza el plazo %j", async (dias) => {
    prepararEdicion(true);
    const res = await patch({ Id: 50, DiasPlazoPago: dias });
    expect(res.status).toBe(400);
    expect(tx.persona_Cliente.update).not.toHaveBeenCalled();
  });

  it("rechaza un plazo si la cuenta corriente guardada está apagada", async () => {
    prepararEdicion(false);
    const res = await patch({ Id: 50, DiasPlazoPago: 30 });
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toMatch(/cuenta corriente/i);
    expect(tx.persona_Cliente.update).not.toHaveBeenCalled();
  });

  it("rechaza un plazo si el mismo body apaga la cuenta corriente", async () => {
    prepararEdicion(true);
    const res = await patch({ Id: 50, ActivarCtaCte: false, DiasPlazoPago: 30 });
    expect(res.status).toBe(400);
    expect(tx.persona_Cliente.update).not.toHaveBeenCalled();
  });

  it("acepta activar la cuenta corriente y cargar el plazo en el mismo body", async () => {
    prepararEdicion(false);
    const res = await patch({ Id: 50, ActivarCtaCte: true, DiasPlazoPago: 30 });
    expect(res.status).toBe(200);
    const data = tx.persona_Cliente.update.mock.calls[0][0].data;
    expect(data.ActivarCtaCte).toBe(true);
    expect(data.DiasPlazoPago).toBe(30);
  });

  it("rechaza un plazo en el Consumidor Final", async () => {
    prepararEdicion(true, "Consumidor", "Final");
    const res = await patch({ Id: 50, DiasPlazoPago: 30 });
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toMatch(/Consumidor Final/);
    expect(tx.persona_Cliente.update).not.toHaveBeenCalled();
  });

  it("apagar la cuenta corriente borra el plazo", async () => {
    prepararEdicion(true);
    const res = await patch({ Id: 50, ActivarCtaCte: false });
    expect(res.status).toBe(200);
    const data = tx.persona_Cliente.update.mock.calls[0][0].data;
    expect(data.ActivarCtaCte).toBe(false);
    expect(data.DiasPlazoPago).toBeNull();
  });

  it("editar otros datos de un cliente sin cuenta corriente no toca el plazo", async () => {
    prepararEdicion(false);
    const res = await patch({ Id: 50, Nombre: "Ana María" });
    expect(res.status).toBe(200);
    expect(tx.persona_Cliente.update).not.toHaveBeenCalled();
  });

  it("busca el cliente en el comercio de la sesión", async () => {
    prepararEdicion(true);
    await patch({ Id: 50, DiasPlazoPago: 10 });
    const where = vi.mocked(prisma.persona.findFirst).mock.calls[0][0]!.where!;
    expect(where).toMatchObject({ Id: 50n, TenantId: 1n });
  });
});
