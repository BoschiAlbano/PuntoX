/**
 * PATCH /api/admin/tenants/[id]/verificacion: el superadmin decide la verificación.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { registrarAuditoria } from "@/lib/auditoria/registrarAuditoria";
import { notificarDecisionVerificacion } from "@/lib/marketplace/verificacion";
import prisma from "@/DB/prisma";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/auditoria/registrarAuditoria", () => ({ registrarAuditoria: vi.fn() }));
vi.mock("@/lib/marketplace/verificacion", () => ({ notificarDecisionVerificacion: vi.fn() }));
vi.mock("@/DB/prisma", () => {
  const tx = { perfilProveedor: { updateMany: vi.fn() } };
  return {
    default: {
      perfilProveedor: { findUnique: vi.fn() },
      $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
      __tx: tx,
    },
  };
});

const tx = (prisma as unknown as { __tx: { perfilProveedor: { updateMany: ReturnType<typeof vi.fn> } } }).__tx;

const ctx = (id = "9") => ({ params: Promise.resolve({ id }) });
const pedir = (body: unknown, id = "9") =>
  PATCH(
    new NextRequest(`http://localhost:3000/api/admin/tenants/${id}/verificacion`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
    ctx(id),
  );

const estado = (EstadoVerificacion: string) =>
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({ EstadoVerificacion } as any);

describe("PATCH /api/admin/tenants/[id]/verificacion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: true, usuarioId: 77n, tenantId: 1n } as any);
    tx.perfilProveedor.updateMany.mockResolvedValue({ count: 1 });
  });

  it("403 si no es superadmin, sin tocar la base", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: false } as any);
    const res = await pedir({ accion: "VERIFICAR" });
    expect(res.status).toBe(403);
    expect(prisma.perfilProveedor.findUnique).not.toHaveBeenCalled();
    expect(tx.perfilProveedor.updateMany).not.toHaveBeenCalled();
  });

  it("400 con una acción inválida o un id inválido", async () => {
    expect((await pedir({ accion: "PEDIR" })).status).toBe(400);
    expect((await pedir({ accion: "VERIFICAR" }, "abc")).status).toBe(400);
  });

  it("404 si el comercio no tiene perfil de proveedor", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    expect((await pedir({ accion: "VERIFICAR" })).status).toBe(404);
  });

  it("verifica: updateMany condicional por PENDIENTE, fechas, usuario, auditoría y aviso", async () => {
    estado("PENDIENTE");
    const res = await pedir({ accion: "VERIFICAR" });
    expect(res.status).toBe(200);
    expect((await res.json()).estadoVerificacion).toBe("VERIFICADO");
    const arg = tx.perfilProveedor.updateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ TenantId: 9n, EstadoVerificacion: { in: ["PENDIENTE"] } });
    expect(arg.data).toMatchObject({
      EstadoVerificacion: "VERIFICADO",
      VerificadoPorUsuarioId: 77n,
      ObservacionVerificacion: null,
    });
    expect(arg.data.FechaVerificacion).toBeInstanceOf(Date);
    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 9n, usuarioId: 77n, accion: "VERIFICAR_PROVEEDOR" }),
    );
    expect(notificarDecisionVerificacion).toHaveBeenCalledWith({
      tenantId: 9n,
      decision: "APROBADA",
      motivo: null,
    });
  });

  it("el comercio sale de la URL y el body no lo pisa", async () => {
    estado("PENDIENTE");
    await pedir({ accion: "VERIFICAR", tenantId: 1, TenantId: 1 });
    expect(tx.perfilProveedor.updateMany.mock.calls[0][0].where.TenantId).toBe(9n);
  });

  it("rechaza con motivo: queda RECHAZADO con la observación", async () => {
    estado("PENDIENTE");
    const res = await pedir({ accion: "RECHAZAR", observacion: "  CUIT no coincide  " });
    expect(res.status).toBe(200);
    const data = tx.perfilProveedor.updateMany.mock.calls[0][0].data;
    expect(data).toEqual({ EstadoVerificacion: "RECHAZADO", ObservacionVerificacion: "CUIT no coincide" });
    expect(data).not.toHaveProperty("MostrarEnDirectorio");
    expect(data).not.toHaveProperty("FechaVerificacion");
    expect(data).not.toHaveProperty("VerificadoPorUsuarioId");
    expect(registrarAuditoria).toHaveBeenCalledWith(expect.objectContaining({ accion: "RECHAZAR_VERIFICACION" }));
    expect(notificarDecisionVerificacion).toHaveBeenCalledWith(
      expect.objectContaining({ decision: "RECHAZADA", motivo: "CUIT no coincide" }),
    );
  });

  it("rechazar sin motivo da 400 y no escribe", async () => {
    estado("PENDIENTE");
    const res = await pedir({ accion: "RECHAZAR" });
    expect(res.status).toBe(400);
    expect(tx.perfilProveedor.updateMany).not.toHaveBeenCalled();
    expect(registrarAuditoria).not.toHaveBeenCalled();
  });

  it("quitar sin motivo (o solo espacios) da 400", async () => {
    estado("VERIFICADO");
    expect((await pedir({ accion: "QUITAR" })).status).toBe(400);
    expect((await pedir({ accion: "QUITAR", observacion: "   " })).status).toBe(400);
    expect(tx.perfilProveedor.updateMany).not.toHaveBeenCalled();
  });

  it("quita la verificación: vuelve a SIN_SOLICITAR, conserva fechas y verificador y avisa", async () => {
    estado("VERIFICADO");
    const res = await pedir({ accion: "QUITAR", observacion: "Documentación vencida" });
    expect(res.status).toBe(200);
    const arg = tx.perfilProveedor.updateMany.mock.calls[0][0];
    expect(arg.where.EstadoVerificacion).toEqual({ in: ["VERIFICADO"] });
    expect(arg.data).toEqual({
      EstadoVerificacion: "SIN_SOLICITAR",
      ObservacionVerificacion: "Documentación vencida",
    });
    expect(arg.data).not.toHaveProperty("MostrarEnDirectorio");
    expect(arg.data).not.toHaveProperty("FechaVerificacion");
    expect(arg.data).not.toHaveProperty("FechaSolicitudVerificacion");
    expect(arg.data).not.toHaveProperty("VerificadoPorUsuarioId");
    expect(registrarAuditoria).toHaveBeenCalledWith(expect.objectContaining({ accion: "QUITAR_VERIFICACION" }));
    expect(notificarDecisionVerificacion).toHaveBeenCalledWith(
      expect.objectContaining({ decision: "RETIRADA", motivo: "Documentación vencida" }),
    );
  });

  it("una acción repetida (ya está VERIFICADO) da 409 sin escribir", async () => {
    estado("VERIFICADO");
    const res = await pedir({ accion: "VERIFICAR" });
    expect(res.status).toBe(409);
    expect(tx.perfilProveedor.updateMany).not.toHaveBeenCalled();
    expect(notificarDecisionVerificacion).not.toHaveBeenCalled();
  });

  it("si otro cambió el estado entre la lectura y la escritura (count 0), 409 sin auditoría ni aviso", async () => {
    estado("PENDIENTE");
    tx.perfilProveedor.updateMany.mockResolvedValue({ count: 0 });
    const res = await pedir({ accion: "VERIFICAR" });
    expect(res.status).toBe(409);
    expect(registrarAuditoria).not.toHaveBeenCalled();
    expect(notificarDecisionVerificacion).not.toHaveBeenCalled();
  });

  it("auditoría y aviso se hacen después de la escritura", async () => {
    estado("PENDIENTE");
    const orden: string[] = [];
    tx.perfilProveedor.updateMany.mockImplementation(async () => {
      orden.push("update");
      return { count: 1 };
    });
    vi.mocked(registrarAuditoria).mockImplementation(async () => void orden.push("auditoria"));
    vi.mocked(notificarDecisionVerificacion).mockImplementation(async () => {
      orden.push("aviso");
      return { creadas: 1, omitidas: 0, fallidas: 0 };
    });
    await pedir({ accion: "VERIFICAR" });
    expect(orden).toEqual(["update", "auditoria", "aviso"]);
  });
});
