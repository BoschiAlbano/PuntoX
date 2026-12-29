import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { enviarProductosNuevos, enviarReposiciones } from "./automaticos";
import { enviarComunicado, notificarPendientes } from "./envio";
import { correrTareaDiaria, MS_TAREA } from "./tareaDiaria";
import { enviarAvisosDeVisita } from "./visitas";

vi.mock("@/DB/prisma", () => ({
  default: { comunicadoProveedor: { findMany: vi.fn(), updateMany: vi.fn() } },
}));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: vi.fn() }));
vi.mock("./automaticos", () => ({ enviarProductosNuevos: vi.fn(), enviarReposiciones: vi.fn() }));
vi.mock("./visitas", () => ({ enviarAvisosDeVisita: vi.fn() }));
vi.mock("./envio", () => ({ enviarComunicado: vi.fn(), notificarPendientes: vi.fn() }));

const AHORA = new Date("2026-12-26T11:00:00Z");
const HOY = new Date("2026-12-26T00:00:00Z");
const programado = (Id: bigint, FechaVencimiento: Date | null = null) => ({
  Id,
  TenantId: Id * 10n,
  Titulo: "No hay reparto",
  Tenant: { EstaActivo: true, EstaEliminado: false, FechaVencimiento },
});
const VENCIDA = new Date("2026-11-01T12:00:00Z");

let programados: unknown[];
let incompletos: unknown[];

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  programados = [];
  incompletos = [];
  vi.mocked(prisma.comunicadoProveedor.findMany).mockImplementation((async (args: {
    where: { Estado: string };
  }) => (args.where.Estado === "PROGRAMADO" ? programados : incompletos)) as never);
  vi.mocked(prisma.comunicadoProveedor.updateMany).mockResolvedValue({ count: 1 });
  vi.mocked(enviarComunicado).mockResolvedValue({ alcanzados: 1, pendientes: 0 });
  vi.mocked(notificarPendientes).mockResolvedValue({ notificados: 1, pendientes: 0 });
  vi.mocked(enviarProductosNuevos).mockResolvedValue({ comunicados: 2, tiendas: 5, errores: 1 });
  vi.mocked(enviarReposiciones).mockResolvedValue({ comunicados: 3, tiendas: 3, errores: 0 });
  vi.mocked(enviarAvisosDeVisita).mockResolvedValue({ comunicados: 4, tiendas: 9, errores: 0 });
});
afterEach(() => vi.useRealTimers());

describe("correrTareaDiaria (PD7)", () => {
  it("corre las cinco partes en orden y devuelve los contadores", async () => {
    programados = [programado(1n)];
    incompletos = [{ Id: 9n }];
    expect(await correrTareaDiaria(AHORA)).toEqual({
      programadosEnviados: 1,
      devueltosABorrador: 0,
      productosNuevos: 2,
      reposiciones: 3,
      avisosDeVisita: 4,
      enviosCompletados: 1,
      errores: 1,
      cortada: false,
    });
    const orden = [enviarComunicado, enviarProductosNuevos, enviarReposiciones, enviarAvisosDeVisita, notificarPendientes].map(
      (f) => vi.mocked(f).mock.invocationCallOrder[0]
    );
    expect(orden).toEqual([...orden].sort((a, b) => a - b));
    expect(vi.mocked(enviarComunicado).mock.calls[0][0]).toMatchObject({
      proveedorTenantId: 10n,
      comunicadoId: 1n,
      desdeTarea: true,
      hasta: expect.any(Date),
    });
  });

  it("toma los programados hasta hoy en Argentina, no en UTC", async () => {
    await correrTareaDiaria(new Date("2026-12-27T01:00:00Z")); // 26/12, 22:00 en Argentina
    expect(vi.mocked(prisma.comunicadoProveedor.findMany).mock.calls[0][0]?.where).toEqual({
      Estado: "PROGRAMADO",
      FechaProgramada: { lte: HOY },
    });
  });

  it("con la suscripción vencida vuelve a borrador y avisa una sola vez", async () => {
    programados = [programado(1n, VENCIDA)];
    expect(await correrTareaDiaria(AHORA)).toMatchObject({ programadosEnviados: 0, devueltosABorrador: 1 });
    expect(prisma.comunicadoProveedor.updateMany).toHaveBeenCalledWith({
      where: { Id: 1n, TenantId: 10n, Estado: "PROGRAMADO", FechaProgramada: { lte: HOY } },
      data: { Estado: "BORRADOR", FechaProgramada: null },
    });
    // Otra corrida a la vez ya lo devolvió
    vi.mocked(prisma.comunicadoProveedor.updateMany).mockResolvedValue({ count: 0 });
    expect((await correrTareaDiaria(AHORA)).devueltosABorrador).toBe(0);
    expect(notificarAdministradores).toHaveBeenCalledTimes(1);
    expect(vi.mocked(notificarAdministradores).mock.calls[0][0]).toBe(10n);
    expect(enviarComunicado).not.toHaveBeenCalled();
  });

  it("un proveedor que falla no frena a los demás; uno cancelado en el medio no es error", async () => {
    programados = [programado(1n), programado(2n), programado(3n)];
    vi.mocked(enviarComunicado)
      .mockRejectedValueOnce(new Error("caída"))
      .mockRejectedValueOnce(createError.conflict("El comunicado ya no está programado para hoy"));
    vi.mocked(enviarProductosNuevos).mockRejectedValue(new Error("caída"));
    expect(await correrTareaDiaria(AHORA)).toMatchObject({
      programadosEnviados: 1,
      productosNuevos: 0,
      reposiciones: 3,
      errores: 2,
    });
  });

  it("pasados los 50 segundos no empieza nada más", async () => {
    vi.useFakeTimers({ now: AHORA });
    programados = [programado(1n), programado(2n)];
    vi.mocked(enviarComunicado).mockImplementation(async () => {
      vi.advanceTimersByTime(MS_TAREA);
      return { alcanzados: 1, pendientes: 0 };
    });
    expect(await correrTareaDiaria(AHORA)).toMatchObject({ programadosEnviados: 1, cortada: true });
    expect(enviarProductosNuevos).not.toHaveBeenCalled();
    expect(notificarPendientes).not.toHaveBeenCalled();
  });
});
