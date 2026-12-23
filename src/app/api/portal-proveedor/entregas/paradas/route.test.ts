/**
 * Tests de las paradas de la carga (SPEC-PROV-008, D5 a D8, D12, D15, R1, R9, §5.2).
 * Se mockean `getAuthContext`, Prisma, `parada.ts` y `autorizarPostCommit`; `handleError` es el
 * real. La lógica de la parada (NC, cobro, baja, pendientes) se prueba en `parada.test.ts`: acá van
 * los permisos, la validación, el comercio de la sesión, el envío a ARCA y los status.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { corregirParada, marcarParada, type ResultadoEntrega } from "@/lib/entregas/parada";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { avisarDiferenciaInformadaEnParada } from "@/lib/marketplace/recepcion/avisos";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { pedidoB2B: { findFirst: vi.fn() } } }));
vi.mock("@/lib/entregas/parada", () => ({ corregirParada: vi.fn(), marcarParada: vi.fn() }));
vi.mock("@/lib/facturacion/autorizarPostCommit", () => ({ autorizarPostCommit: vi.fn() }));
vi.mock("@/lib/marketplace/recepcion/avisos", () => ({ avisarDiferenciaInformadaEnParada: vi.fn() }));

const URL_BASE = "http://localhost:3000/api/portal-proveedor/entregas/paradas";
const TENANT = 7;
const USUARIO = 11;
const DEPOSITO = 2;

function req(body?: unknown) {
  return new NextRequest(URL_BASE, {
    method: "PATCH",
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

/** Lo que devuelve `marcarParada()` para una entrega sin NC ni cobro. */
function resultadoBase(extra: Partial<ResultadoEntrega> = {}): ResultadoEntrega {
  return {
    paradaId: 40,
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

const RENGLONES = [{ detalleId: 7, cantidadEntregada: 4, motivo: "FALTANTE" }];
const COBRO = { monto: 5000, formasPago: [{ tipoPago: 1, monto: 5000 }] };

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
  vi.mocked(marcarParada).mockResolvedValue(resultadoBase());
  vi.mocked(corregirParada).mockResolvedValue({ paradaId: 40, pedidoId: 101, estadoPedido: "EN_REPARTO" });
  vi.mocked(prisma.pedidoB2B.findFirst).mockResolvedValue({ DepositoId: BigInt(DEPOSITO) } as never);
  vi.mocked(autorizarPostCommit).mockResolvedValue({
    resultado: null,
    fiscal: { estadoVisible: "Sí", mensaje: "La nota de crédito quedó registrada y autorizada", cae: "7412" },
    compat: { arcaStatus: "AUTORIZADO", cae: "7412" },
  });
});

describe("PATCH /api/portal-proveedor/entregas/paradas — permisos y validación", () => {
  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await PATCH(req({ paradaId: 40, resultado: "ENTREGADO" }));
    expect(res.status).toBe(403);
    expect(marcarParada).not.toHaveBeenCalled();
    expect(corregirParada).not.toHaveBeenCalled();
  });

  it("403 si el comercio no es proveedor", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Esta función es solo para proveedores"));
    const res = await PATCH(req({ paradaId: 40, resultado: "ENTREGADO" }));
    expect(res.status).toBe(403);
    expect(marcarParada).not.toHaveBeenCalled();
  });

  it("pide entregas:set y tipo de comercio PROVEEDOR", async () => {
    await PATCH(req({ paradaId: 40, resultado: "ENTREGADO" }));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.ENTREGAS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("400 con un cuerpo inválido y no marca nada", async () => {
    const invalidos: unknown[] = [
      {},
      { paradaId: 40 },
      { resultado: "ENTREGADO" },
      { paradaId: "abc", resultado: "ENTREGADO" },
      { paradaId: 40, resultado: "PERDIDO" },
      { paradaId: 40, resultado: "ENTREGADO", tenantId: 99 },
      { paradaId: 40, resultado: "ENTREGADO", usuarioId: 99 },
      { paradaId: 40, resultado: "ENTREGADO", montoACobrar: 10 },
      { paradaId: 40, accion: "ANULAR", resultado: "ENTREGADO" },
      { paradaId: 40, resultado: "NO_ENTREGADO", motivoNoEntrega: "LLOVIA" },
      { paradaId: 40, resultado: "ENTREGADO_PARCIAL", renglones: [{ detalleId: 7, cantidadEntregada: -1 }] },
      { paradaId: 40, resultado: "ENTREGADO_PARCIAL", renglones: [{ detalleId: 7, cantidadEntregada: 1, motivo: "NI_IDEA" }] },
      { paradaId: 40, resultado: "ENTREGADO", cobro: { monto: 0, formasPago: [{ tipoPago: 1, monto: 0 }] } },
      { paradaId: 40, resultado: "ENTREGADO", cobro: { monto: 100, formasPago: [] } },
      { paradaId: 40, resultado: "ENTREGADO", cobro: { monto: 100 } },
      { accion: "CORREGIR" },
      { accion: "CORREGIR", paradaId: 40, resultado: "ENTREGADO" },
    ];
    for (const body of invalidos) {
      const res = await PATCH(req(body));
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(marcarParada).not.toHaveBeenCalled();
    expect(corregirParada).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/portal-proveedor/entregas/paradas — marcar", () => {
  it("entregado: marca con el comercio y el usuario de la sesión (accion MARCAR por defecto)", async () => {
    const res = await PATCH(req({ paradaId: "40", resultado: "ENTREGADO", cobro: COBRO, detalle: "  Lo recibió Ana " }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({ paradaId: 40, pedidoId: 101, estadoPedido: "ENTREGADO", notaCredito: null });
    expect(marcarParada).toHaveBeenCalledWith({
      tenantId: BigInt(TENANT),
      usuarioId: BigInt(USUARIO),
      paradaId: 40,
      resultado: "ENTREGADO",
      renglones: undefined,
      motivoNoEntrega: undefined,
      detalle: "Lo recibió Ana",
      cobro: COBRO,
    });
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });

  it("acepta accion MARCAR explícita", async () => {
    await PATCH(req({ accion: "MARCAR", paradaId: 40, resultado: "ENTREGADO" }));
    expect(marcarParada).toHaveBeenCalledTimes(1);
  });

  it("no entregado: pasa el motivo y no toca ARCA", async () => {
    vi.mocked(marcarParada).mockResolvedValue(resultadoBase({ estadoPedido: "NO_ENTREGADO" }));

    const res = await PATCH(req({ paradaId: 40, resultado: "NO_ENTREGADO", motivoNoEntrega: "CERRADO" }));

    expect(res.status).toBe(200);
    expect(vi.mocked(marcarParada).mock.calls[0][0]).toMatchObject({
      resultado: "NO_ENTREGADO",
      motivoNoEntrega: "CERRADO",
    });
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });

  it("parcial con NC: la envía a ARCA después del commit, con el depósito del pedido", async () => {
    vi.mocked(marcarParada).mockResolvedValue(
      resultadoBase({ estadoPedido: "ENTREGADO_PARCIAL", notaCredito: NC, bajas: 1 }),
    );

    const res = await PATCH(req({ paradaId: 40, resultado: "ENTREGADO_PARCIAL", renglones: RENGLONES }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(vi.mocked(marcarParada).mock.calls[0][0]).toMatchObject({
      resultado: "ENTREGADO_PARCIAL",
      renglones: [{ detalleId: 7, cantidadEntregada: 4, motivo: "FALTANTE" }],
    });
    // El depósito se lee del pedido del comercio de la sesión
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
    expect(json.estadoPedido).toBe("ENTREGADO_PARCIAL");
    expect(json.bajas).toBe(1);
    expect(json.notaCredito).toMatchObject({
      id: 900,
      numero: 15,
      total: 1500,
      arcaStatus: "AUTORIZADO",
      cae: "7412",
      fiscal: { estadoVisible: "Sí", cae: "7412" },
    });
  });

  it("si ARCA no autoriza, la entrega y la NC quedan registradas y el bloque fiscal dice el estado real", async () => {
    vi.mocked(marcarParada).mockResolvedValue(resultadoBase({ estadoPedido: "ENTREGADO_PARCIAL", notaCredito: NC }));
    vi.mocked(autorizarPostCommit).mockResolvedValue({
      resultado: null,
      fiscal: { estadoVisible: "Por verificar", mensaje: "La nota de crédito quedó registrada, falta verificar en ARCA" },
      compat: { arcaStatus: "PENDIENTE" },
    });

    const res = await PATCH(req({ paradaId: 40, resultado: "ENTREGADO_PARCIAL", renglones: RENGLONES }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.estadoPedido).toBe("ENTREGADO_PARCIAL");
    expect(json.notaCredito.id).toBe(900);
    expect(json.notaCredito.arcaStatus).toBe("PENDIENTE");
    expect(json.notaCredito.fiscal.estadoVisible).toBe("Por verificar");
  });

  it("si no se puede leer el depósito después del commit, no falla: informa que no se envió", async () => {
    vi.mocked(marcarParada).mockResolvedValue(resultadoBase({ estadoPedido: "ENTREGADO_PARCIAL", notaCredito: NC }));
    vi.mocked(prisma.pedidoB2B.findFirst).mockRejectedValue(new Error("conexión perdida"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await PATCH(req({ paradaId: 40, resultado: "ENTREGADO_PARCIAL", renglones: RENGLONES }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(autorizarPostCommit).not.toHaveBeenCalled();
    expect(json.notaCredito.fiscal.estadoVisible).toBe("No");
  });

  it("devolución (presupuesto o remito): no se envía a ARCA", async () => {
    vi.mocked(marcarParada).mockResolvedValue(
      resultadoBase({
        estadoPedido: "ENTREGADO_PARCIAL",
        notaCredito: { ...NC, esDevolucion: true, enviarAArca: false },
      }),
    );

    const res = await PATCH(req({ paradaId: 40, resultado: "ENTREGADO_PARCIAL", renglones: RENGLONES }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(autorizarPostCommit).not.toHaveBeenCalled();
    expect(json.notaCredito.esDevolucion).toBe(true);
    expect(json.notaCredito.fiscal.estadoVisible).toBe("No aplica");
  });

  it("NC de un comercio sin ARCA: no se envía y dice que no aplica", async () => {
    vi.mocked(marcarParada).mockResolvedValue(
      resultadoBase({ estadoPedido: "ENTREGADO_PARCIAL", notaCredito: { ...NC, enviarAArca: false } }),
    );

    const json = await (await PATCH(req({ paradaId: 40, resultado: "ENTREGADO_PARCIAL", renglones: RENGLONES }))).json();

    expect(autorizarPostCommit).not.toHaveBeenCalled();
    expect(json.notaCredito.fiscal.estadoVisible).toBe("No aplica");
  });

  it("sin la caja del depósito, la NC y el cobro quedan como pendientes y no se llama a ARCA", async () => {
    vi.mocked(marcarParada).mockResolvedValue(
      resultadoBase({
        estadoPedido: "ENTREGADO_PARCIAL",
        pendientes: [
          { id: 3, tipo: "NC_POR_EMITIR", esperaArca: false },
          { id: 4, tipo: "COBRO_POR_REGISTRAR", esperaArca: false },
        ],
      }),
    );

    const res = await PATCH(
      req({ paradaId: 40, resultado: "ENTREGADO_PARCIAL", renglones: RENGLONES, cobro: COBRO }),
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.pendientes).toHaveLength(2);
    expect(json.notaCredito).toBeNull();
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });

  it("informa que la carga se cerró sola con la última parada", async () => {
    vi.mocked(marcarParada).mockResolvedValue(resultadoBase({ cargaCerrada: true }));
    const json = await (await PATCH(req({ paradaId: 40, resultado: "ENTREGADO" }))).json();
    expect(json.cargaCerrada).toBe(true);
  });

  it.each([
    ["R9: ya estaba marcada", createError.conflict("Ya estaba marcada por Juan Pérez"), 409],
    ["la carga todavía no salió", createError.conflict("La carga N.º 12 no salió todavía"), 409],
    ["una parada de otro comercio", createError.notFound("Parada no encontrada"), 404],
    ["una cantidad mayor a lo facturado", createError.validation("No se puede entregar más de lo facturado"), 400],
    ["la caja pedida no es del depósito", createError.forbidden("No tenés permiso para realizar esta operación"), 403],
  ])("%s: responde %i del dominio", async (_nombre, error, status) => {
    vi.mocked(marcarParada).mockRejectedValue(error);
    const res = await PATCH(req({ paradaId: 40, resultado: "ENTREGADO" }));
    expect(res.status).toBe(status);
    expect((await res.json()).error.message).toBe(error.message);
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/portal-proveedor/entregas/paradas — corregir", () => {
  it("deshace el resultado con el comercio y el usuario de la sesión", async () => {
    const res = await PATCH(req({ accion: "CORREGIR", paradaId: 40 }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ paradaId: 40, pedidoId: 101, estadoPedido: "EN_REPARTO" });
    expect(corregirParada).toHaveBeenCalledWith({
      tenantId: BigInt(TENANT),
      usuarioId: BigInt(USUARIO),
      paradaId: 40,
    });
    expect(marcarParada).not.toHaveBeenCalled();
    expect(autorizarPostCommit).not.toHaveBeenCalled();
  });

  it("409 si la parada ya generó NC, cobro o pendiente", async () => {
    vi.mocked(corregirParada).mockRejectedValue(
      createError.conflict("La parada generó una nota de crédito, un cobro o un pendiente para la caja"),
    );
    const res = await PATCH(req({ accion: "CORREGIR", paradaId: 40 }));
    expect(res.status).toBe(409);
  });

  it("404 con una parada de otro comercio", async () => {
    vi.mocked(corregirParada).mockRejectedValue(createError.notFound("Parada no encontrada"));
    const res = await PATCH(req({ accion: "CORREGIR", paradaId: 40 }));
    expect(res.status).toBe(404);
  });
});

describe("PATCH /api/portal-proveedor/entregas/paradas — aviso de la diferencia informada (SPEC-PROV-009, D22, D23, T10)", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(avisarDiferenciaInformadaEnParada).mockResolvedValue(undefined);
  });

  it("si la parada dejó la diferencia informada, avisa al proveedor con el pedido", async () => {
    vi.mocked(marcarParada).mockResolvedValue(resultadoBase({ diferenciaInformada: true }));
    const res = await PATCH(req({ paradaId: 40, resultado: "ENTREGADO" }));

    expect(res.status).toBe(200);
    expect(avisarDiferenciaInformadaEnParada).toHaveBeenCalledTimes(1);
    expect(avisarDiferenciaInformadaEnParada).toHaveBeenCalledWith({ pedidoId: 101 });
  });

  it("sin diferencia informada no avisa", async () => {
    const res = await PATCH(req({ paradaId: 40, resultado: "ENTREGADO" }));
    expect(res.status).toBe(200);
    expect(avisarDiferenciaInformadaEnParada).not.toHaveBeenCalled();
  });

  it("si el aviso falla, la respuesta sigue siendo 200", async () => {
    vi.mocked(marcarParada).mockResolvedValue(resultadoBase({ diferenciaInformada: true }));
    vi.mocked(avisarDiferenciaInformadaEnParada).mockRejectedValue(new Error("caída"));
    const res = await PATCH(req({ paradaId: 40, resultado: "ENTREGADO" }));

    expect(res.status).toBe(200);
    expect((await res.json()).pedidoId).toBe(101);
  });
});
