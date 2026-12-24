/**
 * Pre-resumen de un lote fiscal (SPEC-FISC-004 T8, PD10 a PD12).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQueryClient } from "@/test/render";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import PrevioLoteModal, { type PedidoLote } from "./PrevioLoteModal";

const PREVIA = {
  comprobantesIds: [1, 2, 3], total: 6, elegibles: 3, fueraDePlazo: 0,
  excluidos: [
    { comprobanteId: 4, motivo: "Ya está autorizado" },
    { comprobanteId: 5, motivo: "Ya está autorizado" },
  ],
  noEncontrados: 1,
};
const ok = (body: unknown) => ({ ok: true, json: async () => body });
const falla = (error: string) => ({ ok: false, json: async () => ({ error }) });

let fetchMock: ReturnType<typeof vi.fn>;
const cuerpos = (ruta: string) =>
  fetchMock.mock.calls.filter(([u]) => u === ruta).map(([, i]) => JSON.parse(i.body));
const onCreado = vi.fn();
const montar = (pedido: PedidoLote) =>
  renderWithQueryClient(<PrevioLoteModal pedido={pedido} onCerrar={vi.fn()} onCreado={onCreado} />);

describe("PrevioLoteModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock = vi.fn(async (url: string) =>
      url.endsWith("/previa") ? ok(PREVIA) : ok({ loteId: 77 }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("muestra seleccionados, elegibles y excluidos por motivo, y no crea nada hasta confirmar", async () => {
    montar({ accion: "autorizar", comprobantesIds: [1, 2, 3, 4, 5, 6] });
    const motivos = await screen.findByRole("list", { name: "Motivos" });
    expect(within(motivos).getByText(/Ya está autorizado/)).toHaveTextContent("2 · Ya está autorizado");
    const numero = (t: string) => screen.getByText(t).parentElement!.querySelector("dd")!.textContent;
    expect(numero("Seleccionados")).toBe("6");
    expect(numero("Se autorizan")).toBe("3");
    expect(numero("Quedan afuera")).toBe("3");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Autorizar 3" }));
    await waitFor(() => expect(onCreado).toHaveBeenCalledWith(77));
    expect(cuerpos("/api/facturacion/electronica/bulk-reprocesar")).toEqual([{ comprobantesIds: [1, 2, 3] }]);
  });

  it("verificar usa su propia ruta y no pide fecha", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/previa") ? ok({ ...PREVIA, fueraDePlazo: 2 }) : ok({ loteId: 5 }),
    );
    montar({ accion: "verificar", filtros: { estado: "por-verificar" } });
    await userEvent.click(await screen.findByRole("button", { name: "Verificar 3" }));
    await waitFor(() => expect(onCreado).toHaveBeenCalledWith(5));
    expect(screen.queryByLabelText(/Fecha nueva/)).toBeNull();
    expect(cuerpos("/api/facturacion/lotes/previa")).toEqual([
      { accion: "verificar", filtros: { estado: "por-verificar" } },
    ]);
    expect(cuerpos("/api/facturacion/lotes/verificar")).toEqual([{ comprobantesIds: [1, 2, 3] }]);
  });

  it("fuera de plazo: pide la fecha nueva, recalcula y la manda al confirmar", async () => {
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (!url.endsWith("/previa")) return ok({ loteId: 8 });
      const { fecha } = JSON.parse(String(init.body));
      return ok({ ...PREVIA, fueraDePlazo: fecha ? 0 : 3, elegibles: fecha ? 3 : 0 });
    });
    montar({ accion: "autorizar", comprobantesIds: [1, 2, 3] });
    const campo = await screen.findByLabelText(/Fecha nueva/);
    expect(screen.getByRole("button", { name: "Autorizar 0" })).toBeDisabled();
    const hoy = fechaArgentina(new Date());
    fireEvent.change(campo, { target: { value: hoy } });
    await userEvent.click(await screen.findByRole("button", { name: "Autorizar 3" }));
    await waitFor(() => expect(onCreado).toHaveBeenCalledWith(8));
    expect(cuerpos("/api/facturacion/electronica/bulk-reprocesar")).toEqual([
      { comprobantesIds: [1, 2, 3], fecha: hoy },
    ]);
  });

  it("más de 500: muestra el mensaje del servidor y no deja confirmar", async () => {
    fetchMock.mockResolvedValue(falla("Son 812 comprobantes: achicá el filtro (hasta 500)"));
    montar({ accion: "autorizar", filtros: {} });
    expect(await screen.findByRole("alert")).toHaveTextContent("achicá el filtro");
    expect(screen.queryByRole("button", { name: /^Autorizar/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });

  it("si falla al crear el lote, avisa y no lo da por creado", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/previa") ? ok(PREVIA) : falla("Ya hay un lote en curso"),
    );
    montar({ accion: "autorizar", comprobantesIds: [1] });
    await userEvent.click(await screen.findByRole("button", { name: "Autorizar 3" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya hay un lote en curso");
    expect(onCreado).not.toHaveBeenCalled();
  });
});
