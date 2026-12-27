import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { notificarAdministradores, notificarComercios, notificarUsuarios } from "./notificar";

vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findMany: vi.fn() },
    notificacion: { findMany: vi.fn(), createMany: vi.fn() },
  },
}));

const datos = {
  tipo: "INFO" as const,
  titulo: "Aviso",
  mensaje: "Mensaje",
  entidadTipo: "X",
  entidadId: "5",
};

const destinatariosCreados = () =>
  vi.mocked(prisma.notificacion.createMany).mock.calls.flatMap((c) =>
    (c[0] as any).data.map((d: any) => d.UsuarioId),
  );

describe("notificarUsuarios", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(prisma.notificacion.findMany).mockResolvedValue([] as any);
    vi.mocked(prisma.notificacion.createMany).mockImplementation(
      (async (args: any) => ({ count: args.data.length })) as any,
    );
  });

  it("sin deduplicar crea para todos y devuelve { creadas, omitidas: 0, fallidas: 0 }", async () => {
    const r = await notificarUsuarios(1n, [1n, 2n], datos);
    expect(r).toEqual({ creadas: 2, omitidas: 0, fallidas: 0 });
    expect(prisma.notificacion.findMany).not.toHaveBeenCalled();
  });

  it("deduplicar: omite al que tiene el aviso sin leer y avisa solo al otro", async () => {
    vi.mocked(prisma.notificacion.findMany).mockResolvedValue([{ UsuarioId: 1n }] as any);
    const r = await notificarUsuarios(1n, [1n, 2n], datos, { deduplicar: true });
    expect(r).toEqual({ creadas: 1, omitidas: 1, fallidas: 0 });
    expect(destinatariosCreados()).toEqual([2n]);
    expect(vi.mocked(prisma.notificacion.findMany).mock.calls[0][0]).toMatchObject({
      where: { TenantId: 1n, EntidadTipo: "X", EntidadId: "5", Leida: false },
    });
  });

  it("deduplicar: tras leer el aviso (ya no hay sin leer) se vuelve a avisar", async () => {
    vi.mocked(prisma.notificacion.findMany).mockResolvedValue([] as any);
    const r = await notificarUsuarios(1n, [1n, 2n], datos, { deduplicar: true });
    expect(r).toEqual({ creadas: 2, omitidas: 0, fallidas: 0 });
  });

  it("deduplicar: si todos ya fueron avisados no crea nada", async () => {
    vi.mocked(prisma.notificacion.findMany).mockResolvedValue([{ UsuarioId: 1n }, { UsuarioId: 2n }] as any);
    const r = await notificarUsuarios(1n, [1n, 2n], datos, { deduplicar: true });
    expect(r).toEqual({ creadas: 0, omitidas: 2, fallidas: 0 });
    expect(prisma.notificacion.createMany).not.toHaveBeenCalled();
  });

  it("deduplicar sin entidadTipo/entidadId no deduplica", async () => {
    const r = await notificarUsuarios(1n, [1n], { tipo: "INFO", titulo: "a", mensaje: "b" }, { deduplicar: true });
    expect(r).toEqual({ creadas: 1, omitidas: 0, fallidas: 0 });
    expect(prisma.notificacion.findMany).not.toHaveBeenCalled();
  });

  it("sin destinatarios devuelve 0/0 sin tocar la base", async () => {
    expect(await notificarUsuarios(1n, [], datos)).toEqual({ creadas: 0, omitidas: 0, fallidas: 0 });
    expect(prisma.notificacion.createMany).not.toHaveBeenCalled();
  });

  it("un error al crear no lanza y cuenta los destinatarios como fallidos", async () => {
    vi.mocked(prisma.notificacion.createMany).mockRejectedValue(new Error("db caída"));
    await expect(notificarUsuarios(1n, [1n, 2n], datos)).resolves.toEqual({
      creadas: 0,
      omitidas: 0,
      fallidas: 2,
    });
  });

  it("error al crear tras deduplicar: omitidas = ya pendientes, fallidas = el resto", async () => {
    vi.mocked(prisma.notificacion.findMany).mockResolvedValue([{ UsuarioId: 1n }] as any);
    vi.mocked(prisma.notificacion.createMany).mockRejectedValue(new Error("db caída"));
    await expect(notificarUsuarios(1n, [1n, 2n, 3n], datos, { deduplicar: true })).resolves.toEqual({
      creadas: 0,
      omitidas: 1,
      fallidas: 2,
    });
  });

  it("un error al consultar duplicados no lanza", async () => {
    vi.mocked(prisma.notificacion.findMany).mockRejectedValue(new Error("db caída"));
    await expect(notificarUsuarios(1n, [1n], datos, { deduplicar: true })).resolves.toEqual({
      creadas: 0,
      omitidas: 0,
      fallidas: 1,
    });
  });
});

describe("notificarAdministradores", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(prisma.notificacion.findMany).mockResolvedValue([] as any);
    vi.mocked(prisma.notificacion.createMany).mockImplementation(
      (async (args: any) => ({ count: args.data.length })) as any,
    );
  });

  it("dos administradores y uno con el aviso sin leer: solo el otro recibe", async () => {
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([{ Id: 10n }, { Id: 11n }] as any);
    vi.mocked(prisma.notificacion.findMany).mockResolvedValue([{ UsuarioId: 10n }] as any);
    const r = await notificarAdministradores(1n, datos, { deduplicar: true });
    expect(r).toEqual({ creadas: 1, omitidas: 1, fallidas: 0 });
    expect(destinatariosCreados()).toEqual([11n]);
  });

  it("tras leer el aviso se vuelve a avisar a los dos", async () => {
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([{ Id: 10n }, { Id: 11n }] as any);
    const r = await notificarAdministradores(1n, datos, { deduplicar: true });
    expect(r).toEqual({ creadas: 2, omitidas: 0, fallidas: 0 });
  });

  it("comercio sin administradores devuelve creadas = 0", async () => {
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([] as any);
    const r = await notificarAdministradores(1n, datos);
    expect(r.creadas).toBe(0);
    expect(prisma.notificacion.createMany).not.toHaveBeenCalled();
  });

  it("respeta excluir", async () => {
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([{ Id: 10n }, { Id: 11n }] as any);
    const r = await notificarAdministradores(1n, datos, { excluir: [10n] });
    expect(r.creadas).toBe(1);
    expect(destinatariosCreados()).toEqual([11n]);
  });

  it("un error al buscar administradores no lanza", async () => {
    vi.mocked(prisma.usuario.findMany).mockRejectedValue(new Error("boom"));
    await expect(notificarAdministradores(1n, datos)).resolves.toEqual({ creadas: 0, omitidas: 0, fallidas: 1 });
  });

  it("un error al crear no lanza y cuenta al administrador como fallido", async () => {
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([{ Id: 10n }] as any);
    vi.mocked(prisma.notificacion.createMany).mockRejectedValue(new Error("boom"));
    await expect(notificarAdministradores(1n, datos)).resolves.toEqual({ creadas: 0, omitidas: 0, fallidas: 1 });
  });
});

describe("notificarComercios", () => {
  const conTx = (createMany: any) => ({ notificacion: { createMany } }) as any;

  it("crea un aviso por comercio, para todos sus usuarios y sin repetir", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 2 });
    expect(await notificarComercios(conTx(createMany), [1n, 2n, 1n], datos)).toBe(2);
    expect(createMany.mock.calls[0][0].data.map((d: any) => [d.TenantId, d.UsuarioId])).toEqual([
      [1n, null],
      [2n, null],
    ]);
  });

  it("sin comercios no toca la base", async () => {
    const createMany = vi.fn();
    expect(await notificarComercios(conTx(createMany), [], datos)).toBe(0);
    expect(createMany).not.toHaveBeenCalled();
  });

  it("si falla, lanza para que la transacción vuelva atrás", async () => {
    const createMany = vi.fn().mockRejectedValue(new Error("boom"));
    await expect(notificarComercios(conTx(createMany), [1n], datos)).rejects.toThrow("boom");
  });
});
