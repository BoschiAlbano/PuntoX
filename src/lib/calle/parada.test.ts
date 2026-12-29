/** Marcar una parada desde el teléfono: la foto o firma (SPEC-CALLE-003 D5, PD11). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  marcar: vi.fn(), subir: vi.fn(), borrar: vi.fn(), unaSolaVez: vi.fn(), perfil: vi.fn(), avisar: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: { perfilProveedor: { findUnique: m.perfil }, $transaction: (fn: (tx: unknown) => unknown) => fn({}) },
}));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn(), bloquearClave: vi.fn() }));
vi.mock("./cargas", () => ({ paradaMia: vi.fn(async () => ({ Id: 800n })) }));
vi.mock("./cobro", () => ({ registrarCobroARendir: vi.fn() }));
vi.mock("./operacion", () => ({ unaSolaVez: m.unaSolaVez }));
vi.mock("@/lib/entregas/parada", () => ({
  prepararMarca: vi.fn(async () => false), marcarParadaEnTx: m.marcar, montoACobrarEnParada: vi.fn(), OPCIONES_TX: {},
}));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({ storage: { from: () => ({ upload: m.subir, remove: m.borrar }) } }),
}));
vi.mock("@/lib/utils/imageOptimizer", () => ({ optimizeImageToWebp: async () => ({ buffer: Buffer.from("x") }) }));

import type { ContextoCalle } from "./contexto";
import { marcarMiParada } from "./parada";

const ctx = {
  tenantId: 7n, usuarioId: 40n, deposito: { id: 2n, nombre: "Casa Central" }, isAdministrador: false, permissions: [],
} as ContextoCalle;
const foto = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])], "firma.jpg", { type: "image/jpeg" });
const marcar = (resultado: string, archivo: File | null) =>
  marcarMiParada(ctx, 800, { clave: "c1", resultado } as never, archivo);

beforeEach(() => {
  vi.resetAllMocks();
  m.perfil.mockResolvedValue({ PedirComprobanteEntrega: true });
  m.subir.mockResolvedValue({ error: null });
  m.borrar.mockResolvedValue({ error: null });
  m.marcar.mockResolvedValue({ pedidoId: 3 });
  m.unaSolaVez.mockImplementation(async (_tx, _ctx, _envio, hacer: () => unknown) => ({ respuesta: await hacer(), repetida: false }));
});

describe("marcarMiParada", () => {
  it("sin foto ni firma, si el comercio la pide, 400 y no marca", async () => {
    await expect(marcar("ENTREGADO", null)).rejects.toMatchObject({
      statusCode: 400, message: "Sacá una foto del remito firmado o pedí la firma",
    });
    expect(m.marcar).not.toHaveBeenCalled();
  });

  it("no entregado no la pide", async () => {
    await marcar("NO_ENTREGADO", null);
    expect(m.marcar).toHaveBeenCalledTimes(1);
  });

  it("guarda la foto con la parada", async () => {
    await marcar("ENTREGADO", foto);
    const { comprobantePath } = m.marcar.mock.calls[0][1].calle;
    expect(comprobantePath).toEqual(m.subir.mock.calls[0][0]);
    expect(m.borrar).not.toHaveBeenCalled();
  });

  it("si la parada falla o el envío ya se había hecho, borra la foto que subió", async () => {
    m.marcar.mockRejectedValueOnce(new Error("no"));
    await expect(marcar("ENTREGADO", foto)).rejects.toThrow("no");
    expect(m.borrar).toHaveBeenCalledWith([m.subir.mock.calls[0][0]]);
    m.unaSolaVez.mockResolvedValue({ respuesta: { pedidoId: 3 }, repetida: true });
    expect(await marcar("ENTREGADO", foto)).toMatchObject({ repetida: true });
    expect(m.borrar).toHaveBeenCalledTimes(2);
  });
});
