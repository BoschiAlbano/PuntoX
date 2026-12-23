import { beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/DB/prisma";
import { idsAdministradores, notificarUsuarios } from "@/lib/notificaciones/notificar";
import { resolveStockNotifications } from "@/lib/services/notificaciones";
import { avisarTransferencia } from "./transferenciasAvisos";
import type { ResultadoTransferencia } from "./transferencias";

vi.mock("@/DB/prisma", () => ({ default: { usuarioSucursal: { findMany: vi.fn() } } }));
vi.mock("@/lib/notificaciones/notificar", () => ({ idsAdministradores: vi.fn(), notificarUsuarios: vi.fn() }));
vi.mock("@/lib/services/notificaciones", () => ({ resolveStockNotifications: vi.fn() }));

const t = (extra: Partial<ResultadoTransferencia> = {}): ResultadoTransferencia => ({
  id: 50,
  numero: 12,
  estado: "ENVIADA",
  conDiferencias: false,
  origen: { id: 1, nombre: "Depósito" },
  destino: { id: 2, nombre: "Local Centro" },
  articulos: 6,
  usuarioEnvioId: 9,
  repuesto: null,
  ...extra,
});
const ctx = { tenantId: 7, usuarioId: 9 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ UsuarioId: 5n }, { UsuarioId: 9n }] as never);
  vi.mocked(idsAdministradores).mockResolvedValue([1n]);
});

describe("avisarTransferencia (D10, PD11)", () => {
  it("al enviar: a los asignados al destino con transferencias:set y a los administradores, no a quien envió", async () => {
    await avisarTransferencia(ctx, "ENVIAR", t());
    expect(notificarUsuarios).toHaveBeenCalledWith(
      7n,
      [5n, 1n],
      expect.objectContaining({
        mensaje: "Transferencia N.º 12 en camino desde Depósito (6 artículos)",
        accionUrl: "/sucursales/transferencias/50",
      }),
    );
    const where = JSON.stringify(vi.mocked(prisma.usuarioSucursal.findMany).mock.calls[0][0], (_, v) =>
      typeof v === "bigint" ? Number(v) : v,
    );
    expect(where).toContain('"SucursalId":2');
    expect(where).toContain("transferencias:set");
  });

  it("al recibir con diferencias, a quien envió; sin diferencias, a nadie", async () => {
    const recibe = { tenantId: 7, usuarioId: 5 };
    await avisarTransferencia(recibe, "RECIBIR", t({ estado: "RECIBIDA" }));
    expect(notificarUsuarios).not.toHaveBeenCalled();
    await avisarTransferencia(recibe, "RECIBIR", t({ estado: "RECIBIDA", conDiferencias: true }));
    expect(notificarUsuarios).toHaveBeenCalledWith(
      7n,
      [9n],
      expect.objectContaining({ mensaje: "Local Centro recibió la N.º 12 con diferencias" }),
    );
  });

  it("al anular una enviada avisa al destino; un borrador, no", async () => {
    await avisarTransferencia(ctx, "ANULAR", t({ usuarioEnvioId: null }));
    expect(notificarUsuarios).not.toHaveBeenCalled();
    await avisarTransferencia(ctx, "ANULAR", t());
    expect(notificarUsuarios).toHaveBeenCalledTimes(1);
  });

  it("cierra los avisos de stock bajo de lo que se repuso", async () => {
    await avisarTransferencia(ctx, "RECIBIR", t({ repuesto: { sucursalId: 2, articuloIds: [11] } }));
    expect(resolveStockNotifications).toHaveBeenCalledWith(7n, 2n, [11n]);
  });

  it("si algo falla no lanza", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(prisma.usuarioSucursal.findMany).mockRejectedValue(new Error("sin base"));
    await expect(avisarTransferencia(ctx, "ENVIAR", t())).resolves.toBeUndefined();
    error.mockRestore();
  });
});
