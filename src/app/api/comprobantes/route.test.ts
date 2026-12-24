/**
 * Tests para la API de comprobantes (GET, POST).
 * Estructura de referencia: src/app/api/marcas/route.test.ts
 * Usa getAuthContext para autenticación.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import {
  autorizarComprobante,
  isFacturacionElectronicaHabilitada,
} from "@/lib/services/facturacion.service";
import { datosImpresionDeComprobanteONulo } from "@/lib/comprobantes/datosImpresion";
import { diaComprobante } from "@/lib/comprobantes/fechaComprobante";
import { handleError } from "@/lib/errors/handler";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import {
  createFacturaA,
  createFacturaB,
  createFacturaC,
  createPresupuesto,
  createRemito,
  createCuentaCorrienteCliente,
  ensureConsumerFinal,
  createComprobanteBaseSchema,
} from "@/lib/services/comprobantes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { triggerStockBajoNotifications } from "@/lib/services/notificaciones";
import { exigirCajaParaEscritura, resolverSesionCaja } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";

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
    comprobante: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    usuario: { findFirst: vi.fn() },
    articulo: { findMany: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn() },
    persona: { findUnique: vi.fn(), findFirst: vi.fn() },
    facturaElectronica: { findUnique: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
}));
// SPEC-FISC-003 T10: el acceso a la sucursal del comprobante y el permiso fiscal se
// releen de la base; acá se mockea el resolver (su lógica se prueba en autorizacionFiscal.test.ts)
// y `exigirCapacidadFiscal` sigue real.
vi.mock("@/lib/facturacion/autorizacionFiscal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/autorizacionFiscal")>()),
  resolverAutorizacionFiscal: vi.fn(),
}));
// CAJA-001 T07: la sesión de caja se resuelve dentro de la tx del writer; acá se
// mockea el resolver (su lógica se prueba en sesionCaja.test.ts) y el timeout de locks.
vi.mock("@/lib/caja/sesionCaja", () => ({
  exigirCajaParaEscritura: vi.fn(),
  resolverSesionCaja: vi.fn(),
}));
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
// Caracterización de POST (SPEC-VENT-001, tarea 2): se mockean los creadores,
// la numeración y el aviso de stock bajo, pero el schema Zod y el resto del
// módulo siguen reales. Se mockea por alias para que valga cuando la lógica se
// mueva a src/lib/ventas/.
vi.mock("@/lib/services/comprobantes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/comprobantes")>()),
  createFacturaA: vi.fn(),
  createFacturaB: vi.fn(),
  createFacturaC: vi.fn(),
  createPresupuesto: vi.fn(),
  createRemito: vi.fn(),
  createCuentaCorrienteCliente: vi.fn(),
  ensureConsumerFinal: vi.fn(),
}));
vi.mock("@/lib/services/contadores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/contadores")>()),
  getNextNumeroComprobante: vi.fn(),
}));
vi.mock("@/lib/services/notificaciones", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/notificaciones")>()),
  triggerStockBajoNotifications: vi.fn(),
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
  usuarioId: 3,
};

/** Autorización fiscal con todo concedido sobre la sucursal del comprobante. */
const autorizacionFiscalOk = {
  accesoSucursal: true,
  consultarComprobantes: true,
  gestionarComprobantes: true,
};

beforeEach(() => {
  vi.mocked(resolverAutorizacionFiscal).mockResolvedValue(autorizacionFiscalOk as any);
});

/** Transacción del PATCH (FISC-003 T10). No tiene `delete`: nada se borra. */
const txPatch = {
  comprobante: { update: vi.fn() },
  facturaElectronica: { updateMany: vi.fn() },
  intentoFacturaElectronica: { findFirst: vi.fn() },
  eventoIntentoFiscal: { create: vi.fn() },
};

/** Prepara la transacción del PATCH: la FE se limpia (1 fila) y existe un intento previo. */
function prepararTxPatch() {
  txPatch.comprobante.update.mockReset().mockResolvedValue({});
  txPatch.facturaElectronica.updateMany.mockReset().mockResolvedValue({ count: 1 });
  txPatch.intentoFacturaElectronica.findFirst.mockReset().mockResolvedValue({ Id: BigInt(71) });
  txPatch.eventoIntentoFiscal.create.mockReset().mockResolvedValue({});
  vi.mocked(prisma.$transaction).mockReset();
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(txPatch)) as any);
}

/** FE rechazada por ARCA, con su intento vigente. */
const feRechazada = (extra: Record<string, unknown> = {}) => ({
  Id: BigInt(9),
  Estado: "RECHAZADO",
  EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO",
  IntentoVigenteId: BigInt(70),
  ...extra,
});

const handleErrorOriginal = vi.mocked(handleError).getMockImplementation();
/** `handleError` con el status real del error (el mock global devuelve 500 para todo lo que no es PermisoError). */
const handleErrorConStatus = (error: any) =>
  new Response(JSON.stringify({ error: error?.message }), {
    status: error?.statusCode ?? error?.status ?? 500,
  });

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
      SucursalId: 2,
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
    SucursalId: 2,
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
    // CAJA-001 T07: la caja se resuelve en la tx; sin caja abierta, 409
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: any) => cb({})) as any);
    vi.mocked(exigirCajaParaEscritura).mockRejectedValueOnce(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );

    const res = await POST(venta(2, null));
    const data = await res.json();

    // Pasa el control de stock y llega al de la caja
    expect(res.status).toBe(409);
    expect(data.error).toBe("No hay una caja abierta en esta sucursal");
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
      estadoVisible: "Rechazada",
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

describe("PATCH /api/comprobantes — fecha corregida de una factura rechazada (E11)", () => {
  const patch = (body: Record<string, unknown>) =>
    new NextRequest("http://localhost:3000/api/comprobantes", {
      method: "PATCH",
      body: JSON.stringify({ comprobanteId: 55, ...body }),
    });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(handleError).mockImplementation(handleErrorConStatus as any);
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, tenantId: 7 } as any);
    vi.mocked(prisma.comprobante.findUnique).mockResolvedValue({
      Id: BigInt(55),
      SucursalId: BigInt(2),
      TipoComprobante: 2,
      Fecha: new Date("2026-11-30T15:00:00Z"),
      FacturaElectronica: feRechazada(),
    } as any);
    prepararTxPatch();
  });

  afterEach(() => {
    vi.mocked(handleError).mockImplementation(handleErrorOriginal as any);
  });

  const fechaGuardada = () => txPatch.comprobante.update.mock.calls[0][0].data.Fecha as Date;

  it("una fecha AAAA-MM-DD se guarda al mediodía de Argentina (15:00 UTC)", async () => {
    const res = await PATCH(patch({ fecha: "2026-12-01" }));

    expect(res.status).toBe(200);
    expect(fechaGuardada().toISOString()).toBe("2026-12-01T15:00:00.000Z");
    expect((await res.json()).fecha).toBe("2026-12-01T15:00:00.000Z");
  });

  it("una fecha con hora se guarda tal cual", async () => {
    await PATCH(patch({ fecha: "2026-12-01T10:30:00.000Z" }));

    expect(fechaGuardada().toISOString()).toBe("2026-12-01T10:30:00.000Z");
  });

  it("una fecha con hora y offset de Argentina (22:30) se guarda tal cual, sin moverla al mediodía", async () => {
    await PATCH(patch({ fecha: "2026-12-03T22:30:00-03:00" }));

    // 22:30 de Argentina = 01:30 UTC del día siguiente
    expect(fechaGuardada().toISOString()).toBe("2026-12-04T01:30:00.000Z");
  });

  it("una fecha con hora a medianoche exacta de Argentina no se toca", async () => {
    await PATCH(patch({ fecha: "2026-12-04T03:00:00.000Z" }));

    expect(fechaGuardada().toISOString()).toBe("2026-12-04T03:00:00.000Z");
  });

  it("solo AAAA-MM-DD se mueve al mediodía: una fecha con hora sin zona no se confunde con una fecha sola", async () => {
    await PATCH(patch({ fecha: "2026-12-01T00:00:00.000Z" }));

    expect(fechaGuardada().toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });

  it.each(["2026-01-01", "2026-02-28", "2026-12-31", "2028-02-29"])(
    "la fecha guardada para %s da ese mismo día en hora Argentina (es lo que se informa a ARCA y va en el QR)",
    async (dia) => {
      await PATCH(patch({ fecha: dia }));

      expect(diaComprobante(fechaGuardada())).toBe(dia);
    },
  );

  it("corregir la fecha deja la factura lista para reintentar (NO_SOLICITADA, Estado PENDIENTE) y no toca el tipo", async () => {
    await PATCH(patch({ fecha: "2026-12-01" }));

    const datos = txPatch.comprobante.update.mock.calls[0][0].data;
    expect(datos).not.toHaveProperty("TipoComprobante");
    expect(txPatch.facturaElectronica.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ Id: BigInt(9) }),
        data: expect.objectContaining({
          Estado: "PENDIENTE",
          EstadoTecnico: "NO_SOLICITADA",
          CAE: null,
        }),
      }),
    );
  });

  it("una factura AUTORIZADA responde 409 y no guarda nada", async () => {
    vi.mocked(prisma.comprobante.findUnique).mockResolvedValue({
      Id: BigInt(55),
      SucursalId: BigInt(2),
      TipoComprobante: 2,
      FacturaElectronica: { Id: BigInt(9), Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO" },
    } as any);

    const res = await PATCH(patch({ fecha: "2026-12-01" }));

    expect(res.status).toBe(409);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("una fecha inválida responde 400 y no guarda nada", async () => {
    const res = await PATCH(patch({ fecha: "2026-13-45" }));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Fecha inválida");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(txPatch.comprobante.update).not.toHaveBeenCalled();
  });
});

/* -------------------------------------------------------------------------- */
/*  Caracterización de POST /api/comprobantes (SPEC-VENT-001, tarea 2)         */
/*                                                                            */
/*  Fijan el comportamiento de hoy para que la lógica pueda moverse a          */
/*  src/lib/ventas/crearVenta.ts sin que estos tests se modifiquen (D7).       */
/*  Ojo: este archivo mockea `handleError` (devuelve 500 "Error interno" para  */
/*  todo lo que no sea PermisoError), así que los errores que van a            */
/*  `handleError` se verifican con el error con el que se lo llamó.            */
/* -------------------------------------------------------------------------- */
describe("POST /api/comprobantes — caracterización (SPEC-VENT-001, tarea 2)", () => {
  const TENANT = 7;
  const USUARIO_ID = BigInt(3);
  const EMPLEADO_ID = BigInt(4);
  const SUCURSAL_ID = BigInt(2);
  const CAJA_ID = BigInt(10);
  const NUMERO = 12;
  const CONSUMIDOR_FINAL_ID = 99;

  const usuarioCaract = {
    Id: USUARIO_ID,
    EmpleadoId: EMPLEADO_ID,
    Sucursales: [{ EsDefault: true, SucursalId: SUCURSAL_ID }],
  };

  /** Lo que Prisma devuelve para un artículo (Decimal como texto). */
  const articuloDb = (over: Record<string, unknown> = {}) => ({
    Id: BigInt(1),
    Descripcion: "Gaseosa",
    DescuentaStock: true,
    PermiteStockNegativo: false,
    EsCombo: false,
    ArticulosCombo: [],
    ArticuloStock: [{ Stock: 100 }],
    Iva: { Porcentaje: "21.00" },
    PrecioCosto: "50.00",
    ...over,
  });

  const detalle = (articuloId: number, cantidad: number, precio: number) => ({
    articuloId,
    codigo: `00${articuloId}`,
    descripcion: `Art ${articuloId}`,
    cantidad,
    precio,
    iva: 0,
    subtotal: cantidad * precio,
  });

  const configBase = {
    FacturaDescuentaStock: true,
    PresupuestoDescuentaStock: false,
    RemitoDescuentaStock: false,
    PuestoCajaSeparado: false,
    NotificacionesStockBajo: true,
  };

  const pedido = (over: Record<string, unknown> = {}) =>
    new NextRequest("http://localhost:3000/api/comprobantes", {
      method: "POST",
      body: JSON.stringify({
        tipoComprobante: 2,
        clienteId: null,
        detalles: [detalle(1, 5, 100)],
        formasPago: [{ tipoPago: 1, monto: 500 }],
        ...over,
      }),
    });

  /** `tx` que recibe el callback de `$transaction`. */
  const tx = { persona: { findFirst: vi.fn() }, persona_Cliente: { findFirst: vi.fn() } };

  const comprobanteCreado = (tipo: number) => ({
    Id: BigInt(55),
    Numero: NUMERO,
    TipoComprobante: tipo,
    Total: "500.00",
    Fecha: new Date("2026-12-03T12:00:00Z"),
  });

  const creadores = [
    createFacturaA,
    createFacturaB,
    createFacturaC,
    createPresupuesto,
    createRemito,
    createCuentaCorrienteCliente,
  ];

  /** Un receptor con CUIT válido (pasa el control de Factura A). */
  const receptorRI = (condicion = "IVA Responsable Inscripto") => {
    vi.mocked(prisma.persona.findFirst).mockResolvedValue({
      Dni: "20123456786",
      Persona_Cliente: { CondicionIva: { Descripcion: condicion } },
    } as any);
  };

  const nadaGuardado = () => {
    expect(prisma.$transaction).not.toHaveBeenCalled();
    for (const creador of creadores) expect(creador).not.toHaveBeenCalled();
    expect(ensureConsumerFinal).not.toHaveBeenCalled();
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  };

  /** Igual que `nadaGuardado`, pero la tx sí se abre (la caja se resuelve adentro): no se crea ni numera nada. */
  const nadaGuardadoEnTx = () => {
    for (const creador of creadores) expect(creador).not.toHaveBeenCalled();
    expect(ensureConsumerFinal).not.toHaveBeenCalled();
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  };

  const sinCajaAbierta = () =>
    vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );

  const argsDe = (creador: unknown) =>
    (creador as ReturnType<typeof vi.fn>).mock.calls[0] as unknown[];

  beforeEach(() => {
    vi.clearAllMocks();
    for (const m of [
      getAuthContext,
      prisma.usuario.findFirst,
      prisma.articulo.findMany,
      prisma.configuracion.findFirst,
      exigirCajaParaEscritura,
      resolverSesionCaja,
      configurarTimeoutLocks,
      prisma.persona.findFirst,
      prisma.$transaction,
      tx.persona.findFirst,
      tx.persona_Cliente.findFirst,
      ...creadores,
      ensureConsumerFinal,
      getNextNumeroComprobante,
      triggerStockBajoNotifications,
      isFacturacionElectronicaHabilitada,
      autorizarComprobante,
      datosImpresionDeComprobanteONulo,
    ]) {
      vi.mocked(m as any).mockReset();
    }

    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, tenantId: TENANT } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(usuarioCaract as any);
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([articuloDb()] as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(configBase as any);
    vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: CAJA_ID } } as any);
    vi.mocked(resolverSesionCaja).mockResolvedValue({
      caja: null,
      autorizacion: {
        usuarioActivo: true,
        accesoSucursal: true,
        sucursalActiva: true,
        esSuperAdmin: false,
        esAdministrador: false,
        permisos: ["ventas:set"],
      },
    } as any);
    vi.mocked(prisma.persona.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.$transaction).mockImplementation((async (cb: any) => cb(tx)) as any);
    tx.persona.findFirst.mockResolvedValue({ Id: BigInt(5) });
    vi.mocked(createFacturaA).mockResolvedValue(comprobanteCreado(1) as any);
    vi.mocked(createFacturaB).mockResolvedValue(comprobanteCreado(2) as any);
    vi.mocked(createFacturaC).mockResolvedValue(comprobanteCreado(3) as any);
    vi.mocked(createPresupuesto).mockResolvedValue(comprobanteCreado(4) as any);
    vi.mocked(createRemito).mockResolvedValue(comprobanteCreado(5) as any);
    vi.mocked(createCuentaCorrienteCliente).mockResolvedValue(comprobanteCreado(7) as any);
    vi.mocked(ensureConsumerFinal).mockResolvedValue(CONSUMIDOR_FINAL_ID as any);
    vi.mocked(getNextNumeroComprobante).mockResolvedValue(NUMERO);
    vi.mocked(triggerStockBajoNotifications).mockResolvedValue(undefined as any);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(datosImpresionFalsos);
  });

  /* ------------------------------ Rechazos ------------------------------ */

  describe("rechazos (no abren la transacción)", () => {
    it("sin sesión: el 401 de getAuthContext sale tal cual y no consulta nada", async () => {
      vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("No autenticado", 401));

      const res = await POST(pedido());

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "No autenticado" });
      expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
      nadaGuardado();
    });

    it("pide el permiso de escritura de ventas", async () => {
      await POST(pedido());

      expect(getAuthContext).toHaveBeenCalledWith(
        expect.objectContaining({ permission: SET_PERMISSIONS.VENTAS }),
      );
    });

    it("usuario inexistente: 401 'Usuario no encontrado', buscándolo por AuthUserId y no eliminado", async () => {
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

      const res = await POST(pedido());

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Usuario no encontrado" });
      expect(vi.mocked(prisma.usuario.findFirst).mock.calls[0][0]!.where).toEqual({
        AuthUserId: "auth-1",
        EstaEliminado: false,
      });
      nadaGuardado();
    });

    it("usuario sin sucursal por defecto ni header: 401 'Error, Sucursal no encontrada' (E13)", async () => {
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
        ...usuarioCaract,
        Sucursales: [],
      } as any);

      const res = await POST(pedido());

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Error, Sucursal no encontrada" });
      expect(handleError).not.toHaveBeenCalled();
      nadaGuardado();
    });

    it("body inválido: 400 'Datos inválidos' con los issues de Zod", async () => {
      const body = { tipoComprobante: 2, detalles: [], formasPago: [] };
      const esperados = createComprobanteBaseSchema.safeParse(body);
      expect(esperados.success).toBe(false);

      const res = await POST(pedido(body));
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(Object.keys(data).sort()).toEqual(["details", "error"]);
      expect(data.error).toBe("Datos inválidos");
      expect(data.details).toEqual(
        JSON.parse(JSON.stringify(!esperados.success ? esperados.error.issues : [])),
      );
      expect(data.details[0].path).toEqual(["detalles"]);
      nadaGuardado();
    });

    it("descuento mayor que el subtotal: 400 'Datos inválidos' con el mensaje del schema", async () => {
      const res = await POST(pedido({ descuento: 501 }));
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.error).toBe("Datos inválidos");
      expect(data.details).toHaveLength(1);
      expect(data.details[0].path).toEqual(["descuento"]);
      expect(data.details[0].message).toBe(
        "El descuento no puede ser mayor que el subtotal de los detalles",
      );
      nadaGuardado();
    });

    it("tipo de comprobante fuera de rango (8): 400 'Datos inválidos'", async () => {
      const res = await POST(pedido({ tipoComprobante: 8 }));

      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Datos inválidos");
      nadaGuardado();
    });

    it("Nota de Crédito (6): 400 con el mensaje exacto y sin consultar artículos ni caja", async () => {
      const res = await POST(pedido({ tipoComprobante: 6 }));

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "La Nota de Crédito se emite desde el detalle de la factura",
      });
      expect(prisma.articulo.findMany).not.toHaveBeenCalled();
      expect(prisma.caja.findFirst).not.toHaveBeenCalled();
      nadaGuardado();
    });

    it("Factura A a Consumidor Final: 400 con el mensaje exacto y sin buscar al cliente", async () => {
      const res = await POST(pedido({ tipoComprobante: 1, clienteId: null }));

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error:
          "La Factura A es solo para clientes Responsables Inscriptos o monotributistas. Elegí el cliente o emití una Factura B.",
      });
      expect(prisma.persona.findFirst).not.toHaveBeenCalled();
      expect(prisma.articulo.findMany).not.toHaveBeenCalled();
      nadaGuardado();
    });

    it("Factura A a un cliente sin CUIT válido: 400 con el mensaje exacto", async () => {
      vi.mocked(prisma.persona.findFirst).mockResolvedValue({
        Dni: "12345678",
        Persona_Cliente: { CondicionIva: { Descripcion: "Monotributista" } },
      } as any);

      const res = await POST(pedido({ tipoComprobante: 1, clienteId: 5 }));

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error:
          "Para hacer una Factura A, el cliente necesita un CUIT válido. Cargalo en Clientes (campo DNI / CUIT) y confirmá la venta de nuevo.",
      });
      nadaGuardado();
    });

    it("Factura A a un cliente de otro comercio (la búsqueda filtra por TenantId y no lo encuentra): se trata como Consumidor Final y 400", async () => {
      vi.mocked(prisma.persona.findFirst).mockResolvedValue(null);

      const res = await POST(pedido({ tipoComprobante: 1, clienteId: 77 }));

      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(
        "La Factura A es solo para clientes Responsables Inscriptos o monotributistas. Elegí el cliente o emití una Factura B.",
      );
      const consulta = vi.mocked(prisma.persona.findFirst).mock.calls[0][0] as any;
      expect(consulta.where).toEqual({ Id: BigInt(77), TenantId: BigInt(TENANT) });
      nadaGuardado();
    });

    it("producto inexistente (o de otro comercio): 404 con el mensaje exacto", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([]);

      const res = await POST(pedido());

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Uno o más productos no fueron encontrados" });
      nadaGuardado();
    });

    it("de los tres productos pedidos solo existen dos: 404", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb(),
        articuloDb({ Id: BigInt(2) }),
      ] as any);

      const res = await POST(
        pedido({
          detalles: [detalle(1, 1, 100), detalle(2, 1, 100), detalle(3, 1, 100)],
          formasPago: [{ tipoPago: 1, monto: 300 }],
        }),
      );

      expect(res.status).toBe(404);
      expect((await res.json()).error).toBe("Uno o más productos no fueron encontrados");
      nadaGuardado();
    });

    it("el mismo producto en dos renglones no cuenta como faltante", async () => {
      const res = await POST(
        pedido({
          detalles: [detalle(1, 2, 100), detalle(1, 3, 100)],
          formasPago: [{ tipoPago: 1, monto: 500 }],
        }),
      );

      expect(res.status).toBe(201);
      expect(createFacturaB).toHaveBeenCalledTimes(1);
    });

    it("stock insuficiente: 400 con el mensaje exacto", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({ ArticuloStock: [{ Stock: 2 }] }),
      ] as any);

      const res = await POST(pedido());

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "Stock insuficiente para Gaseosa. Requerido: 5, Disponible: 2",
      });
      nadaGuardado();
    });

    it("stock insuficiente: acumula la cantidad de los renglones del mismo producto", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({ ArticuloStock: [{ Stock: 5 }] }),
      ] as any);

      const res = await POST(
        pedido({
          detalles: [detalle(1, 3, 100), detalle(1, 4, 100)],
          formasPago: [{ tipoPago: 1, monto: 700 }],
        }),
      );

      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(
        "Stock insuficiente para Gaseosa. Requerido: 7, Disponible: 5",
      );
      nadaGuardado();
    });

    it("stock insuficiente sin fila de ArticuloStock en la sucursal: disponible 0", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({ ArticuloStock: [] }),
      ] as any);

      const res = await POST(pedido());

      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(
        "Stock insuficiente para Gaseosa. Requerido: 5, Disponible: 0",
      );
    });

    it("stock insuficiente en un componente de combo: nombra el componente y el combo", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({
          Id: BigInt(10),
          Descripcion: "Combo Verano",
          EsCombo: true,
          ArticulosCombo: [
            {
              CantidadRequerida: "2.00",
              Componente: {
                Id: BigInt(20),
                Descripcion: "Vaso",
                PermiteStockNegativo: false,
                ArticuloStock: [{ Stock: 3 }],
              },
            },
          ],
        }),
      ] as any);

      const res = await POST(
        pedido({
          detalles: [detalle(10, 2, 250)],
          formasPago: [{ tipoPago: 1, monto: 500 }],
        }),
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error:
          "Stock insuficiente para Vaso (requerido por: Combo Verano). Requerido: 4, Disponible: 3",
      });
      nadaGuardado();
    });

    it("un producto que permite stock negativo no se rechaza aunque no alcance", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({ ArticuloStock: [{ Stock: 0 }], PermiteStockNegativo: true }),
      ] as any);

      const res = await POST(pedido());

      expect(res.status).toBe(201);
      expect(createFacturaB).toHaveBeenCalledTimes(1);
    });

    it("un producto que no descuenta stock no se controla", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({ ArticuloStock: [{ Stock: 0 }], DescuentaStock: false }),
      ] as any);

      const res = await POST(pedido());

      expect(res.status).toBe(201);
    });

    it("formas de pago que no suman: 400 con el mensaje exacto", async () => {
      const res = await POST(pedido({ formasPago: [{ tipoPago: 1, monto: 400 }] }));

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "El total de formas de pago (400) no coincide con el total de la venta (500)",
      });
      nadaGuardado();
    });

    it("formas de pago: el total de la venta ya trae el descuento", async () => {
      const res = await POST(pedido({ descuento: 50, formasPago: [{ tipoPago: 1, monto: 500 }] }));

      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(
        "El total de formas de pago (500) no coincide con el total de la venta (450)",
      );
      nadaGuardado();
    });

    it("formas de pago: tolera una diferencia menor al centavo", async () => {
      const res = await POST(pedido({ formasPago: [{ tipoPago: 1, monto: 500.005 }] }));

      expect(res.status).toBe(201);
    });

    it("sin formas de pago en una venta que no es diferida: 400 (suman 0)", async () => {
      const res = await POST(pedido({ formasPago: [] }));

      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(
        "El total de formas de pago (0) no coincide con el total de la venta (500)",
      );
    });

    it("formas de pago se controlan antes que la caja", async () => {
      sinCajaAbierta();

      const res = await POST(pedido({ formasPago: [{ tipoPago: 1, monto: 1 }] }));

      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain("El total de formas de pago");
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    });

    it("sin caja abierta: 409 del resolver de la tx (antes 400), con el actor, la sucursal y ventas:set", async () => {
      sinCajaAbierta();

      const res = await POST(pedido());

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "No hay una caja abierta en esta sucursal" });
      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0].slice(1)).toEqual([
        { tenantId: BigInt(TENANT), usuarioId: USUARIO_ID, sucursalId: SUCURSAL_ID },
        { permisoDominio: SET_PERMISSIONS.VENTAS },
      ]);
      nadaGuardadoEnTx();
    });

    it("sin caja:set o sin ventas:set (releídos en la tx): 403 y no guarda nada", async () => {
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.forbidden("No tenés permiso para operar la caja de esta sucursal"),
      );

      const res = await POST(pedido());

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        error: "No tenés permiso para operar la caja de esta sucursal",
      });
      nadaGuardadoEnTx();
    });

    it("caja de otro responsable en TURNO_UNICO: 403 con el responsable en el mensaje", async () => {
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.forbidden("La caja está a cargo de Laura: solo el responsable puede operarla"),
      );

      const res = await POST(pedido());

      expect(res.status).toBe(403);
      expect((await res.json()).error).toContain("La caja está a cargo de Laura");
      nadaGuardadoEnTx();
    });

    it("timeout de lock o conflicto (409): no guarda nada ni llama a ARCA", async () => {
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.conflict("La caja está ocupada: reintentá"),
      );
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

      const res = await POST(pedido());

      expect(res.status).toBe(409);
      expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
      nadaGuardadoEnTx();
    });

    it("cobro en cuenta corriente sin caja: 409 del resolver", async () => {
      sinCajaAbierta();

      const res = await POST(pedido({ tipoComprobante: 7, clienteId: 5 }));

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "No hay una caja abierta en esta sucursal" });
      nadaGuardadoEnTx();
    });

    it("presupuesto con PuestoCajaSeparado y sin caja: igual exige la caja (el modo diferido es solo de las facturas)", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        ...configBase,
        PuestoCajaSeparado: true,
      } as any);
      sinCajaAbierta();

      const res = await POST(pedido({ tipoComprobante: 4 }));

      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe("No hay una caja abierta en esta sucursal");
      nadaGuardadoEnTx();
    });
  });

  /* --------------------- Consultas filtradas por tenant --------------------- */

  describe("consultas (tenant y sucursal)", () => {
    it("busca artículos y configuración del comercio de la sesión, y el stock de la sucursal del usuario", async () => {
      await POST(pedido({ tenantId: 99 }));

      const consulta = vi.mocked(prisma.articulo.findMany).mock.calls[0][0] as any;
      expect(consulta.where).toEqual({
        Id: { in: [BigInt(1)] },
        TenantId: BigInt(TENANT),
        EstaEliminado: false,
      });
      expect(consulta.include.ArticuloStock).toEqual({ where: { SucursalId: SUCURSAL_ID } });
      expect(consulta.include.ArticulosCombo.include.Componente.include.ArticuloStock).toEqual({
        where: { SucursalId: SUCURSAL_ID },
      });
      expect(vi.mocked(prisma.configuracion.findFirst).mock.calls[0][0]).toEqual({
        where: { TenantId: BigInt(TENANT), EstaEliminado: false },
      });
    });

    it("el tenantId del body se ignora: los creadores reciben el de la sesión", async () => {
      await POST(pedido({ tenantId: 99 }));

      expect(argsDe(createFacturaB)[2]).toBe(BigInt(TENANT));
      expect(getNextNumeroComprobante).toHaveBeenCalledWith(BigInt(TENANT), 2, null, tx);
    });
  });

  /* ------------------------- Creador por tipo ------------------------- */

  describe("creador de cada tipo de comprobante", () => {
    it("Factura A: numera con el tipo y llama a createFacturaA con sus 14 argumentos (el último, el vencimiento de pago)", async () => {
      receptorRI();

      const res = await POST(pedido({ tipoComprobante: 1, clienteId: 5 }));

      expect(res.status).toBe(201);
      expect(getNextNumeroComprobante).toHaveBeenCalledTimes(1);
      expect(getNextNumeroComprobante).toHaveBeenCalledWith(BigInt(TENANT), 1, null, tx);
      const args = argsDe(createFacturaA);
      expect(args).toHaveLength(14);
      expect(args[0]).toBe(tx);
      expect(args[1]).toMatchObject({ tipoComprobante: 1, clienteId: 5 });
      expect(args[2]).toBe(BigInt(TENANT));
      expect(args[3]).toBe(USUARIO_ID);
      expect(args[4]).toBe(EMPLEADO_ID);
      expect(args[5]).toBe(NUMERO);
      expect(args[6]).toBe(5);
      expect(args[7]).toBeCloseTo((500 * 21) / 121, 8);
      expect(args[8]).toBe(0);
      expect(args[9]).toBe(true);
      expect(args[10]).toBe(SUCURSAL_ID);
      expect(args[11]).toBe(CAJA_ID);
      expect(args[12]).toBe(false);
      expect(args[13]).toBeNull(); // sin cuenta corriente: sin vencimiento de pago
      for (const otro of [createFacturaB, createFacturaC, createPresupuesto, createRemito, createCuentaCorrienteCliente]) {
        expect(otro).not.toHaveBeenCalled();
      }
    });

    it("Factura A: verifica en la transacción que el cliente sea del comercio (Id y TenantId)", async () => {
      receptorRI();

      await POST(pedido({ tipoComprobante: 1, clienteId: 5 }));

      expect(tx.persona.findFirst).toHaveBeenCalledWith({
        where: { Id: 5, TenantId: BigInt(TENANT) },
      });
      expect(ensureConsumerFinal).not.toHaveBeenCalled();
    });

    it("Factura A: el receptor se busca por Id y TenantId pidiendo su DNI y condición de IVA", async () => {
      receptorRI();

      await POST(pedido({ tipoComprobante: 1, clienteId: 5 }));

      expect(vi.mocked(prisma.persona.findFirst).mock.calls[0][0]).toEqual({
        where: { Id: BigInt(5), TenantId: BigInt(TENANT) },
        select: {
          Dni: true,
          Persona_Cliente: { select: { CondicionIva: { select: { Descripcion: true } } } },
        },
      });
    });

    it("Factura A a un monotributista con CUIT válido: pasa", async () => {
      receptorRI("Monotributista");

      const res = await POST(pedido({ tipoComprobante: 1, clienteId: 5 }));

      expect(res.status).toBe(201);
      expect(createFacturaA).toHaveBeenCalledTimes(1);
    });

    it("Factura B: numera con el tipo y llama a createFacturaB con sus 14 argumentos (el último, el vencimiento de pago)", async () => {
      const res = await POST(pedido({ tipoComprobante: 2, clienteId: 5 }));

      expect(res.status).toBe(201);
      expect(getNextNumeroComprobante).toHaveBeenCalledWith(BigInt(TENANT), 2, null, tx);
      const args = argsDe(createFacturaB);
      expect(args).toHaveLength(14);
      expect(args[0]).toBe(tx);
      expect(args[1]).toMatchObject({ tipoComprobante: 2, clienteId: 5 });
      expect(args[2]).toBe(BigInt(TENANT));
      expect(args[3]).toBe(USUARIO_ID);
      expect(args[4]).toBe(EMPLEADO_ID);
      expect(args[5]).toBe(NUMERO);
      expect(args[6]).toBe(5);
      expect(args[7]).toBeCloseTo((500 * 21) / 121, 8);
      expect(args[8]).toBe(0);
      expect(args[9]).toBe(true);
      expect(args[10]).toBe(SUCURSAL_ID);
      expect(args[11]).toBe(CAJA_ID);
      expect(args[12]).toBe(false);
      expect(createFacturaA).not.toHaveBeenCalled();
    });

    it("Factura C: llama a createFacturaC sin IVA (12 argumentos)", async () => {
      const res = await POST(pedido({ tipoComprobante: 3, clienteId: 5 }));

      expect(res.status).toBe(201);
      expect(getNextNumeroComprobante).toHaveBeenCalledWith(BigInt(TENANT), 3, null, tx);
      const args = argsDe(createFacturaC);
      expect(args).toHaveLength(12);
      expect(args[0]).toBe(tx);
      expect(args[1]).toMatchObject({ tipoComprobante: 3 });
      expect(args[2]).toBe(BigInt(TENANT));
      expect(args[3]).toBe(USUARIO_ID);
      expect(args[4]).toBe(EMPLEADO_ID);
      expect(args[5]).toBe(NUMERO);
      expect(args[6]).toBe(5);
      expect(args[7]).toBe(true);
      expect(args[8]).toBe(SUCURSAL_ID);
      expect(args[9]).toBe(CAJA_ID);
      expect(args[10]).toBe(false);
    });

    it("Presupuesto: llama a createPresupuesto con 11 argumentos (sin IVA ni esDiferido) y descuentaStock según la opción de presupuestos", async () => {
      const res = await POST(pedido({ tipoComprobante: 4, clienteId: 5 }));

      expect(res.status).toBe(201);
      expect(getNextNumeroComprobante).toHaveBeenCalledWith(BigInt(TENANT), 4, null, tx);
      const args = argsDe(createPresupuesto);
      expect(args).toHaveLength(11);
      expect(args[0]).toBe(tx);
      expect(args[1]).toMatchObject({ tipoComprobante: 4 });
      expect(args[2]).toBe(BigInt(TENANT));
      expect(args[3]).toBe(USUARIO_ID);
      expect(args[4]).toBe(EMPLEADO_ID);
      expect(args[5]).toBe(NUMERO);
      expect(args[6]).toBe(5);
      expect(args[7]).toBe(false);
      expect(args[8]).toBe(SUCURSAL_ID);
      expect(args[9]).toBe(CAJA_ID);
    });

    it("Presupuesto con la opción de presupuestos prendida: descuentaStock true", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        ...configBase,
        FacturaDescuentaStock: false,
        PresupuestoDescuentaStock: true,
      } as any);

      await POST(pedido({ tipoComprobante: 4, clienteId: 5 }));

      expect(argsDe(createPresupuesto)[7]).toBe(true);
    });

    it("Remito: llama a createRemito con 11 argumentos y descuentaStock según la opción de remitos", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        ...configBase,
        FacturaDescuentaStock: false,
        RemitoDescuentaStock: true,
      } as any);

      const res = await POST(pedido({ tipoComprobante: 5, clienteId: 5 }));

      expect(res.status).toBe(201);
      expect(getNextNumeroComprobante).toHaveBeenCalledWith(BigInt(TENANT), 5, null, tx);
      const args = argsDe(createRemito);
      expect(args).toHaveLength(11);
      expect(args[0]).toBe(tx);
      expect(args[1]).toMatchObject({ tipoComprobante: 5 });
      expect(args[2]).toBe(BigInt(TENANT));
      expect(args[3]).toBe(USUARIO_ID);
      expect(args[4]).toBe(EMPLEADO_ID);
      expect(args[5]).toBe(NUMERO);
      expect(args[6]).toBe(5);
      expect(args[7]).toBe(true);
      expect(args[8]).toBe(SUCURSAL_ID);
      expect(args[9]).toBe(CAJA_ID);
    });

    it("Cuenta corriente de cliente: llama a createCuentaCorrienteCliente con 9 argumentos, sin descuentaStock", async () => {
      const res = await POST(pedido({ tipoComprobante: 7, clienteId: 5 }));

      expect(res.status).toBe(201);
      expect(getNextNumeroComprobante).toHaveBeenCalledWith(BigInt(TENANT), 7, null, tx);
      const args = argsDe(createCuentaCorrienteCliente);
      expect(args).toHaveLength(9);
      expect(args[0]).toBe(tx);
      expect(args[1]).toMatchObject({ tipoComprobante: 7 });
      expect(args[2]).toBe(BigInt(TENANT));
      expect(args[3]).toBe(USUARIO_ID);
      expect(args[4]).toBe(EMPLEADO_ID);
      expect(args[5]).toBe(NUMERO);
      expect(args[6]).toBe(5);
    });

    it("Cuenta corriente de cliente: pasa la caja y después la sucursal, en el orden de la firma del creador (corrección E12)", async () => {
      await POST(pedido({ tipoComprobante: 7, clienteId: 5 }));

      const args = argsDe(createCuentaCorrienteCliente);
      // La firma de createCuentaCorrienteCliente es: ..., clienteId, cajaId, sucursalId.
      expect(args[7]).toBe(CAJA_ID);
      expect(args[8]).toBe(SUCURSAL_ID);
    });

    it("la config sin registro: no descuenta stock ni es diferida", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);

      const res = await POST(pedido({ tipoComprobante: 2, clienteId: 5 }));
      const args = argsDe(createFacturaB);

      expect(res.status).toBe(201);
      expect(args[9]).toBe(false);
      expect(args[12]).toBe(false);
      expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
    });
  });

  /* ------------------------------ IVA y detalles ------------------------------ */

  describe("detalles, IVA y costo", () => {
    const articulosIva = [
      articuloDb({ Id: BigInt(1), Iva: { Porcentaje: "21.00" }, PrecioCosto: "50.00" }),
      articuloDb({ Id: BigInt(2), Descripcion: "Yerba", Iva: { Porcentaje: "10.50" }, PrecioCosto: "30.00" }),
      articuloDb({ Id: BigInt(3), Descripcion: "Libro", Iva: { Porcentaje: "27.00" }, PrecioCosto: "10.00" }),
    ];

    it("a cada renglón le pone el porcentaje de IVA del artículo y el costo total (costo × cantidad)", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue(articulosIva as any);

      await POST(
        pedido({
          detalles: [detalle(1, 5, 100), detalle(2, 2, 105), detalle(3, 1, 50)],
          formasPago: [{ tipoPago: 1, monto: 760 }],
        }),
      );

      expect((argsDe(createFacturaB)[1] as any).detalles).toEqual([
        { articuloId: 1, codigo: "001", descripcion: "Art 1", cantidad: 5, precio: 100, iva: 21, subtotal: 500, costo: 250 },
        { articuloId: 2, codigo: "002", descripcion: "Art 2", cantidad: 2, precio: 105, iva: 10.5, subtotal: 210, costo: 60 },
        { articuloId: 3, codigo: "003", descripcion: "Art 3", cantidad: 1, precio: 50, iva: 27, subtotal: 50, costo: 10 },
      ]);
    });

    it("suma el IVA 21 y el 10,5 incluidos en el precio; otras alícuotas no suman a ninguno", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue(articulosIva as any);

      await POST(
        pedido({
          detalles: [detalle(1, 5, 100), detalle(2, 2, 105), detalle(3, 1, 50)],
          formasPago: [{ tipoPago: 1, monto: 760 }],
        }),
      );

      const args = argsDe(createFacturaB);
      expect(args[7]).toBeCloseTo((500 * 21) / 121, 8);
      expect(args[8]).toBeCloseTo((210 * 10.5) / 110.5, 8);
    });

    it("con descuento: prorratea el descuento en la base imponible de cada renglón", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue(articulosIva.slice(0, 2) as any);

      await POST(
        pedido({
          detalles: [detalle(1, 5, 100), detalle(2, 2, 105)],
          descuento: 71,
          formasPago: [{ tipoPago: 1, monto: 639 }],
        }),
      );

      const args = argsDe(createFacturaB);
      const factor = 1 - 71 / 710;
      expect(args[7]).toBeCloseTo((500 * factor * 21) / 121, 8);
      expect(args[8]).toBeCloseTo((210 * factor * 10.5) / 110.5, 8);
      expect((args[1] as any).descuento).toBe(71);
    });

    it("le pasa al creador el comprobante parseado: descuento 0 por defecto y formas de pago", async () => {
      await POST(pedido());

      expect(argsDe(createFacturaB)[1]).toMatchObject({
        tipoComprobante: 2,
        descuento: 0,
        formasPago: [{ tipoPago: 1, monto: 500 }],
      });
    });
  });

  /* ------------------------------ Consumidor Final ------------------------------ */

  describe("cliente", () => {
    it("sin cliente (null): resuelve Consumidor Final con ensureConsumerFinal y usa ese id", async () => {
      const res = await POST(pedido({ clienteId: null }));

      expect(res.status).toBe(201);
      expect(ensureConsumerFinal).toHaveBeenCalledTimes(1);
      expect(ensureConsumerFinal).toHaveBeenCalledWith(tx, BigInt(TENANT));
      expect(tx.persona.findFirst).not.toHaveBeenCalled();
      expect(argsDe(createFacturaB)[6]).toBe(CONSUMIDOR_FINAL_ID);
    });

    it("sin clienteId en el body: también es Consumidor Final", async () => {
      await POST(pedido({ clienteId: undefined }));

      expect(ensureConsumerFinal).toHaveBeenCalledWith(tx, BigInt(TENANT));
      expect(argsDe(createFacturaB)[6]).toBe(CONSUMIDOR_FINAL_ID);
    });

    it("clienteId 0: también es Consumidor Final", async () => {
      await POST(pedido({ clienteId: 0 }));

      expect(ensureConsumerFinal).toHaveBeenCalledWith(tx, BigInt(TENANT));
      expect(tx.persona.findFirst).not.toHaveBeenCalled();
      expect(argsDe(createFacturaB)[6]).toBe(CONSUMIDOR_FINAL_ID);
    });

    it("Consumidor Final: el creador recibe el comprobante con clienteId 0 (se normaliza antes de resolverlo)", async () => {
      await POST(pedido({ clienteId: null }));

      expect((argsDe(createFacturaB)[1] as any).clienteId).toBe(0);
    });

    it("cliente de otro comercio (la búsqueda filtra por TenantId y no lo encuentra): hoy sale un Error común hacia handleError (500), y no se crea nada", async () => {
      tx.persona.findFirst.mockResolvedValue(null);

      const res = await POST(pedido({ clienteId: 77 }));

      expect(tx.persona.findFirst).toHaveBeenCalledWith({
        where: { Id: 77, TenantId: BigInt(TENANT) },
      });
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "Error interno" });
      expect(handleError).toHaveBeenCalledTimes(1);
      const error = vi.mocked(handleError).mock.calls[0][0] as Error;
      expect(error).toBeInstanceOf(Error);
      expect(error.message).toBe("Cliente no encontrado");
      expect(ensureConsumerFinal).not.toHaveBeenCalled();
      expect(getNextNumeroComprobante).not.toHaveBeenCalled();
      for (const creador of creadores) expect(creador).not.toHaveBeenCalled();
      expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("cuenta corriente de cliente sin cliente (Consumidor Final): Error 'Cliente no encontrado' hacia handleError, sin numerar ni crear", async () => {
      const res = await POST(pedido({ tipoComprobante: 7, clienteId: null }));

      expect(res.status).toBe(500);
      expect(ensureConsumerFinal).toHaveBeenCalledTimes(1);
      const error = vi.mocked(handleError).mock.calls[0][0] as Error;
      expect(error.message).toBe("Cliente no encontrado");
      expect(getNextNumeroComprobante).not.toHaveBeenCalled();
      expect(createCuentaCorrienteCliente).not.toHaveBeenCalled();
    });

    it("cuenta corriente de cliente a un cliente de otro comercio: 'Cliente no encontrado' hacia handleError", async () => {
      tx.persona.findFirst.mockResolvedValue(null);

      const res = await POST(pedido({ tipoComprobante: 7, clienteId: 77 }));

      expect(res.status).toBe(500);
      expect((vi.mocked(handleError).mock.calls[0][0] as Error).message).toBe("Cliente no encontrado");
      expect(createCuentaCorrienteCliente).not.toHaveBeenCalled();
    });

    it("un error de un creador sale por handleError (500) y no dispara ARCA ni el aviso de stock", async () => {
      const fallo = new Error("falló la base");
      vi.mocked(createFacturaB).mockRejectedValue(fallo);
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

      const res = await POST(pedido());

      expect(res.status).toBe(500);
      expect(handleError).toHaveBeenCalledWith(fallo);
      expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });
  });

  /* ------------------------------ Modo diferido ------------------------------ */

  describe("modo diferido (PuestoCajaSeparado + factura)", () => {
    beforeEach(() => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        ...configBase,
        PuestoCajaSeparado: true,
      } as any);
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    });

    it("Factura B: no busca la caja, pasa cajaId sin definir y esDiferido true", async () => {
      const res = await POST(pedido({ tipoComprobante: 2, clienteId: 5, formasPago: [] }));

      expect(res.status).toBe(201);
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
      expect(resolverSesionCaja).toHaveBeenCalledTimes(1);
      const args = argsDe(createFacturaB);
      expect(args).toHaveLength(14);
      expect(args[11]).toBeUndefined();
      expect(args[12]).toBe(true);
    });

    it("sin formas de pago se acepta; con formas (cualquier total) se rechaza con 400 antes de escribir", async () => {
      const sinFormas = await POST(pedido({ formasPago: [] }));
      const distinto = await POST(pedido({ formasPago: [{ tipoPago: 1, monto: 1 }] }));

      expect(sinFormas.status).toBe(201);
      expect(distinto.status).toBe(400);
      expect(createFacturaB).toHaveBeenCalledTimes(1);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    // Cambia en FISC-003 T11: antes arcaStatus era null; ahora es PENDIENTE con fiscal `No`
    it("la respuesta trae esDiferido true, arcaStatus PENDIENTE y fiscal `No`, y no llama a ARCA", async () => {
      const res = await POST(pedido({ formasPago: [] }));
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.comprobante.esDiferido).toBe(true);
      expect(data.comprobante.arcaStatus).toBe("PENDIENTE");
      expect(data.comprobante.fiscal.estadoVisible).toBe("No");
      expect(data.comprobante.fiscal.mensaje).toContain("se autorizará en ARCA cuando se cobre");
      // FISC-003 T11: crearVenta consulta si ARCA está habilitada sólo para informar el
      // estado fiscal (`No`: se autoriza al cobrar); la venta diferida nunca autoriza
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("Factura A: esDiferido true y sin caja", async () => {
      receptorRI();

      const res = await POST(pedido({ tipoComprobante: 1, clienteId: 5, formasPago: [] }));

      expect(res.status).toBe(201);
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
      const args = argsDe(createFacturaA);
      expect(args[11]).toBeUndefined();
      expect(args[12]).toBe(true);
    });

    it("Factura C: esDiferido true y sin caja", async () => {
      const res = await POST(pedido({ tipoComprobante: 3, clienteId: 5, formasPago: [] }));

      expect(res.status).toBe(201);
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
      const args = argsDe(createFacturaC);
      expect(args[9]).toBeUndefined();
      expect(args[10]).toBe(true);
    });

    it("Presupuesto y Remito: no son diferidos, siguen buscando la caja y validando las formas de pago", async () => {
      const presupuesto = await POST(pedido({ tipoComprobante: 4, clienteId: 5 }));
      const remito = await POST(pedido({ tipoComprobante: 5, clienteId: 5 }));
      const sinSumar = await POST(pedido({ tipoComprobante: 4, formasPago: [{ tipoPago: 1, monto: 1 }] }));

      expect(presupuesto.status).toBe(201);
      expect(remito.status).toBe(201);
      expect(sinSumar.status).toBe(400);
      // La del tercero se rechaza por las formas de pago antes de abrir la tx
      expect(exigirCajaParaEscritura).toHaveBeenCalledTimes(2);
      expect(argsDe(createPresupuesto)[9]).toBe(CAJA_ID);
      expect(argsDe(createRemito)[9]).toBe(CAJA_ID);
    });

    it("Cuenta corriente de cliente: no es diferida, exige caja", async () => {
      sinCajaAbierta();

      const res = await POST(pedido({ tipoComprobante: 7, clienteId: 5 }));

      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe("No hay una caja abierta en esta sucursal");
    });

    it("sin PuestoCajaSeparado la factura no es diferida", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        ...configBase,
        PuestoCajaSeparado: false,
      } as any);

      await POST(pedido({ tipoComprobante: 2, clienteId: 5 }));

      expect(argsDe(createFacturaB)[11]).toBe(CAJA_ID);
      expect(argsDe(createFacturaB)[12]).toBe(false);
    });
  });

  /* ------------------------------ Respuesta y ARCA ------------------------------ */

  describe("respuesta 201 y ARCA", () => {
    it("sin facturación electrónica: 201 con el cuerpo exacto", async () => {
      const res = await POST(pedido());

      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({
        comprobante: {
          id: 55,
          numero: NUMERO,
          tipoComprobante: 2,
          total: 500,
          fecha: "2026-12-03T12:00:00.000Z",
          esDiferido: false,
          arcaStatus: null,
          fiscal: {
            estadoVisible: "No aplica",
            mensaje: "La venta quedó registrada. El comercio no tiene ARCA habilitada.",
          },
          datosImpresion: datosImpresionFalsos,
        },
      });
    });

    it("ARCA autoriza: arcaStatus AUTORIZADO con CAE, vencimiento y número de ARCA", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "76123456789012",
        caeFchVto: "20261212",
        cbteNumero: 48,
        estadoVisible: "Sí",
      } as any);

      const res = await POST(pedido());

      expect(res.status).toBe(201);
      expect(isFacturacionElectronicaHabilitada).toHaveBeenCalledWith(BigInt(TENANT));
      expect(autorizarComprobante).toHaveBeenCalledWith(BigInt(55), BigInt(TENANT), SUCURSAL_ID, {
        procesoOrigen: "VENTA",
        usuarioId: expect.any(BigInt),
      });
      expect(await res.json()).toEqual({
        comprobante: {
          id: 55,
          numero: NUMERO,
          tipoComprobante: 2,
          total: 500,
          fecha: "2026-12-03T12:00:00.000Z",
          esDiferido: false,
          arcaStatus: "AUTORIZADO",
          cae: "76123456789012",
          caeFchVto: "20261212",
          cbteNumero: 48,
          fiscal: {
            estadoVisible: "Sí",
            mensaje: "La venta quedó registrada y la factura fue autorizada por ARCA.",
            cae: "76123456789012",
            cbteNumero: 48,
          },
          datosImpresion: datosImpresionFalsos,
        },
      });
    });

    it("ARCA rechaza: arcaStatus RECHAZADO con los errores y observaciones unidos, y sin cbteNumero", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: false,
        errores: "10016: fecha anterior",
        observaciones: "revisar",
        resultado: "R",
        estadoVisible: "Rechazada",
        motivo: "RECHAZO_ARCA",
      } as any);
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      const res = await POST(pedido());
      warnSpy.mockRestore();

      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({
        comprobante: {
          id: 55,
          numero: NUMERO,
          tipoComprobante: 2,
          total: 500,
          fecha: "2026-12-03T12:00:00.000Z",
          esDiferido: false,
          arcaStatus: "RECHAZADO",
          arcaErrores: "10016: fecha anterior | revisar",
          fiscal: {
            estadoVisible: "Rechazada",
            mensaje:
              "La venta quedó registrada, pero ARCA rechazó la factura: 10016: fecha anterior | revisar. Corregí lo que corresponda y reprocesala desde Caja.",
            motivo: "RECHAZO_ARCA",
          },
          datosImpresion: datosImpresionFalsos,
        },
      });
    });

    it("ARCA rechaza sin observaciones: arcaErrores trae solo los errores", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: false,
        errores: "10016: fecha anterior",
      } as any);
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      const data = await (await POST(pedido())).json();
      warnSpy.mockRestore();

      expect(data.comprobante.arcaErrores).toBe("10016: fecha anterior");
    });

    it.each([2, 3])("el tipo %i pasa por ARCA cuando está habilitada", async (tipo) => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1", caeFchVto: "2", cbteNumero: 1 } as any);

      await POST(pedido({ tipoComprobante: tipo, clienteId: 5 }));

      expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    });

    it("Factura A pasa por ARCA cuando está habilitada", async () => {
      receptorRI();
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1", caeFchVto: "2", cbteNumero: 1 } as any);

      await POST(pedido({ tipoComprobante: 1, clienteId: 5 }));

      expect(autorizarComprobante).toHaveBeenCalledTimes(1);
    });

    it.each([4, 5, 7])("el tipo %i no consulta ni llama a ARCA", async (tipo) => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

      const res = await POST(pedido({ tipoComprobante: tipo, clienteId: 5 }));

      expect(res.status).toBe(201);
      expect((await res.json()).comprobante.arcaStatus).toBeNull();
      expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("el tipo y el id de la respuesta salen del comprobante que devolvió el creador", async () => {
      const res = await POST(pedido({ tipoComprobante: 4, clienteId: 5 }));
      const data = await res.json();

      expect(data.comprobante.tipoComprobante).toBe(4);
      expect(data.comprobante.id).toBe(55);
      expect(data.comprobante.total).toBe(500);
    });
  });

  /* ------------------------------ Aviso de stock bajo ------------------------------ */

  describe("aviso de stock bajo", () => {
    it("si el comprobante descuenta stock: avisa con los artículos que descuentan, después de la transacción", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({ Id: BigInt(1), DescuentaStock: true }),
        articuloDb({ Id: BigInt(2), Descripcion: "Servicio", DescuentaStock: false }),
        articuloDb({ Id: BigInt(3), Descripcion: "Alfajor", DescuentaStock: true }),
      ] as any);

      const res = await POST(
        pedido({
          detalles: [detalle(1, 1, 100), detalle(2, 1, 100), detalle(3, 1, 100)],
          formasPago: [{ tipoPago: 1, monto: 300 }],
        }),
      );

      expect(res.status).toBe(201);
      expect(triggerStockBajoNotifications).toHaveBeenCalledTimes(1);
      expect(triggerStockBajoNotifications).toHaveBeenCalledWith(
        BigInt(TENANT),
        SUCURSAL_ID,
        [BigInt(1), BigInt(3)],
      );
      const ordenCreador = vi.mocked(createFacturaB).mock.invocationCallOrder[0];
      const ordenAviso = vi.mocked(triggerStockBajoNotifications).mock.invocationCallOrder[0];
      expect(ordenAviso).toBeGreaterThan(ordenCreador);
    });

    it("si el comprobante no descuenta stock: no avisa", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        ...configBase,
        FacturaDescuentaStock: false,
      } as any);

      await POST(pedido());

      expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
    });

    it("si NotificacionesStockBajo es false: no avisa", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        ...configBase,
        NotificacionesStockBajo: false,
      } as any);

      await POST(pedido());

      expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
    });

    it("si NotificacionesStockBajo no está definido: avisa (solo el false lo apaga)", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        FacturaDescuentaStock: true,
        PuestoCajaSeparado: false,
      } as any);

      await POST(pedido());

      expect(triggerStockBajoNotifications).toHaveBeenCalledTimes(1);
    });

    it("si ninguno de los artículos descuenta stock: no avisa", async () => {
      vi.mocked(prisma.articulo.findMany).mockResolvedValue([
        articuloDb({ DescuentaStock: false }),
      ] as any);

      await POST(pedido());

      expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
    });

    it("un presupuesto que descuenta stock también avisa", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        ...configBase,
        FacturaDescuentaStock: false,
        PresupuestoDescuentaStock: true,
      } as any);

      await POST(pedido({ tipoComprobante: 4, clienteId: 5 }));

      expect(triggerStockBajoNotifications).toHaveBeenCalledWith(
        BigInt(TENANT),
        SUCURSAL_ID,
        [BigInt(1)],
      );
    });

    it("una venta diferida que descuenta stock también avisa", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        ...configBase,
        PuestoCajaSeparado: true,
      } as any);

      await POST(pedido({ formasPago: [] }));

      expect(triggerStockBajoNotifications).toHaveBeenCalledTimes(1);
    });

    it("si el aviso falla, la venta responde 201 igual y se registra el error", async () => {
      const fallo = new Error("sin conexión");
      vi.mocked(triggerStockBajoNotifications).mockRejectedValue(fallo);
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const res = await POST(pedido());
      await new Promise((r) => setTimeout(r, 0));
      const llamadas = errorSpy.mock.calls.slice();
      errorSpy.mockRestore();

      expect(res.status).toBe(201);
      expect(llamadas).toContainEqual(["[stockBajo] Error al verificar notificaciones:", fallo]);
    });

    it("en un rechazo (sin caja) no avisa", async () => {
      sinCajaAbierta();

      await POST(pedido());

      expect(triggerStockBajoNotifications).not.toHaveBeenCalled();
    });
  });

  /* ---------------- Tarea 5: sucursal del header (SPEC-VENT-001, D6, R9, E13) ---------------- */

  describe("sucursal del header (SPEC-VENT-001, tarea 5)", () => {
    const SUCURSAL_HEADER = BigInt(99); // distinta de la EsDefault (SUCURSAL_ID = 2)

    it("con sucursalId en getAuthContext usa esa y no la EsDefault: creador, stock de la sucursal, ARCA y aviso de stock", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({
        ...authOk,
        tenantId: TENANT,
        sucursalId: 99,
      } as any);
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "76123456789012",
        caeFchVto: "20261212",
        cbteNumero: 48,
      } as any);

      const res = await POST(pedido());

      expect(res.status).toBe(201);
      // El creador recibe la sucursal del header
      expect(argsDe(createFacturaB)[10]).toBe(SUCURSAL_HEADER);
      expect(argsDe(createFacturaB)[10]).not.toBe(SUCURSAL_ID);
      // El stock se lee de esa sucursal (artículo y componentes de combo)
      const consulta = vi.mocked(prisma.articulo.findMany).mock.calls[0][0] as any;
      expect(consulta.include.ArticuloStock).toEqual({ where: { SucursalId: SUCURSAL_HEADER } });
      expect(consulta.include.ArticulosCombo.include.Componente.include.ArticuloStock).toEqual({
        where: { SucursalId: SUCURSAL_HEADER },
      });
      // ARCA recibe la misma sucursal
      expect(autorizarComprobante).toHaveBeenCalledWith(BigInt(55), BigInt(TENANT), SUCURSAL_HEADER, {
        procesoOrigen: "VENTA",
        usuarioId: expect.any(BigInt),
      });
      // El aviso de stock bajo, también
      expect(triggerStockBajoNotifications).toHaveBeenCalledWith(
        BigInt(TENANT),
        SUCURSAL_HEADER,
        [BigInt(1)],
      );
    });

    it("con la sucursal del header no hace falta que el usuario tenga EsDefault", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({
        ...authOk,
        tenantId: TENANT,
        sucursalId: 99,
      } as any);
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
        ...usuarioCaract,
        Sucursales: [],
      } as any);

      const res = await POST(pedido());

      expect(res.status).toBe(201);
      expect(argsDe(createFacturaB)[10]).toBe(SUCURSAL_HEADER);
    });

    it.each([
      ["sucursalId: 0", { sucursalId: 0 }],
      ["sucursalId ausente", {}],
    ])("sin header (%s) usa la EsDefault del usuario, como antes", async (_nombre, extra) => {
      vi.mocked(getAuthContext).mockResolvedValue({
        ...authOk,
        tenantId: TENANT,
        ...extra,
      } as any);
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(autorizarComprobante).mockResolvedValue({ success: true } as any);

      const res = await POST(pedido());

      expect(res.status).toBe(201);
      expect(argsDe(createFacturaB)[10]).toBe(SUCURSAL_ID);
      const consulta = vi.mocked(prisma.articulo.findMany).mock.calls[0][0] as any;
      expect(consulta.include.ArticuloStock).toEqual({ where: { SucursalId: SUCURSAL_ID } });
      expect(autorizarComprobante).toHaveBeenCalledWith(BigInt(55), BigInt(TENANT), SUCURSAL_ID, {
        procesoOrigen: "VENTA",
        usuarioId: expect.any(BigInt),
      });
      expect(triggerStockBajoNotifications).toHaveBeenCalledWith(
        BigInt(TENANT),
        SUCURSAL_ID,
        [BigInt(1)],
      );
    });

    it("sin header y sin EsDefault: 401 'Error, Sucursal no encontrada' y no guarda nada (E13)", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({
        ...authOk,
        tenantId: TENANT,
        sucursalId: 0,
      } as any);
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
        ...usuarioCaract,
        Sucursales: [],
      } as any);

      const res = await POST(pedido());

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Error, Sucursal no encontrada" });
      expect(handleError).not.toHaveBeenCalled();
      nadaGuardado();
    });

    it("sucursal ajena: si getAuthContext lanza el 403, responde 403 y no consulta al usuario ni guarda nada", async () => {
      vi.mocked(getAuthContext).mockRejectedValue(
        new PermisoError("No tenés acceso a esa sucursal", 403),
      );

      const res = await POST(pedido());

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "No tenés acceso a esa sucursal" });
      expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
      expect(prisma.articulo.findMany).not.toHaveBeenCalled();
      nadaGuardado();
    });
  });

  /* ------------- Caracterización CAJA-001 T02: diferido, crédito y estado ------------- */

  describe("diferido vs cuenta corriente vs estado fiscal (SPEC-CAJA-001 T02, caracterización)", () => {
    const conPuestoSeparado = () =>
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        ...configBase,
        PuestoCajaSeparado: true,
      } as any);

    it("diferido con formas de pago en el payload: 400 antes de escribir (no quedan FormaPago huérfanas)", async () => {
      conPuestoSeparado();

      const res = await POST(
        pedido({ tipoComprobante: 2, clienteId: 5, formasPago: [{ tipoPago: 1, monto: 500 }] }),
      );

      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain("venta diferida no lleva formas de pago");
      nadaGuardado();
      expect(resolverSesionCaja).not.toHaveBeenCalled();
    });

    it("diferido con una forma CUENTA_CORRIENTE: también se rechaza (el diferido no lleva formas)", async () => {
      conPuestoSeparado();

      const res = await POST(
        pedido({ tipoComprobante: 2, clienteId: 5, formasPago: [{ tipoPago: 4, monto: 500 }] }),
      );

      expect(res.status).toBe(400);
      nadaGuardado();
    });

    // SPEC-CTA-001 PQ2: la cuenta corriente exige ActivarCtaCte (el límite sigue sin validarse)
    it("venta común a cuenta corriente a un cliente con la cuenta corriente activa: se acepta sin validar el límite y el creador recibe la forma", async () => {
      tx.persona_Cliente.findFirst.mockResolvedValue({ ActivarCtaCte: true, DiasPlazoPago: null });
      const res = await POST(
        pedido({ tipoComprobante: 2, clienteId: 5, formasPago: [{ tipoPago: 4, monto: 500 }] }),
      );

      expect(res.status).toBe(201);
      const args = argsDe(createFacturaB);
      expect((args[1] as any).formasPago).toEqual([{ tipoPago: 4, monto: 500 }]);
      expect(args[11]).toBe(CAJA_ID);
      expect(args[12]).toBe(false);
    });

    it("la caja se resuelve DENTRO de la transacción, después del timeout de locks y antes del número", async () => {
      const res = await POST(pedido({ tipoComprobante: 2, clienteId: 5 }));

      expect(res.status).toBe(201);
      const orden = (m: unknown) =>
        (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[0];
      expect(orden(prisma.$transaction)).toBeLessThan(orden(configurarTimeoutLocks));
      expect(orden(configurarTimeoutLocks)).toBeLessThan(orden(exigirCajaParaEscritura));
      expect(orden(exigirCajaParaEscritura)).toBeLessThan(orden(getNextNumeroComprobante));
      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][0]).toBe(tx);
    });

    // Caracterización CAJA-001 T02: comportamiento actual
    it("recibo de cuenta corriente (tipo 7) con PuestoCajaSeparado: no es diferido, recibe caja y sucursal y exige que las formas sumen", async () => {
      conPuestoSeparado();

      const ok = await POST(pedido({ tipoComprobante: 7, clienteId: 5 }));
      const sinFormas = await POST(pedido({ tipoComprobante: 7, clienteId: 5, formasPago: [] }));

      expect(ok.status).toBe(201);
      expect((await ok.json()).comprobante.esDiferido).toBe(false);
      const args = argsDe(createCuentaCorrienteCliente);
      expect(args[7]).toBe(CAJA_ID);
      expect(args[8]).toBe(SUCURSAL_ID);
      expect(sinFormas.status).toBe(400);
    });

    // Caracterización CAJA-001 T02. Cambió en FISC-003 T11: el diferido sigue sin llamar a
    // ARCA, pero ya no sale con arcaStatus null: es PENDIENTE y fiscal.estadoVisible `No`.
    it("un diferido no llama a ARCA: arcaStatus PENDIENTE y fiscal `No` aunque la facturación electrónica esté habilitada", async () => {
      conPuestoSeparado();
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

      const res = await POST(pedido({ tipoComprobante: 2, clienteId: 5, formasPago: [] }));
      const { comprobante } = await res.json();

      expect(comprobante.esDiferido).toBe(true);
      expect(comprobante.arcaStatus).toBe("PENDIENTE");
      expect(comprobante.fiscal.estadoVisible).toBe("No");
      expect(comprobante.cae).toBeUndefined();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });
  });

  /* ------------- Caja de la sucursal de la venta (CAJA-3), resuelta en la tx (T07) ------------- */

  describe("caja de la sucursal de la venta (CAJA-001 T07)", () => {
    it("sin caja en la sucursal: 409 del resolver y no guarda nada (ya no hay aviso de 'caja abierta en otra sucursal')", async () => {
      sinCajaAbierta();

      const res = await POST(pedido());

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "No hay una caja abierta en esta sucursal" });
      nadaGuardadoEnTx();
    });

    it("también rechaza un Presupuesto y una cuenta corriente de cliente", async () => {
      sinCajaAbierta();
      const presupuesto = await POST(pedido({ tipoComprobante: 4 }));
      const ctaCte = await POST(pedido({ tipoComprobante: 7, clienteId: 5 }));

      expect(presupuesto.status).toBe(409);
      expect(ctaCte.status).toBe(409);
      nadaGuardadoEnTx();
    });

    it("con la caja abierta en la sucursal resuelve una sola vez y la pasa al creador", async () => {
      const res = await POST(pedido());

      expect(res.status).toBe(201);
      expect(exigirCajaParaEscritura).toHaveBeenCalledTimes(1);
      expect(argsDe(createFacturaB)[11]).toBe(CAJA_ID);
    });

    it("en modo diferido (factura con PuestoCajaSeparado) toma la autorización de la sucursal pero no exige caja", async () => {
      vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
        ...configBase,
        PuestoCajaSeparado: true,
      } as any);
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      sinCajaAbierta();

      const res = await POST(pedido({ tipoComprobante: 2, clienteId: 5, formasPago: [] }));

      expect(res.status).toBe(201);
      expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
      expect(resolverSesionCaja).toHaveBeenCalledTimes(1);
    });
  });

  /* ------------- Matriz transversal de caja (CAJA-001 T07): actor, body y medios ------------- */

  describe("matriz transversal de caja (CAJA-001 T07)", () => {
    it("el tenant, el actor, el empleado, la sucursal y la caja nunca salen del body", async () => {
      const res = await POST(
        pedido({
          tenantId: 999,
          usuarioId: 999,
          empleadoId: 999,
          sucursalId: 999,
          cajaId: 999,
          responsableId: 999,
        }),
      );

      expect(res.status).toBe(201);
      expect(vi.mocked(exigirCajaParaEscritura).mock.calls[0][1]).toEqual({
        tenantId: BigInt(TENANT),
        usuarioId: USUARIO_ID,
        sucursalId: SUCURSAL_ID,
      });
      const a = argsDe(createFacturaB);
      expect(a[2]).toBe(BigInt(TENANT));
      expect(a[3]).toBe(USUARIO_ID);
      expect(a[4]).toBe(EMPLEADO_ID);
      expect(a[10]).toBe(SUCURSAL_ID);
      expect(a[11]).toBe(CAJA_ID);
    });

    it("COMPARTIDA: quien vende es el actor aunque la caja la haya abierto otro usuario", async () => {
      vi.mocked(exigirCajaParaEscritura).mockResolvedValue({
        caja: { Id: CAJA_ID, UsuarioAperturaId: BigInt(99) },
        modalidad: "COMPARTIDA",
      } as any);

      const res = await POST(pedido());

      expect(res.status).toBe(201);
      expect(argsDe(createFacturaB)[3]).toBe(USUARIO_ID);
      expect(argsDe(createFacturaB)[11]).toBe(CAJA_ID);
    });

    it.each([0, 6, 99, -1, 2.5])(
      "tipoPago %s en el body: 400 antes de abrir la transacción, sin lock ni creador",
      async (tipoPago) => {
        const res = await POST(pedido({ formasPago: [{ tipoPago, monto: 500 }] }));

        expect(res.status).toBe(400);
        nadaGuardado();
        expect(configurarTimeoutLocks).not.toHaveBeenCalled();
        expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
      },
    );

    it("varias líneas del mismo medio llegan una por una al creador (no se juntan)", async () => {
      const res = await POST(
        pedido({
          formasPago: [
            { tipoPago: 1, monto: 200 },
            { tipoPago: 1, monto: 300 },
          ],
        }),
      );

      expect(res.status).toBe(201);
      expect((argsDe(createFacturaB)[1] as any).formasPago).toEqual([
        { tipoPago: 1, monto: 200 },
        { tipoPago: 1, monto: 300 },
      ]);
    });

    it("la transacción de la venta lleva timeout de 30 s", async () => {
      await POST(pedido());

      expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
    });

    it("403 del resolver: no se crea nada, no se numera y no se llama a ARCA", async () => {
      vi.mocked(exigirCajaParaEscritura).mockRejectedValue(
        createError.forbidden("No tenés permiso para operar la caja de esta sucursal"),
      );
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

      const res = await POST(pedido());

      expect(res.status).toBe(403);
      nadaGuardadoEnTx();
      expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
    });
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-001 T02 (estado comercial vs fiscal) + SPEC-FISC-003 T10: GET y PATCH de
// comprobantes. El estado comercial de una factura vive en Comprobante_Factura.Estado y
// el fiscal en FacturaElectronica; el PATCH decide por el subestado técnico fiscal y no
// toca el comercial. GET y PATCH validan el acceso a comprobante.SucursalId.
// ---------------------------------------------------------------------------
describe("GET y PATCH /api/comprobantes: estado comercial vs fiscal, sucursal y permisos (CAJA-001 T02, FISC-003 T10)", () => {
  const patch = (body: Record<string, unknown>) =>
    new NextRequest("http://localhost:3000/api/comprobantes", {
      method: "PATCH",
      body: JSON.stringify(body),
    });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(handleError).mockImplementation(handleErrorConStatus as any);
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, tenantId: 7, sucursalId: 3 } as any);
    vi.mocked(prisma.comprobante.findUnique).mockReset();
    vi.mocked(datosImpresionDeComprobanteONulo).mockResolvedValue(null as any);
    prepararTxPatch();
  });

  afterEach(() => {
    vi.mocked(handleError).mockImplementation(handleErrorOriginal as any);
  });

  describe("GET", () => {
    const comprobanteBasico = {
      Id: 55,
      TenantId: 7,
      SucursalId: 2,
      Numero: 12,
      TipoComprobante: 2,
      Total: "100.00",
      Fecha: new Date("2026-12-01T12:00:00Z"),
      Comprobante_Factura: null,
      Comprobante_CuentaCorriente: null,
    };
    const pedir = (query = "id=55") =>
      GET(new NextRequest(`http://localhost:3000/api/comprobantes?${query}`));

    it("pide ventas:get (FIS-D09) y filtra por Id y comercio; el control de sucursal es aparte, sobre el comprobante", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobanteBasico as any);

      const res = await pedir();

      expect(res.status).toBe(200);
      expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "ventas:get" });
      const arg = vi.mocked(prisma.comprobante.findUnique).mock.calls[0][0] as any;
      expect(arg.where).toEqual({ Id: BigInt(55), TenantId: BigInt(7) });
      expect(arg.where).not.toHaveProperty("SucursalId");
    });

    it("sin detalle solo trae de la FE lo mínimo para el estado visible, y no la devuelve", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue({
        ...comprobanteBasico,
        FacturaElectronica: { Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "7612", CbteNumero: 3 },
      } as any);

      const res = await pedir();
      const data = await res.json();

      const include = (vi.mocked(prisma.comprobante.findUnique).mock.calls[0][0] as any).include;
      expect(include).toEqual({
        FacturaElectronica: { select: { Estado: true, EstadoTecnico: true, CAE: true, CbteNumero: true } },
      });
      expect(data.estadoVisible).toBe("Sí");
      expect(data).not.toHaveProperty("FacturaElectronica");
    });

    it("con detalle=true trae por separado Comprobante_Factura (estado comercial), FacturaElectronica (fiscal) y FormaPago, y la devuelve", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue({
        ...comprobanteBasico,
        FacturaElectronica: { Estado: "RECHAZADO", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO", CAE: null },
      } as any);

      const res = await pedir("id=55&detalle=true");
      const data = await res.json();

      const include = (vi.mocked(prisma.comprobante.findUnique).mock.calls[0][0] as any).include;
      expect(include.FormaPago).toBeTruthy();
    expect(JSON.stringify(include.FormaPago)).not.toContain("NumeroTarjeta");
      expect(include.FacturaElectronica).toBe(true);
      expect(include.Comprobante_Factura).toBeDefined();
      expect(include.DetalleComprobante).toBe(true);
      expect(data.FacturaElectronica.EstadoTecnico).toBe("RECHAZO_ARCA_CONFIRMADO");
      expect(data.estadoVisible).toBe("Rechazada");
    });

    it.each([
      ["sin FE en una factura", null, 2, "No"],
      ["sin FE en un presupuesto (no va a ARCA)", null, 4, "No aplica"],
      ["NO_SOLICITADA", { Estado: "PENDIENTE", EstadoTecnico: "NO_SOLICITADA" }, 2, "No"],
      ["ERROR_PREVALIDACION", { Estado: "PENDIENTE", EstadoTecnico: "ERROR_PREVALIDACION" }, 2, "No"],
      ["PENDIENTE_PROCESAMIENTO", { Estado: "PENDIENTE", EstadoTecnico: "PENDIENTE_PROCESAMIENTO" }, 2, "Pendiente"],
      ["SOLICITANDO", { Estado: "PENDIENTE", EstadoTecnico: "SOLICITANDO", CbteNumero: 5 }, 2, "Procesando"],
      ["RESULTADO_INCIERTO", { Estado: "PENDIENTE", EstadoTecnico: "RESULTADO_INCIERTO", CbteNumero: 5 }, 2, "Por verificar"],
      ["RECHAZO_ARCA_CONFIRMADO", { Estado: "RECHAZADO", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO" }, 2, "Rechazada"],
      ["INCONSISTENTE", { Estado: "PENDIENTE", EstadoTecnico: "INCONSISTENTE", CbteNumero: 5 }, 2, "Inconsistente"],
      ["AUTORIZADO", { Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "76123456789012", CbteNumero: 5 }, 2, "Sí"],
      ["sintético histórico (no es un rechazo de ARCA)", { Estado: "RECHAZADO", EstadoTecnico: "HISTORICO_SIN_EVIDENCIA", DocTipo: 99, CbteNumero: 0 }, 2, "No"],
      ["histórico PENDIENTE con número (posible envío)", { Estado: "PENDIENTE", EstadoTecnico: "HISTORICO_SIN_EVIDENCIA", CbteNumero: 8 }, 2, "Por verificar"],
    ])("estadoVisible: %s -> %s", async (_nombre, fe, tipo, esperado) => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue({
        ...comprobanteBasico,
        TipoComprobante: tipo,
        FacturaElectronica: fe,
      } as any);

      const data = await (await pedir()).json();

      expect(data.estadoVisible).toBe(esperado);
    });

    it("una factura sin FE en un comercio que no emite con ARCA es No aplica (como la respuesta de la venta)", async () => {
      vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue({
        ...comprobanteBasico,
        TipoComprobante: 2,
        FacturaElectronica: null,
      } as any);

      const data = await (await pedir()).json();

      expect(data.estadoVisible).toBe("No aplica");
    });

    it("valida el acceso del usuario a la sucursal DEL comprobante, no a la del header", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobanteBasico as any);

      await pedir();

      expect(resolverAutorizacionFiscal).toHaveBeenCalledTimes(1);
      expect(resolverAutorizacionFiscal).toHaveBeenCalledWith(prisma, {
        tenantId: 7,
        usuarioId: 3,
        sucursalId: 2,
      });
    });

    it("sin acceso a la sucursal del comprobante responde 403 y no calcula los datos de impresión", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue({
        ...comprobanteBasico,
        SucursalId: 9, // distinta de la sucursal activa (3)
      } as any);
      vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({
        ...autorizacionFiscalOk,
        accesoSucursal: false,
      } as any);

      const res = await pedir();

      expect(res.status).toBe(403);
      expect(datosImpresionDeComprobanteONulo).not.toHaveBeenCalled();
    });

    it("el acceso a la sucursal se pide también con detalle=true", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobanteBasico as any);
      vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({
        ...autorizacionFiscalOk,
        accesoSucursal: false,
      } as any);

      expect((await pedir("id=55&detalle=true")).status).toBe(403);
    });

    it("un comprobante viejo sin sucursal solo lo ve un ADMINISTRADOR o SUPERADMIN", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue({
        ...comprobanteBasico,
        SucursalId: null,
      } as any);

      expect((await pedir()).status).toBe(403);
      expect(resolverAutorizacionFiscal).not.toHaveBeenCalled();

      vi.mocked(getAuthContext).mockResolvedValue({
        ...authOk,
        tenantId: 7,
        isAdministrador: true,
      } as any);
      expect((await pedir()).status).toBe(200);
    });
  });

  describe("PATCH", () => {
    const comprobante = (fe: Record<string, unknown> | null, extra: Record<string, unknown> = {}) => ({
      Id: BigInt(55),
      SucursalId: BigInt(2),
      TipoComprobante: 2,
      Fecha: new Date("2026-11-30T15:00:00Z"),
      FacturaElectronica: fe,
      ...extra,
    });

    it("pide comprobantes:set (ya no ventas:set) y busca por Id y comercio, incluyendo la FacturaElectronica", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobante(feRechazada()) as any);

      const res = await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(res.status).toBe(200);
      expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "comprobantes:set" });
      const arg = vi.mocked(prisma.comprobante.findUnique).mock.calls[0][0] as any;
      expect(arg.where).toEqual({ Id: BigInt(55), TenantId: BigInt(7) });
      expect(arg.include).toEqual({ FacturaElectronica: true });
    });

    it("sin comprobantes:set (el permiso sale de getAuthContext): 403 y no lee ni escribe nada", async () => {
      vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

      const res = await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(res.status).toBe(403);
      expect(prisma.comprobante.findUnique).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("valida con la sucursal del comprobante (no la activa) y exige gestionarComprobantes releído de la base", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobante(feRechazada()) as any);

      await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(resolverAutorizacionFiscal).toHaveBeenCalledWith(prisma, {
        tenantId: 7,
        usuarioId: 3,
        sucursalId: BigInt(2),
      });
    });

    it.each([
      ["sin acceso a la sucursal del comprobante", { accesoSucursal: false, gestionarComprobantes: false }],
      ["con acceso pero sin comprobantes:set (perdió el permiso)", { accesoSucursal: true, gestionarComprobantes: false }],
    ])("%s: 403 y no escribe nada", async (_nombre, autorizacion) => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(
        comprobante(feRechazada(), { SucursalId: BigInt(9) }) as any,
      );
      vi.mocked(resolverAutorizacionFiscal).mockResolvedValue(autorizacion as any);

      const res = await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(res.status).toBe(403);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(txPatch.comprobante.update).not.toHaveBeenCalled();
      expect(txPatch.facturaElectronica.updateMany).not.toHaveBeenCalled();
    });

    it("un comprobante viejo sin sucursal solo lo corrige un ADMINISTRADOR o SUPERADMIN", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(
        comprobante(feRechazada(), { SucursalId: null }) as any,
      );

      expect((await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }))).status).toBe(403);
      expect(resolverAutorizacionFiscal).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();

      vi.mocked(getAuthContext).mockResolvedValue({
        ...authOk,
        tenantId: 7,
        isSuperAdmin: true,
      } as any);
      expect((await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }))).status).toBe(200);
    });

    it.each([
      ["AUTORIZADO", "AUTORIZADO"],
      ["PENDIENTE", "PENDIENTE_PROCESAMIENTO"],
      ["PENDIENTE", "SOLICITANDO"],
      ["PENDIENTE", "RESULTADO_INCIERTO"],
      ["PENDIENTE", "INCONSISTENTE"],
      ["PENDIENTE", "HISTORICO_SIN_EVIDENCIA"],
      // el sintético viejo: RECHAZADO + DocTipo 99 sin evidencia de ARCA (HISTORICO_SIN_EVIDENCIA)
      ["RECHAZADO", "HISTORICO_SIN_EVIDENCIA"],
      ["PENDIENTE", "NO_FISCAL"],
      ["PENDIENTE", "HISTORICO_OTRA_MODALIDAD"],
      // un AUTORIZADO nunca se corrige, aunque el subestado diga otra cosa
      ["AUTORIZADO", "NO_SOLICITADA"],
    ])(
      "con FE Estado %s / subestado %s responde 409 y no escribe nada",
      async (estado, estadoTecnico) => {
        vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(
          comprobante({ Id: BigInt(9), Estado: estado, EstadoTecnico: estadoTecnico, DocTipo: 99 }) as any,
        );

        const res = await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

        expect(res.status).toBe(409);
        expect(prisma.$transaction).not.toHaveBeenCalled();
        expect(txPatch.comprobante.update).not.toHaveBeenCalled();
        expect(txPatch.facturaElectronica.updateMany).not.toHaveBeenCalled();
      },
    );

    it.each([
      ["RECHAZO_ARCA_CONFIRMADO", "RECHAZADO"],
      ["ERROR_PREVALIDACION", "PENDIENTE"],
      ["NO_SOLICITADA", "PENDIENTE"],
    ])("con subestado %s se puede corregir (200)", async (estadoTecnico, estado) => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(
        comprobante({ Id: BigInt(9), Estado: estado, EstadoTecnico: estadoTecnico, IntentoVigenteId: null }) as any,
      );

      const res = await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(res.status).toBe(200);
      expect(txPatch.comprobante.update).toHaveBeenCalledTimes(1);
    });

    it("mensajes y códigos: 404, sin FE, body incompleto, tipo inválido (la nota de crédito no cambia de letra)", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValueOnce(null);
      const noExiste = await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));
      expect(noExiste.status).toBe(404);
      expect(await noExiste.json()).toEqual({ error: "Comprobante no encontrado" });

      vi.mocked(prisma.comprobante.findUnique).mockResolvedValueOnce(comprobante(null) as any);
      const sinFe = await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));
      expect(sinFe.status).toBe(400);
      expect(await sinFe.json()).toEqual({ error: "Este comprobante no tiene factura electrónica asociada" });

      const incompleto = await PATCH(patch({ comprobanteId: 55 }));
      expect(incompleto.status).toBe(400);
      expect(await incompleto.json()).toEqual({
        error: "comprobanteId y fecha o tipoComprobante son requeridos",
      });

      vi.mocked(prisma.comprobante.findUnique).mockResolvedValueOnce(
        comprobante(feRechazada(), { TipoComprobante: 6 }) as any,
      );
      const tipoInvalido = await PATCH(patch({ comprobanteId: 55, tipoComprobante: 1 }));
      expect(tipoInvalido.status).toBe(400);
      expect(await tipoInvalido.json()).toEqual({ error: "Tipo de comprobante inválido" });
      expect(txPatch.comprobante.update).not.toHaveBeenCalled();
    });

    it("corregir un rechazo no toca el estado comercial: el comprobante solo cambia Fecha y todo ocurre en una sola transacción", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobante(feRechazada()) as any);

      const res = await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(res.status).toBe(200);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      const data = txPatch.comprobante.update.mock.calls[0][0].data;
      expect(Object.keys(data)).toEqual(["Fecha"]);
      expect(data).not.toHaveProperty("Estado");
      expect(prisma.comprobante.update).not.toHaveBeenCalled();
      expect(prisma.facturaElectronica.update).not.toHaveBeenCalled();
    });

    it("el cambio de tipo (A/B/C) también corrige y se guarda en el comprobante", async () => {
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue(comprobante(feRechazada()) as any);

      const res = await PATCH(patch({ comprobanteId: 55, tipoComprobante: 3 }));

      expect(res.status).toBe(200);
      expect(txPatch.comprobante.update.mock.calls[0][0].data).toEqual({ TipoComprobante: 3 });
    });
  });

  // ---------------------------------------------------------------------------
  // SPEC-FISC-003 T10 — qué le pasa a la FE al corregir
  // ---------------------------------------------------------------------------
  describe("PATCH: limpieza de la FE y constancia en el historial", () => {
    const preparar = (fe: Record<string, unknown>) =>
      vi.mocked(prisma.comprobante.findUnique).mockResolvedValue({
        Id: BigInt(55),
        SucursalId: BigInt(2),
        TipoComprobante: 2,
        Fecha: new Date("2026-11-30T15:00:00Z"),
        FacturaElectronica: fe,
      } as any);

    const datosFe = () => txPatch.facturaElectronica.updateMany.mock.calls[0][0].data;

    it("deja la FE NO_SOLICITADA / PENDIENTE y limpia número, CAE, resultado, observaciones, intento vigente e identidad del intento viejo", async () => {
      preparar(feRechazada({ CbteNumero: 7, DocNro: "20123456786", PuntoVenta: 4, CbteTipo: 6 }));

      await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(datosFe()).toMatchObject({
        Estado: "PENDIENTE",
        EstadoTecnico: "NO_SOLICITADA",
        CbteNumero: null,
        CAE: null,
        CAEFchVto: null,
        Resultado: null,
        Observaciones: null,
        IntentoVigenteId: null,
        CuitEmisor: null,
        EntornoProduccion: null,
        CbteFch: null,
        FechaAutorizacionArca: null,
      });
      // CuitEmisor y EntornoProduccion se limpian juntos (CHECK de la base)
      // y no se toca lo que no es del intento: receptor, punto de venta, tipo
      for (const campo of ["DocNro", "DocTipo", "PuntoVenta", "CbteTipo", "ImpTotal"]) {
        expect(datosFe()).not.toHaveProperty(campo);
      }
    });

    it("la limpieza es condicional (Id, no AUTORIZADO, subestado corregible) y exige que se haya limpiado 1 fila", async () => {
      preparar(feRechazada());

      await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(txPatch.facturaElectronica.updateMany.mock.calls[0][0].where).toEqual({
        Id: BigInt(9),
        Estado: { not: "AUTORIZADO" },
        EstadoTecnico: { in: ["RECHAZO_ARCA_CONFIRMADO", "ERROR_PREVALIDACION", "NO_SOLICITADA"] },
      });
    });

    it("si otro proceso tomó la FE entre la lectura y la escritura (0 filas): 409 y no cambia el comprobante", async () => {
      preparar(feRechazada());
      txPatch.facturaElectronica.updateMany.mockResolvedValue({ count: 0 });

      const res = await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(res.status).toBe(409);
      expect(txPatch.comprobante.update).not.toHaveBeenCalled();
      expect(txPatch.eventoIntentoFiscal.create).not.toHaveBeenCalled();
    });

    it("de un rechazo confirmado limpia también el request/response (ya están en el intento)", async () => {
      preparar(feRechazada());

      await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(datosFe()).toMatchObject({ RequestXml: null, ResponseXml: null });
    });

    it.each(["ERROR_PREVALIDACION", "NO_SOLICITADA"])(
      "de %s no toca request/response",
      async (estadoTecnico) => {
        preparar({ Id: BigInt(9), Estado: "PENDIENTE", EstadoTecnico: estadoTecnico, IntentoVigenteId: null });

        await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

        expect(datosFe()).not.toHaveProperty("RequestXml");
        expect(datosFe()).not.toHaveProperty("ResponseXml");
      },
    );

    it("no borra nada: ni la FE ni los intentos (la transacción ni siquiera expone un delete)", async () => {
      preparar(feRechazada());

      await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      for (const modelo of Object.values(txPatch)) {
        expect(modelo).not.toHaveProperty("delete");
        expect(modelo).not.toHaveProperty("deleteMany");
      }
      // el intento viejo no se modifica: solo se le agrega un evento
      expect(txPatch.eventoIntentoFiscal.create).toHaveBeenCalledTimes(1);
    });

    it("registra un EventoIntentoFiscal OBSERVACION en el intento vigente, con el usuario y el cambio de fecha", async () => {
      preparar(feRechazada());

      await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(txPatch.eventoIntentoFiscal.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          TenantId: BigInt(7),
          IntentoId: BigInt(70),
          Tipo: "OBSERVACION",
          UsuarioId: BigInt(3),
          Evidencia: expect.objectContaining({
            accion: "CORRECCION_COMPROBANTE",
            estadoTecnicoAnterior: "RECHAZO_ARCA_CONFIRMADO",
            fecha: {
              antes: "2026-11-30T15:00:00.000Z",
              despues: "2026-12-01T15:00:00.000Z",
            },
          }),
        }),
      });
      expect(txPatch.intentoFacturaElectronica.findFirst).not.toHaveBeenCalled();
    });

    it("registra el cambio de tipo (antes/después)", async () => {
      preparar(feRechazada());

      await PATCH(patch({ comprobanteId: 55, tipoComprobante: 3 }));

      const evidencia = txPatch.eventoIntentoFiscal.create.mock.calls[0][0].data.Evidencia;
      expect(evidencia.tipoComprobante).toEqual({ antes: 2, despues: 3 });
      expect(evidencia).not.toHaveProperty("fecha");
    });

    it("sin intento vigente cuelga el evento del último intento del comprobante (buscado por comercio)", async () => {
      preparar({ Id: BigInt(9), Estado: "PENDIENTE", EstadoTecnico: "ERROR_PREVALIDACION", IntentoVigenteId: null });

      await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(txPatch.intentoFacturaElectronica.findFirst).toHaveBeenCalledWith({
        where: { ComprobanteId: BigInt(55), TenantId: BigInt(7) },
        orderBy: { IntentoNumero: "desc" },
        select: { Id: true },
      });
      expect(txPatch.eventoIntentoFiscal.create.mock.calls[0][0].data.IntentoId).toBe(BigInt(71));
    });

    it("sin ningún intento no hay a qué colgar el evento: corrige igual", async () => {
      preparar({ Id: BigInt(9), Estado: "PENDIENTE", EstadoTecnico: "NO_SOLICITADA", IntentoVigenteId: null });
      txPatch.intentoFacturaElectronica.findFirst.mockResolvedValue(null);

      const res = await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(res.status).toBe(200);
      expect(txPatch.eventoIntentoFiscal.create).not.toHaveBeenCalled();
    });

    it("la fecha AAAA-MM-DD se guarda al mediodía de Argentina", async () => {
      preparar(feRechazada());

      await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-01" }));

      expect(txPatch.comprobante.update.mock.calls[0][0].data.Fecha.toISOString()).toBe(
        "2026-12-01T15:00:00.000Z",
      );
    });
  });
});
