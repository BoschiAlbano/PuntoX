/**
 * Elegir si una nota se autoriza ahora o después (SPEC-FISC-005 T4): Nota de Crédito, Nota de
 * Débito, venta y cobro. El evaluador es el real; Prisma y ARCA, simulados.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { autorizarComprobante, isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { createNotaCredito, createNotaDebito } from "@/lib/services/comprobantes";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { crearVenta } from "@/lib/ventas/crearVenta";
import { POST as notaCredito } from "./nota-credito/route";
import { POST as notaDebito } from "./nota-debito/route";
import { POST as venta } from "./route";
import { POST as cobro } from "../cobros/[id]/route";
import { GET as oportunidad } from "../facturacion/politica-autorizacion/route";

const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  comprobante_NotaCredito: { findMany: vi.fn() },
  configuracion: { findFirst: vi.fn() },
  decisionAutorizacionFiscal: { create: vi.fn() },
}));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    sucursal: { findFirst: vi.fn() },
    usuarioSucursal: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/db/lock", () => ({ bloquearClave: vi.fn(), configurarTimeoutLocks: vi.fn() }));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn(async () => ({ caja: { Id: 40n } })) }));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/services/comprobantes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/comprobantes")>()),
  createNotaCredito: vi.fn(),
  createNotaDebito: vi.fn(),
}));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/lib/ventas/crearVenta", () => ({ crearVenta: vi.fn() }));
vi.mock("@/lib/comprobantes/datosImpresion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/comprobantes/datosImpresion")>()),
  tomarFotoComprobante: vi.fn(),
}));
vi.mock("@/lib/facturacion/autorizacionFiscal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/autorizacionFiscal")>()),
  resolverAutorizacionFiscal: vi.fn(),
}));

const db = prisma as any;
const post = (body: unknown) => new NextRequest("http://localhost/api/x", { method: "POST", body: JSON.stringify(body) });
const NC = { facturaId: 3, items: [{ detalleId: 1, cantidad: 1 }], tipoPago: 1 };
const ND = { facturaId: 3, concepto: "Intereses", importe: 121, alicuotaIva: 21, tipoPago: 1 };
const notas = [
  { nombre: "Nota de Crédito", emitir: (extra = {}) => notaCredito(post({ ...NC, ...extra })), crear: createNotaCredito, operacion: "nota-credito" },
  { nombre: "Nota de Débito", emitir: (extra = {}) => notaDebito(post({ ...ND, ...extra })), crear: createNotaDebito, operacion: "nota-debito" },
];
const politica = (PoliticaAutorizacion: string, SolicitarArcaAlConfirmar = true) =>
  db.configuracion.findFirst.mockResolvedValue({ PoliticaAutorizacion, SolicitarArcaAlConfirmar });
const permiso = (elegirOportunidad: boolean) =>
  vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ elegirOportunidad } as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 2, sucursalId: 4, user: { id: "a" }, permissions: [] } as never);
  db.usuario.findFirst.mockResolvedValue({ Id: 2n, EmpleadoId: 3n, Sucursales: [{ SucursalId: 4n }] });
  db.comprobante.findFirst.mockResolvedValue({
    Id: 3n, TipoComprobante: 2, DescontoStock: true, SubTotal: 1000, Descuento: 0,
    Comprobante_Factura: { ClienteId: 55n, Estado: 2, Persona_Cliente: { ActivarCtaCte: true, Persona: { Nombre: "Ana", Apellido: "Pérez" } } },
    FacturaElectronica: { Estado: "AUTORIZADO", CAE: "74" },
    DetalleComprobante: [{ Id: 1n, ArticuloId: 10n, Codigo: "1", Descripcion: "Yerba", Cantidad: 1, Precio: 1000, SubTotal: 1000, Iva: 21, Costo: 500 }],
  });
  politica("DELEGADA_CONTROLADA");
  db.sucursal.findFirst.mockResolvedValue({ PoliticaAutorizacion: null, SolicitarArcaAlConfirmar: null });
  db.$transaction.mockImplementation(async (fn: any) => fn(tx));
  tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
  tx.decisionAutorizacionFiscal.create.mockReset().mockResolvedValue({ Id: 1n });
  const creada = { Id: 9n, Numero: 4, Total: 121, Fecha: new Date("2026-12-24T15:00:00Z") };
  vi.mocked(createNotaCredito).mockResolvedValue(creada as never);
  vi.mocked(createNotaDebito).mockResolvedValue(creada as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(4 as never);
  vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
  vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, estadoVisible: "Sí", cae: "75", cbteNumero: 4 } as never);
  permiso(true);
});

describe.each(notas)("$nombre", ({ emitir, crear, operacion }) => {
  const nadaEscrito = () => {
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(crear).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  };

  it("postergada: guarda la nota y la decisión, no llama a ARCA y queda en No", async () => {
    const res = await emitir({ solicitarArca: false });
    expect(res.status).toBe(201);
    const { comprobante } = await res.json();
    expect(comprobante.fiscal).toMatchObject({ estadoVisible: "No", postergada: true });
    expect(comprobante.fiscal).not.toHaveProperty("motivo");
    expect(comprobante.fiscal.mensaje).toMatch(/Ventas › Comprobantes/);
    expect(comprobante.arcaStatus).toBe("PENDIENTE");
    expect(crear).toHaveBeenCalledTimes(1);
    expect(tx.decisionAutorizacionFiscal.create.mock.calls[0][0].data).toMatchObject({
      ComprobanteId: 9n, Decision: "DELEGAR", UsuarioId: 2n, SucursalId: 4n,
    });
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("si eligió autorizar: autoriza y también guarda la decisión", async () => {
    const { comprobante } = await (await emitir({ solicitarArca: true })).json();
    expect(comprobante.fiscal).toMatchObject({ estadoVisible: "Sí", cae: "75" });
    expect(tx.decisionAutorizacionFiscal.create.mock.calls[0][0].data.Decision).toBe("SOLICITAR");
  });

  it("si no se puede guardar la decisión, la transacción falla entera", async () => {
    tx.decisionAutorizacionFiscal.create.mockRejectedValue(new Error("base"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await emitir({ solicitarArca: false })).status).toBe(500);
    await expect(db.$transaction.mock.results[0].value).rejects.toThrow("base");
  });

  it("sin permiso: 403 sin tocar nada", async () => {
    permiso(false);
    expect((await emitir({ solicitarArca: false })).status).toBe(403);
    nadaEscrito();
  });

  it("en AUTOMATICA: 400 sin tocar nada", async () => {
    politica("AUTOMATICA");
    expect((await emitir({ solicitarArca: false })).status).toBe(400);
    nadaEscrito();
  });

  it("sin el campo: autoriza como siempre, sin leer la política ni guardar decisión", async () => {
    const { comprobante } = await (await emitir()).json();
    expect(comprobante.fiscal).toMatchObject({ estadoVisible: "Sí" });
    expect(resolverAutorizacionFiscal).not.toHaveBeenCalled();
    expect(tx.decisionAutorizacionFiscal.create).not.toHaveBeenCalled();
  });

  it("una falla técnica al autorizar no se informa como postergada", async () => {
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false, estadoVisible: "No", motivo: "PREVALIDACION", errores: "Sin punto de venta",
    } as never);
    const { comprobante } = await (await emitir({ solicitarArca: true })).json();
    expect(comprobante.fiscal).toMatchObject({ estadoVisible: "No", motivo: "PREVALIDACION" });
    expect(comprobante.fiscal).not.toHaveProperty("postergada");
  });

  it("la consulta de la pantalla coincide con lo que se acepta", async () => {
    const consultar = async () =>
      (await oportunidad(new NextRequest(`http://localhost/api/x?operacion=${operacion}&facturaId=3`))).json();
    politica("DELEGADA_CONTROLADA", false);
    expect(await consultar()).toMatchObject({ ofrecer: true, valorInicial: false });
    politica("AUTOMATICA");
    expect(await consultar()).toEqual({ ofrecer: false, valorInicial: true, plazoReferencia: null });
  });
});

describe("venta y cobro: no se dejan para después", () => {
  const venta400 = {
    clienteId: 1, tipoComprobante: 2, subtotal: 100, descuento: 0, total: 100,
    detalles: [{ articuloId: 10, codigo: "1", descripcion: "Yerba", cantidad: 1, precio: 100, iva: 21, subtotal: 100 }],
    formasPago: [{ tipoPago: 1, monto: 100 }],
  };
  const casos = [
    ["venta", () => venta(post({ ...venta400, solicitarArca: false }))],
    ["cobro", () => cobro(post({ formasPago: [{ tipoPago: 1, monto: 100 }], solicitarArca: false }), { params: Promise.resolve({ id: "55" }) })],
  ] as const;

  it.each(casos)("%s: 403 sin permiso y 400 con permiso, sin guardar nada", async (_n, pedir) => {
    permiso(false);
    expect((await pedir()).status).toBe(403);
    permiso(true);
    const res = await pedir();
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toMatch(/autorización fiscal inmediata/);
    expect(crearVenta).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

it("la consulta rechaza una operación desconocida", async () => {
  expect((await oportunidad(new NextRequest("http://localhost/api/x?operacion=venta&facturaId=3"))).status).toBe(400);
});
