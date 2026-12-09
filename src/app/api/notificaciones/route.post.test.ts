/**
 * Tests del POST /api/notificaciones.
 * SPEC-COR-001: A10 (UsuarioId de otro comercio -> 400), R1 y R2.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/auth/sesionActual", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/sesionActual")>()),
  supabaseSessionIdActual: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    notificacion: { findFirst: vi.fn(), create: vi.fn() },
  },
}));

const TENANT_ID = 7;

function crear(body: Record<string, unknown>) {
  return POST(
    new NextRequest("http://localhost:3000/api/notificaciones", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
  );
}

const base = { Tipo: "INFO", Titulo: "Hola", Mensaje: "Mensaje" };

describe("POST /api/notificaciones", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: TENANT_ID,
      usuarioId: 1,
      isAdministrador: true,
      isSuperAdmin: false,
    } as any);
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.notificacion.create).mockImplementation((async ({ data }: any) => ({
      Id: 50n,
      Fecha: new Date("2026-12-01T00:00:00Z"),
      ...data,
    })) as any);
  });

  it("403 si no es administrador ni superadmin, sin tocar la base", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: TENANT_ID,
      usuarioId: 1,
      isAdministrador: false,
      isSuperAdmin: false,
    } as any);
    const res = await crear({ ...base, UsuarioId: "5" });
    expect(res.status).toBe(403);
    expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("400 si faltan Tipo, Titulo o Mensaje (sin cambios)", async () => {
    const res = await crear({ Tipo: "INFO" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Tipo, Titulo y Mensaje son obligatorios");
  });

  describe("A10 / R1 / R2: UsuarioId de otro comercio", () => {
    it("400 'Usuario no válido para este comercio' y no crea la notificación", async () => {
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

      const res = await crear({ ...base, UsuarioId: "999" });
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data).toEqual({ error: "Usuario no válido para este comercio" });
      expect(prisma.notificacion.create).not.toHaveBeenCalled();
    });

    it("busca el usuario con el TenantId de la sesión", async () => {
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

      await crear({ ...base, UsuarioId: "999", TenantId: 12345 });

      expect(prisma.usuario.findFirst).toHaveBeenCalledTimes(1);
      const arg = vi.mocked(prisma.usuario.findFirst).mock.calls[0][0] as any;
      expect(arg.where).toEqual({ Id: 999n, TenantId: BigInt(TENANT_ID) });
    });

    it("rechaza antes del anti-spam: no consulta notificaciones existentes ni crea", async () => {
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

      const res = await crear({
        ...base,
        UsuarioId: "999",
        EntidadTipo: "ARTICULO",
        EntidadId: "10",
      });

      expect(res.status).toBe(400);
      expect(prisma.notificacion.findFirst).not.toHaveBeenCalled();
      expect(prisma.notificacion.create).not.toHaveBeenCalled();
    });

    it("también rechaza al superadmin que apunta a un usuario de otro comercio", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({
        tenantId: TENANT_ID,
        usuarioId: 1,
        isAdministrador: false,
        isSuperAdmin: true,
      } as any);
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

      const res = await crear({ ...base, UsuarioId: "999" });
      expect(res.status).toBe(400);
      expect(prisma.notificacion.create).not.toHaveBeenCalled();
    });
  });

  describe("UsuarioId no numérico", () => {
    it.each(["abc", "12abc", "-5", "1.5", "1; DROP TABLE", " 5", "0x10"])(
      "400 con UsuarioId %j, sin consultar usuarios ni crear (y sin que BigInt() reviente en 500)",
      async (valor) => {
        const res = await crear({ ...base, UsuarioId: valor });
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe("Usuario no válido para este comercio");
        expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
        expect(prisma.notificacion.create).not.toHaveBeenCalled();
      },
    );
  });

  describe("UsuarioId propio o ausente (comportamiento sin cambios)", () => {
    it("UsuarioId de un usuario del comercio como string: crea con ese destinatario", async () => {
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 5n } as any);

      const res = await crear({ ...base, UsuarioId: "5" });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.data.UsuarioId).toBe("5");
      const arg = vi.mocked(prisma.notificacion.create).mock.calls[0][0] as any;
      expect(arg.data.UsuarioId).toBe(5n);
      expect(arg.data.TenantId).toBe(BigInt(TENANT_ID));
    });

    it("UsuarioId como número también es válido", async () => {
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 5n } as any);

      const res = await crear({ ...base, UsuarioId: 5 });

      expect(res.status).toBe(200);
      const where = (vi.mocked(prisma.usuario.findFirst).mock.calls[0][0] as any).where;
      expect(where).toEqual({ Id: 5n, TenantId: BigInt(TENANT_ID) });
    });

    it("sin UsuarioId: notificación global (UsuarioId null) y sin consultar usuarios", async () => {
      const res = await crear(base);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
      const arg = vi.mocked(prisma.notificacion.create).mock.calls[0][0] as any;
      expect(arg.data.UsuarioId).toBeNull();
      expect(data.data.UsuarioId).toBeNull();
    });

    it("UsuarioId null: notificación global", async () => {
      const res = await crear({ ...base, UsuarioId: null });
      expect(res.status).toBe(200);
      expect(prisma.usuario.findFirst).not.toHaveBeenCalled();
      const arg = vi.mocked(prisma.notificacion.create).mock.calls[0][0] as any;
      expect(arg.data.UsuarioId).toBeNull();
    });

    it("anti-spam: si ya hay una igual sin leer, la devuelve y no crea otra", async () => {
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 5n } as any);
      vi.mocked(prisma.notificacion.findFirst).mockResolvedValue({
        Id: 77n,
        TenantId: BigInt(TENANT_ID),
      } as any);

      const res = await crear({
        ...base,
        UsuarioId: "5",
        EntidadTipo: "ARTICULO",
        EntidadId: "10",
      });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.message).toBe("La alerta ya existe y no ha sido leída.");
      expect(prisma.notificacion.create).not.toHaveBeenCalled();
    });
  });
});
