/**
 * Tests de "Entregar en el local" (SPEC-PROV-008, D18, D15, R1, R12, §5.2).
 * Se mockean `getAuthContext`, Prisma, `entregarEnLocal()` y `autorizarPostCommit`; `handleError`
 * es el real. La lógica (NC, cobro, baja, contra entrega, pendientes) se prueba en
 * `parada.test.ts`: acá van los permisos, la validación, el comercio de la sesión, ARCA y los status.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { entregarEnLocal, type ResultadoEntrega } from "@/lib/entregas/parada";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { avisarDiferenciaInformadaEnParada } from "@/lib/marketplace/recepcion/avisos";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { pedidoB2B: { findFirst: vi.fn() } } }));
vi.mock("@/lib/entregas/parada", () => ({ entregarEnLocal: vi.fn() }));
vi.mock("@/lib/facturacion/autorizarPostCommit", () => ({ autorizarPostCommit: vi.fn() }));
vi.mock("@/lib/marketplace/recepcion/avisos", () => ({ avisarDiferenciaInformadaEnParada: vi.fn() }));

const URL_BASE = "http://localhost:3000/api/portal-proveedor/entregas/local";
const TENANT = 7;
const USUARIO = 11;
const DEPOSITO = 2;

function req(body?: unknown) {
  return new NextRequest(URL_BASE, {
    method: "POST",
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function resultadoBase(extra: Partial<ResultadoEntrega> = {}): ResultadoEntrega {
  return {
    paradaId: null,
    pedidoId: 101,
    estadoPedido: "ENTREGADO",
    notaCredito: null,
    cobro: null,
    pendientes: [],
    bajas: 0,
    cargaCerrada: false,
    diferenciaInformada: false,
    ...extra,
  };
}

const NC = { id: 900, numero: 15, total: 1500, esDevolucion: false, enviarAArca: true };
const RENGLONES = [{ detalleId: 7, cantidadEntregada: 4, motivo: "ROTURA" }];
const COBRO = { monto: 5000, formasPago: [{ tipoPago: 5, monto: 5000 }] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: TENANT,
    usuarioId: USUARIO,
    user: {} as never,
    sucursalId: 0,
    isSuperAdmin: false,
    permissions: ["entregas:set"],
  } as never);
  vi.mocked(entregarEnLocal).mockResolvedValue(resultadoBase());
  vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue({ DepositoId: BigInt(DEPOSITO) } as never);
  vi.mocked(autorizarPostCommit).mockResolvedValue({
    resultado: null,
    fiscal: { estadoVisible: "Sí", mensaje: "La nota de crédito quedó registrada y autorizada", cae: "7412" },
    compat: { arcaStatus: "AUTORIZADO", cae: "7412" },
  });
});

describe("POST /api/portal-proveedor/entregas/local", () => {
  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await POST(req({ pedidoId: 101, resultado: "ENTREGADO" }));
    expect(res.status).toBe(403);
    expect(entregarEnLocal).not.toHaveBeenCalled();
  });

  it("403 si el comercio no es proveedor", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Esta función es solo para proveedores"));
    const res = await POST(req({ pedidoId: 101, resultado: "ENTREGADO" }));
    expect(res.status).toBe(403);
    expect(entregarEnLocal).not.toHaveBeenCalled();
  });

  it("pide entregas:set y tipo de comercio PROVEEDOR", async () => {
    await POST(req({ pedidoId: 101, resultado: "ENTREGADO" }));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.ENTREGAS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("400 con un cuerpo inválido y no entrega nada", async () => {
    const invalidos: unknown[] = [
      {},
      { pedidoId: 101 },
      { resultado: "ENTREGADO" },
      { pedidoId: "abc", resultado: "ENTREGADO" },
      // No hay "No entregado" en el local (D18)
      { pedidoId: 101, resultado: "NO_ENTREGADO" },
      { pedidoId: 101, resultado: "ENTREGADO", tenantId: 99 },
      { pedidoId: 101, resultado: "ENTREGADO", usuarioId: 99 },
      { pedidoId: 101, resultado: "ENTREGADO", paradaId: 40 },
      { pedidoId: 101, resultado: "ENTREGADO", retiroNombre: "x".repeat(101) },
      { pedidoId: 101, resultado: "ENTREGADO_PARCIAL", renglones: [{ detalleId: 7 }] },
      { pedidoId: 101, resultado: "ENTREGADO", cobro: { monto: -5, formasPago: [{ tipoPago: 1, monto: -5 }] } },
      { pedidoId: 101, resultado: "ENTREGADO", cobro: { monto: 100, formasPago: [] } },
    ];
    for (const body of invalidos) {
      const res = await POST(req(body));
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(entregarEnLocal).not.toHaveBeenCalled();
  });

  it("entregado con cobro: usa el comercio y el usuario de la sesión", async () => {
    vi.mocked(entregarEnLocal).mockResolvedValue(
      resultadoBase({ cobro: { aplicadoId: 55, aplicado: 5000, excedenteId: null, excedente: 0 } }),
    );

    const res = await POST(req({ pedidoId: "101", resultado: "ENTREGADO", cobro: COBRO, retiroNombre: " Ana " }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({
      paradaId: null,
      pedidoId: 101,
      estadoPedido: "ENTREGADO",
      notaCredito: null,
      cobro: { aplicadoId: 55, aplicado: 5000 },
      cargaCerrada: false,
    });
    expect(entregarEnLocal).toHaveBeenCalledWith({
      tenantId: BigInt(TENANT),
      usuarioId: BigInt(USUARIO),
      pedidoId: 101,
      resultado: "ENTREGADO",
      renglones: undefined,
      cobro: COBRO,
      retiroNombre: "Ana",
    });
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });

  it("parcial con NC: la envía a ARCA después del commit, con el depósito del pedido", async () => {
    vi.mocked(entregarEnLocal).mockResolvedValue(
      resultadoBase({ estadoPedido: "ENTREGADO_PARCIAL", notaCredito: NC, bajas: 1 }),
    );

    const res = await POST(req({ pedidoId: 101, resultado: "ENTREGADO_PARCIAL", renglones: RENGLONES }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(vi.mocked(entregarEnLocal).mock.calls[0][0]).toMatchObject({
      resultado: "ENTREGADO_PARCIAL",
      renglones: [{ detalleId: 7, cantidadEntregada: 4, motivo: "ROTURA" }],
    });
    expect(vi.mocked(prisma.pedidoB2B.findFirst).mock.calls[0][0]).toMatchObject({
      where: { Id: BigInt(101), ProveedorTenantId: BigInt(TENANT) },
    });
    expect(autorizarPostCommit).toHaveBeenCalledWith({
      comprobanteId: BigInt(900),
      tenantId: BigInt(TENANT),
      sucursalId: BigInt(DEPOSITO),
      operacion: "nota-credito",
      usuarioId: BigInt(USUARIO),
    });
    expect(json.notaCredito).toMatchObject({
      id: 900,
      arcaStatus: "AUTORIZADO",
      fiscal: { estadoVisible: "Sí" },
    });
  });

  it("si ARCA no autoriza, la entrega queda registrada y el bloque fiscal dice el estado real", async () => {
    vi.mocked(entregarEnLocal).mockResolvedValue(
      resultadoBase({ estadoPedido: "ENTREGADO_PARCIAL", notaCredito: NC }),
    );
    vi.mocked(autorizarPostCommit).mockResolvedValue({
      resultado: null,
      fiscal: { estadoVisible: "Por verificar", mensaje: "La nota de crédito quedó registrada, falta verificar en ARCA" },
      compat: { arcaStatus: "PENDIENTE" },
    });

    const res = await POST(req({ pedidoId: 101, resultado: "ENTREGADO_PARCIAL", renglones: RENGLONES }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.estadoPedido).toBe("ENTREGADO_PARCIAL");
    expect(json.notaCredito.fiscal.estadoVisible).toBe("Por verificar");
  });

  it("devolución (presupuesto o remito): no se envía a ARCA", async () => {
    vi.mocked(entregarEnLocal).mockResolvedValue(
      resultadoBase({
        estadoPedido: "ENTREGADO_PARCIAL",
        notaCredito: { ...NC, esDevolucion: true, enviarAArca: false },
      }),
    );

    const json = await (await POST(req({ pedidoId: 101, resultado: "ENTREGADO_PARCIAL", renglones: RENGLONES }))).json();

    expect(autorizarPostCommit).not.toHaveBeenCalled();
    expect(json.notaCredito.fiscal.estadoVisible).toBe("No aplica");
  });

  it("sin la caja del depósito, lo que necesita caja queda pendiente", async () => {
    vi.mocked(entregarEnLocal).mockResolvedValue(
      resultadoBase({ pendientes: [{ id: 4, tipo: "COBRO_POR_REGISTRAR", esperaArca: false }] }),
    );

    const json = await (await POST(req({ pedidoId: 101, resultado: "ENTREGADO", cobro: COBRO }))).json();

    expect(json.pendientes).toEqual([{ id: 4, tipo: "COBRO_POR_REGISTRAR", esperaArca: false }]);
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });

  it.each([
    ["R12: el pedido está en una carga abierta", createError.conflict("El pedido está en la carga N.º 12: quitalo antes de entregarlo en el local"), 409],
    ["el pedido no está para entregar", createError.conflict("El pedido está entregado: no se puede entregar en el local"), 409],
    ["un pedido de otro comercio", createError.notFound("Pedido no encontrado"), 404],
    ["una cantidad mayor a lo facturado", createError.validation("No se puede entregar más de lo facturado"), 400],
  ])("%s: responde %i del dominio", async (_nombre, error, status) => {
    vi.mocked(entregarEnLocal).mockRejectedValue(error);
    const res = await POST(req({ pedidoId: 101, resultado: "ENTREGADO" }));
    expect(res.status).toBe(status);
    expect((await res.json()).error.message).toBe(error.message);
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });
});

describe("POST /api/portal-proveedor/entregas/local — aviso de la diferencia informada (SPEC-PROV-009, D22, D23, T10)", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(avisarDiferenciaInformadaEnParada).mockResolvedValue(undefined);
  });

  it("si la parada dejó la diferencia informada, avisa al proveedor con el pedido", async () => {
    vi.mocked(entregarEnLocal).mockResolvedValue(resultadoBase({ diferenciaInformada: true }));
    const res = await POST(req({ pedidoId: 101, resultado: "ENTREGADO" }));

    expect(res.status).toBe(200);
    expect(avisarDiferenciaInformadaEnParada).toHaveBeenCalledTimes(1);
    expect(avisarDiferenciaInformadaEnParada).toHaveBeenCalledWith({ pedidoId: 101 });
  });

  it("sin diferencia informada no avisa", async () => {
    const res = await POST(req({ pedidoId: 101, resultado: "ENTREGADO" }));
    expect(res.status).toBe(200);
    expect(avisarDiferenciaInformadaEnParada).not.toHaveBeenCalled();
  });

  it("si el aviso falla, la respuesta sigue siendo 200", async () => {
    vi.mocked(entregarEnLocal).mockResolvedValue(resultadoBase({ diferenciaInformada: true }));
    vi.mocked(avisarDiferenciaInformadaEnParada).mockRejectedValue(new Error("caída"));
    const res = await POST(req({ pedidoId: 101, resultado: "ENTREGADO" }));

    expect(res.status).toBe(200);
    expect((await res.json()).pedidoId).toBe(101);
  });
});
