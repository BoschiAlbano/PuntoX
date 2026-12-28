import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { notificarComercios } from "@/lib/notificaciones/notificar";
import { aplicarCambio, type ResultadoAplicarCambio } from "./aplicar";
import { aplicarCambiosProgramados, MS_TAREA, textoAplicado } from "./tareaDiaria";

vi.mock("@/DB/prisma", () => ({ default: { cambioPrecio: { findMany: vi.fn() } } }));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarComercios: vi.fn() }));
vi.mock("./aplicar", () => ({ aplicarCambio: vi.fn() }));

const AHORA = new Date("2026-12-28T03:05:00Z");
const APLICADO: ResultadoAplicarCambio = {
  estado: "APLICADO",
  terminadoAhora: true,
  articulosActualizados: 40,
  habiaCambiado: 3,
  omitidos: 1,
};
const INCOMPLETO: ResultadoAplicarCambio = { ...APLICADO, estado: "INCOMPLETO", terminadoAhora: false };

const programados = (...filas: [Id: bigint, TenantId: bigint][]) =>
  vi
    .mocked(prisma.cambioPrecio.findMany)
    .mockResolvedValue(filas.map(([Id, TenantId]) => ({ Id, TenantId })) as never);
const intentados = () => vi.mocked(aplicarCambio).mock.calls.map(([a]) => a.cambioId);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: AHORA });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(aplicarCambio).mockResolvedValue(APLICADO);
  vi.mocked(notificarComercios).mockResolvedValue(1);
});
afterEach(() => vi.useRealTimers());

describe("aplicarCambiosProgramados (PD6)", () => {
  it("busca los programados de hoy o atrasados, por fecha y número, y los aplica en ese orden", async () => {
    programados([5n, 10n], [2n, 10n], [7n, 20n]);
    expect(await aplicarCambiosProgramados()).toEqual({
      aplicados: 3,
      incompletos: 0,
      errores: 0,
      pendientes: 0,
    });
    const args = vi.mocked(prisma.cambioPrecio.findMany).mock.calls[0][0];
    expect(args?.where).toEqual({
      Estado: "PROGRAMADO",
      VigenteDesde: { lte: new Date("2026-12-28T00:00:00Z") },
    });
    expect(args?.orderBy).toEqual([{ VigenteDesde: "asc" }, { Numero: "asc" }, { Id: "asc" }]);
    expect(intentados()).toEqual([5n, 2n, 7n]);
    expect(aplicarCambio).toHaveBeenCalledWith({
      tenantId: 10n,
      cambioId: 5n,
      hasta: new Date(AHORA.getTime() + MS_TAREA),
    });
  });

  it("a las 23:30 de Argentina todavía no es el día siguiente", async () => {
    programados();
    await aplicarCambiosProgramados(new Date("2026-12-28T02:30:00Z"));
    expect(vi.mocked(prisma.cambioPrecio.findMany).mock.calls[0][0]?.where?.VigenteDesde).toEqual({
      lte: new Date("2026-12-27T00:00:00Z"),
    });
  });

  it("un error frena los siguientes del mismo comercio, no los de los demás", async () => {
    programados([1n, 10n], [2n, 20n], [3n, 10n], [4n, 20n]);
    vi.mocked(aplicarCambio).mockRejectedValueOnce(new Error("caída"));
    expect(await aplicarCambiosProgramados()).toEqual({
      aplicados: 2,
      incompletos: 0,
      errores: 1,
      pendientes: 1,
    });
    expect(intentados()).toEqual([1n, 2n, 4n]);
  });

  it("uno incompleto frena los siguientes del mismo comercio y no avisa", async () => {
    programados([1n, 10n], [2n, 10n], [3n, 20n]);
    vi.mocked(aplicarCambio).mockResolvedValueOnce(INCOMPLETO);
    expect(await aplicarCambiosProgramados()).toEqual({
      aplicados: 1,
      incompletos: 1,
      errores: 0,
      pendientes: 1,
    });
    expect(intentados()).toEqual([1n, 3n]);
    expect(vi.mocked(notificarComercios).mock.calls.map((c) => c[1])).toEqual([[20n]]);
  });

  it("uno cancelado en el medio no es error ni frena al comercio", async () => {
    programados([1n, 10n], [2n, 10n]);
    vi.mocked(aplicarCambio).mockRejectedValueOnce(createError.conflict("Está cancelado"));
    expect(await aplicarCambiosProgramados()).toMatchObject({ aplicados: 1, errores: 0 });
  });

  it("sin tiempo no empieza ninguno más; la corrida siguiente lo termina", async () => {
    programados([1n, 10n], [2n, 20n], [3n, 30n]);
    vi.mocked(aplicarCambio).mockImplementationOnce(async () => {
      vi.advanceTimersByTime(MS_TAREA);
      return INCOMPLETO;
    });
    expect(await aplicarCambiosProgramados()).toEqual({
      aplicados: 0,
      incompletos: 1,
      errores: 0,
      pendientes: 2,
    });
    expect(intentados()).toEqual([1n]);
    expect(await aplicarCambiosProgramados()).toMatchObject({ aplicados: 3, pendientes: 0 });
  });
});

describe("aviso en la campanita (Q10)", () => {
  it("una sola notificación por cambio, con el resumen y el enlace", async () => {
    programados([1n, 10n]);
    await aplicarCambiosProgramados();
    // Otra corrida a la vez lo encontró ya aplicado
    vi.mocked(aplicarCambio).mockResolvedValue({ ...APLICADO, terminadoAhora: false });
    expect((await aplicarCambiosProgramados()).aplicados).toBe(0);
    expect(notificarComercios).toHaveBeenCalledTimes(1);
    expect(notificarComercios).toHaveBeenCalledWith(prisma, [10n], {
      tipo: "WARNING",
      titulo: "Se aplicó un cambio de precios programado",
      mensaje: "Se actualizaron los precios de 40 artículos. 3 habían cambiado y 1 se omitió.",
      accionUrl: "/productos/cambios-precio",
      entidadTipo: "CAMBIO_PRECIO",
      entidadId: "1",
    });
  });

  it("si falla el aviso, el cambio cuenta como aplicado y sigue con los demás", async () => {
    programados([1n, 10n], [2n, 10n]);
    vi.mocked(notificarComercios).mockRejectedValueOnce(new Error("caída"));
    expect(await aplicarCambiosProgramados()).toMatchObject({ aplicados: 2, errores: 0 });
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it.each([
    [40, 0, 0, "Se actualizaron los precios de 40 artículos."],
    [1, 1, 0, "Se actualizaron los precios de 1 artículo. 1 había cambiado."],
    [5, 0, 2, "Se actualizaron los precios de 5 artículos. 2 se omitieron."],
    [0, 0, 1, "No se actualizó ningún precio. 1 se omitió."],
  ])("texto con %i actualizados, %i cambiados y %i omitidos", (a, h, o, texto) => {
    expect(textoAplicado({ articulosActualizados: a, habiaCambiado: h, omitidos: o })).toBe(texto);
  });
});
