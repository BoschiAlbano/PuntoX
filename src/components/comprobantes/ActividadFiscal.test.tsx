/**
 * Actividad fiscal: lotes y acciones individuales (SPEC-FISC-004 T8, §6.2).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQueryClient } from "@/test/render";
import { direccion, irA } from "@/test/urlSimulada";
import type { LoteDeLista } from "@/lib/facturacion/lotes";

vi.mock("next/navigation", async () => (await import("@/test/urlSimulada")).navegacion);
vi.mock("@/store/useUserStore", () => ({
  useUserStore: () => ({ isAdministrador: false, isSuperAdmin: false, permissions: ["comprobantes:get"] }),
}));

import ActividadFiscal, { desgloseLote } from "./ActividadFiscal";

const progreso = (c: Partial<LoteDeLista["progreso"]> = {}): LoteDeLista["progreso"] => ({
  total: 100, elegibles: 98, excluidos: 2, procesados: 98, autorizados: 72, rechazados: 5,
  porVerificar: 21, verificados: 0, omitidos: 2, cancelados: 0, pendientes: 0, porcentaje: 100, ...c,
});
const lote = (id: number, c: Partial<LoteDeLista> = {}): LoteDeLista => ({
  id, tipoAccion: "SOLICITUD_MASIVA", estadoGeneral: "FINALIZADO", usuario: "Ana",
  fechaCreacion: "2026-12-24T12:00:00.000Z", fechaFinalizacion: "2026-12-24T12:05:00.000Z",
  progreso: progreso(), ...c,
});
const detalle = (id: number) => ({
  lote: { id, tipoAccion: "SOLICITUD_MASIVA", estadoGeneral: "FINALIZADO", fechaCreacion: "2026-12-24T12:00:00.000Z", fechaFinalizacion: null },
  progreso: progreso(),
  items: [
    { id: 1, comprobanteId: 501, estado: "RECHAZADO", motivo: "10016: fecha", tipoComprobante: 2, numero: 33 },
    { id: 2, comprobanteId: 502, estado: "AUTORIZADO", motivo: null, tipoComprobante: 2, numero: 34 },
  ],
});
const ACCION = {
  id: "i1", accion: "VERIFICACION", esConsulta: true, resultado: "NO_FIGURA", mensaje: null,
  usuario: null, fecha: "2026-12-24T12:00:00.000Z",
  comprobante: { id: 900, numero: 12, tipoComprobante: 2, sucursal: "Central" },
};

function servidor(lotes: unknown = [lote(7)], fallaLotes = false) {
  vi.stubGlobal("fetch", async (url: string) => {
    if (/\/lotes\/\d+/.test(url)) return { ok: true, json: async () => detalle(Number(url.match(/lotes\/(\d+)/)![1])) };
    if (url.startsWith("/api/facturacion/lotes?"))
      return { ok: !fallaLotes, json: async () => ({ data: lotes, pagination: { totalPages: 1 } }) };
    return { ok: true, json: async () => ({ data: [ACCION] }) };
  });
}

describe("desgloseLote", () => {
  it("un resultado mixto se cuenta parte por parte, sin decir que salió bien", () => {
    expect(desgloseLote(progreso())).toBe(
      "100 comprobantes: 72 autorizados, 5 rechazados, 21 por verificar, 2 omitidos",
    );
  });
});

describe("ActividadFiscal", () => {
  beforeEach(() => {
    irA("/comprobantes?vista=actividad");
    servidor();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("abre un lote, lo deja en la dirección y cada ítem lleva a su comprobante", async () => {
    renderWithQueryClient(<ActividadFiscal />);
    await userEvent.click(await screen.findByRole("button", { name: /Autorización en lote #7/ }));
    expect(direccion()).toBe("/comprobantes?vista=actividad&lote=7");
    await waitFor(() => {
      const destinos = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
      expect(destinos).toEqual(expect.arrayContaining(["/comprobantes/501", "/comprobantes/502"]));
    });
    expect(screen.queryByText(/con éxito|exitoso|Todo autorizado/i)).toBeNull();
  });

  it("al recargar con ?lote= sigue abierto, aunque no esté en la primera página", async () => {
    irA("/comprobantes?vista=actividad&lote=3");
    renderWithQueryClient(<ActividadFiscal />);
    expect(await screen.findByText(/10016: fecha/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /#7/ })).toHaveAttribute("aria-expanded", "false");
  });

  it("las acciones individuales muestran el resultado, el comprobante y quién actuó", async () => {
    renderWithQueryClient(<ActividadFiscal />);
    expect(await screen.findByText("Consulta en ARCA")).toBeInTheDocument();
    expect(screen.getByText(/No figura en ARCA/)).toBeInTheDocument();
    expect(screen.getByText(/Proceso automático/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /#00000012/ })).toHaveAttribute("href", "/comprobantes/900");
  });

  it("sin lotes lo dice, y si falla deja reintentar sin tapar la otra sección", async () => {
    servidor([]);
    const { unmount } = renderWithQueryClient(<ActividadFiscal />);
    expect(await screen.findByText("Todavía no hay lotes.")).toBeInTheDocument();
    unmount();
    servidor([], true);
    renderWithQueryClient(<ActividadFiscal />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron cargar los lotes");
    expect(await screen.findByText("Consulta en ARCA")).toBeInTheDocument();
  });
});
