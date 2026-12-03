/**
 * Tests para la API de comprobantes (GET, POST).
 * Estructura de referencia: src/app/api/marcas/route.test.ts
 * Usa getAuthContext para autenticación.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import {
  autorizarComprobante,
  isFacturacionElectronicaHabilitada,
} from "@/lib/services/facturacion.service";
import { datosImpresionDeComprobanteONulo } from "@/lib/comprobantes/datosImpresion";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
// Se mockea solo la lectura de los datos de impresión (tiene su propio test);
// el resto del módulo sigue real porque lo usan la leyenda y los servicios.
vi.mock("@/lib/comprobantes/datosImpresion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/comprobantes/datosImpresion")>()),
  datosImpresionDeComprobanteONulo: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    comprobante: { findUnique: vi.fn(), findFirst: vi.fn() },
    usuario: { findFirst: vi.fn() },
    articulo: { findMany: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn() },
    persona: { findUnique: vi.fn(), findFirst: vi.fn() },
    facturaElectronica: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/errors/handler", () => ({
  handleError: vi.fn((error: unknown) => {
    const msg = error instanceof PermisoError ? error.message : "Error interno";
    const status = error instanceof PermisoError ? error.status : 500;
    return new Response(JSON.stringify({ error: msg }), { status });
  }),
}));

const authOk = {
  user: { id: "auth-1" },
  tenantId: 1,
};

describe("GET /api/comprobantes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 401 si no está autenticado", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("No autenticado", 401),
    );
    const req = new NextRequest("http://localhost:3000/api/comprobantes");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(401);
    expect(data.error ?? data.message).toBeDefined();
  });

  it("retorna 400 cuando no se envía id", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    const req = new NextRequest("http://localhost:3000/api/comprobantes");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBe("ID requerido");
  });

  it("retorna 404 cuando el comprobante no existe", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/comprobantes?id=99");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(404);
    expect(data.error).toBe("Comprobante no encontrado");
  });

  it("retorna 200 con comprobante cuando existe", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    const comprobante = {
      Id: 1,
      TenantId: 1,
      Numero: "0001-00001234",
      TipoComprobante: 1,
      Total: 100,
      Fecha: new Date("2025-01-01"),
      Comprobante_Factura: null,
      Comprobante_CuentaCorriente: null,
    };
    vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(
      comprobante as any,
    );
    const req = new NextRequest("http://localhost:3000/api/comprobantes?id=1");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.Id).toBe(1);
    expect(data.Numero).toBe("0001-00001234");
  });
});

/** Datos de impresión como los devuelve el módulo (SPEC-COMP-001). */
const datosImpresionFalsos = {
  version: 1 as const,
  tomadaEn: "2026-12-03T12:00:00.000Z",
  emisor: {
    razonSocial: "Kiosco SRL",
    nombreFantasia: "El Kiosco",
    cuit: "30712345678",
    condicionIva: "IVA Responsable Inscripto",
    ingresosBrutos: null,
    inicioActividades: "2020-03-15",
    domicilio: "Av. Siempre Viva 742",
    telefono: null,
  },
  sucursal: null,
  receptor: null,
  leyendaFiscal: null,
  pie: "Gracias por su compra",
  origen: "EMISION" as const,
};

describe("GET /api/comprobantes?id= — datosImpresion (Tarea 5)", () => {
  beforeEach(() => vi.clearAllMocks());

  const comprobanteBase = {
    Id: 5,
    TenantId: 7,
    Numero: "0001-00001234",
    TipoComprobante: 2,
    Total: 100,
    Fecha: new Date("2025-01-01"),
    Comprobante_Factura: null,
    Comprobante_CuentaCorriente: null,
  };

  it("devuelve datosImpresion tal como lo da el módulo, con su origen", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, tenantId: 7 } as any);
    vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobanteBase as any);
    vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(datosImpresionFalsos);

    const res = await GET(new NextRequest("http://localhost:3000/api/comprobantes?id=5"));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.datosImpresion).toEqual(datosImpresionFalsos);
    expect(data.datosImpresion.origen).toBe("EMISION");
  });

  it("pide los datos con el Id del comprobante y el tenantId de la sesión (R7)", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, tenantId: 7 } as any);
    vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobanteBase as any);
    vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(datosImpresionFalsos);

    // Un tenantId en la URL no tiene que influir
    await GET(
      new NextRequest("http://localhost:3000/api/comprobantes?id=5&tenantId=99"),
    );

    expect(datosImpresionDeComprobanteONulo).toHaveBeenCalledTimes(1);
    const [idArg, tenantArg] = vi.mocked(datosImpresionDeComprobanteONulo).mock.calls[0];
    expect(BigInt(idArg)).toBe(BigInt(5));
    expect(tenantArg).toBe(BigInt(7));
  });

  it("si el módulo devuelve null, responde 200 con datosImpresion: null", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobanteBase as any);
    vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(null);

    const res = await GET(new NextRequest("http://localhost:3000/api/comprobantes?id=5"));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data).toHaveProperty("datosImpresion", null);
    expect(data.Numero).toBe("0001-00001234");
  });

  it("devuelve el origen ACTUAL cuando el comprobante no tiene foto", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobanteBase as any);
    vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue({
      ...datosImpresionFalsos,
      origen: "ACTUAL",
    });

    const res = await GET(new NextRequest("http://localhost:3000/api/comprobantes?id=5"));
    expect((await res.json()).datosImpresion.origen).toBe("ACTUAL");
  });

  it("no devuelve leyendaFiscal suelta: la leyenda viaja dentro de datosImpresion", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobanteBase as any);
    vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(datosImpresionFalsos);

    const data = await (
      await GET(new NextRequest("http://localhost:3000/api/comprobantes?id=5"))
    ).json();

    expect(data).not.toHaveProperty("leyendaFiscal");
    expect(data.datosImpresion).toHaveProperty("leyendaFiscal");
  });

  it("si el comprobante no existe (404), no calcula los datos de impresión", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(null);

    const res = await GET(new NextRequest("http://localhost:3000/api/comprobantes?id=99"));

    expect(res.status).toBe(404);
    expect(datosImpresionDeComprobanteONulo).not.toHaveBeenCalled();
  });
});

describe("POST /api/comprobantes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 401 si no está autenticado", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("No autenticado", 401),
    );
    const req = new NextRequest("http://localhost:3000/api/comprobantes", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("retorna 400 con error y details cuando el body es inválido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1,
      EmpleadoId: 1,
      Sucursales: [{ EsDefault: true, SucursalId: 1 }],
    } as any);
    const req = new NextRequest("http://localhost:3000/api/comprobantes", {
      method: "POST",
      body: JSON.stringify({
        tipoComprobante: 1,
        detalles: [],
        formasPago: [],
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

describe("POST /api/comprobantes — Nota de Crédito", () => {
  beforeEach(() => vi.clearAllMocks());

  it("ya no la crea: se emite desde el detalle de la factura", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1,
      EmpleadoId: 1,
      Sucursales: [{ EsDefault: true, SucursalId: 1 }],
    } as any);
    const res = await POST(
      new NextRequest("http://localhost:3000/api/comprobantes", {
        method: "POST",
        body: JSON.stringify({
          tipoComprobante: 6,
          detalles: [
            { articuloId: 1, codigo: "001", descripcion: "P", cantidad: 1, precio: 100, iva: 21, subtotal: 100 },
          ],
          formasPago: [{ tipoPago: 1, monto: 100 }],
        }),
      }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("detalle de la factura");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("POST /api/comprobantes — reglas antes de guardar", () => {
  beforeEach(() => vi.clearAllMocks());

  const usuarioOk = {
    Id: 1,
    EmpleadoId: 1,
    Sucursales: [{ EsDefault: true, SucursalId: 1 }],
  };
  const venta = (tipoComprobante: number, clienteId: number | null) =>
    new NextRequest("http://localhost:3000/api/comprobantes", {
      method: "POST",
      body: JSON.stringify({
        tipoComprobante,
        clienteId,
        detalles: [
          { articuloId: 1, codigo: "001", descripcion: "P", cantidad: 5, precio: 100, iva: 21, subtotal: 500 },
        ],
        formasPago: [{ tipoPago: 1, monto: 500 }],
      }),
    });

  it("Factura A a un cliente sin CUIT: no la guarda y pide el CUIT", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(usuarioOk as any);
    vi.mocked(prisma.persona.findFirst).mockResolvedValue({
      Dni: "12345678",
      Persona_Cliente: { CondicionIva: { Descripcion: "Monotributista" } },
    } as any);

    const res = await POST(venta(1, 7));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("necesita un CUIT válido");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    const where = vi.mocked(prisma.persona.findFirst).mock.calls[0][0]!.where as any;
    expect(where.TenantId).toBe(BigInt(1));
  });

  it("Factura A a Consumidor Final: no la guarda", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(usuarioOk as any);

    const res = await POST(venta(1, null));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("solo para clientes Responsables Inscriptos o monotributistas");
    expect(prisma.persona.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("si el comprobante no descuenta stock, no controla que alcance", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(usuarioOk as any);
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      {
        Id: BigInt(1),
        Descripcion: "Gaseosa",
        DescuentaStock: true,
        PermiteStockNegativo: false,
        EsCombo: false,
        ArticulosCombo: [],
        ArticuloStock: [{ Stock: 0 }],
        Iva: { Porcentaje: 21 },
        PrecioCosto: 50,
      },
    ] as any);
    // Factura B con la opción de facturas apagada (antes seguía la de presupuestos)
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      FacturaDescuentaStock: false,
      PresupuestoDescuentaStock: true,
      RemitoDescuentaStock: true,
      PuestoCajaSeparado: false,
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);

    const res = await POST(venta(2, null));
    const data = await res.json();

    // Pasa el control de stock y llega al de la caja
    expect(res.status).toBe(400);
    expect(data.error).toBe("No tienes una caja abierta");
  });

  it("si descuenta stock y no alcanza, la rechaza", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(usuarioOk as any);
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      {
        Id: BigInt(1),
        Descripcion: "Gaseosa",
        DescuentaStock: true,
        PermiteStockNegativo: false,
        EsCombo: false,
        ArticulosCombo: [],
        ArticuloStock: [{ Stock: 0 }],
        Iva: { Porcentaje: 21 },
        PrecioCosto: 50,
      },
    ] as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      FacturaDescuentaStock: true,
      PresupuestoDescuentaStock: false,
      RemitoDescuentaStock: false,
      PuestoCajaSeparado: false,
    } as any);

    const res = await POST(venta(2, null));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("Stock insuficiente para Gaseosa");
  });
});

describe("POST /api/comprobantes — datosImpresion (Tarea 5)", () => {
  const usuarioOk = {
    Id: 1,
    EmpleadoId: 1,
    Sucursales: [{ EsDefault: true, SucursalId: 1 }],
  };
  // Factura B de un artículo, con la caja abierta y sin puesto de caja separado
  const ventaFacturaB = () =>
    new NextRequest("http://localhost:3000/api/comprobantes", {
      method: "POST",
      body: JSON.stringify({
        tipoComprobante: 2,
        clienteId: null,
        detalles: [
          { articuloId: 1, codigo: "001", descripcion: "P", cantidad: 5, precio: 100, iva: 21, subtotal: 500 },
        ],
        formasPago: [{ tipoPago: 1, monto: 500 }],
      }),
    });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, tenantId: 7 } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(usuarioOk as any);
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      {
        Id: BigInt(1),
        Descripcion: "Gaseosa",
        DescuentaStock: true,
        PermiteStockNegativo: false,
        EsCombo: false,
        ArticulosCombo: [],
        ArticuloStock: [{ Stock: 100 }],
        Iva: { Porcentaje: 21 },
        PrecioCosto: 50,
      },
    ] as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      FacturaDescuentaStock: false,
      PresupuestoDescuentaStock: false,
      RemitoDescuentaStock: false,
      PuestoCajaSeparado: false,
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({ Id: BigInt(10) } as any);
    // La venta guardada (la transacción real queda fuera de este test)
    vi.mocked(prisma.$transaction).mockResolvedValue({
      Id: BigInt(55),
      Numero: 12,
      TipoComprobante: 2,
      Total: 500,
      Fecha: new Date("2026-12-03T12:00:00Z"),
    } as any);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: true,
      cae: "76123456789012",
      caeFchVto: "20261212",
      cbteNumero: 48,
    } as any);
    vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(datosImpresionFalsos);
  });

  it("devuelve comprobante.datosImpresion tal como lo da el módulo", async () => {
    const res = await POST(ventaFacturaB());
    const data = await res.json();

    expect(res.status).toBe(201);
    expect(data.comprobante.datosImpresion).toEqual(datosImpresionFalsos);
  });

  it("lo pide con el Id de la venta y el tenantId de la sesión (R7)", async () => {
    await POST(ventaFacturaB());

    expect(datosImpresionDeComprobanteONulo).toHaveBeenCalledTimes(1);
    expect(datosImpresionDeComprobanteONulo).toHaveBeenCalledWith(BigInt(55), BigInt(7));
  });

  it("lo calcula DESPUÉS de autorizar en ARCA, para traer la foto retomada", async () => {
    await POST(ventaFacturaB());

    expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    const ordenArca = vi.mocked(autorizarComprobante).mock.invocationCallOrder[0];
    const ordenDatos = vi.mocked(datosImpresionDeComprobanteONulo).mock.invocationCallOrder[0];
    expect(ordenDatos).toBeGreaterThan(ordenArca);
  });

  it("si ARCA rechaza, igual devuelve datosImpresion junto al rechazo", async () => {
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      errores: "10016: fecha anterior",
    } as any);

    const res = await POST(ventaFacturaB());
    const data = await res.json();

    expect(res.status).toBe(201);
    expect(data.comprobante.arcaStatus).toBe("RECHAZADO");
    expect(data.comprobante.datosImpresion).toEqual(datosImpresionFalsos);
  });

  it("si el módulo devuelve null, la venta igual responde 201 con datosImpresion: null", async () => {
    vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(null);

    const res = await POST(ventaFacturaB());
    const data = await res.json();

    expect(res.status).toBe(201);
    expect(data.comprobante).toHaveProperty("datosImpresion", null);
    expect(data.comprobante.id).toBe(55);
  });

  it("sin facturación electrónica no llama a ARCA pero igual devuelve datosImpresion", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

    const res = await POST(ventaFacturaB());
    const data = await res.json();

    expect(res.status).toBe(201);
    expect(autorizarComprobante).not.toHaveBeenCalled();
    expect(data.comprobante.datosImpresion).toEqual(datosImpresionFalsos);
  });

  it("si ARCA lanza una excepción, la venta responde 201 con datosImpresion", async () => {
    vi.mocked(autorizarComprobante).mockRejectedValue(new Error("ECONNRESET"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await POST(ventaFacturaB());
    const data = await res.json();
    errorSpy.mockRestore();

    expect(res.status).toBe(201);
    expect(data.comprobante.datosImpresion).toEqual(datosImpresionFalsos);
  });

  it("no devuelve leyendaFiscal suelta: la leyenda viaja dentro de datosImpresion", async () => {
    const data = await (await POST(ventaFacturaB())).json();
    expect(data.comprobante).not.toHaveProperty("leyendaFiscal");
    expect(data.comprobante.datosImpresion).toHaveProperty("leyendaFiscal");
  });
});
