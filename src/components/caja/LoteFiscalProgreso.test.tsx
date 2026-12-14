/**
 * Progreso de un lote de autorización fiscal (SPEC-FISC-003 T12): barra, contadores,
 * excluidos con motivo, sondeo hasta que cierra y cancelación.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQueryClient } from "@/test/render";
import LoteFiscalProgreso, {
  type LoteFiscalCreado,
  type LoteFiscalRespuesta,
} from "./LoteFiscalProgreso";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});

function lote(cambios: {
  estadoGeneral?: string;
  progreso?: Partial<LoteFiscalRespuesta["progreso"]>;
  items?: LoteFiscalRespuesta["items"];
  canceladas?: number;
}): LoteFiscalRespuesta {
  return {
    lote: {
      id: 7,
      tipoAccion: "AUTORIZACION",
      estadoGeneral: cambios.estadoGeneral ?? "PROCESANDO",
      fechaCreacion: "2026-12-13T12:00:00.000Z",
      fechaFinalizacion: null,
    },
    progreso: {
      total: 4,
      elegibles: 3,
      excluidos: 1,
      procesados: 0,
      autorizados: 0,
      rechazados: 0,
      porVerificar: 0,
      omitidos: 1,
      cancelados: 0,
      pendientes: 3,
      porcentaje: 0,
      ...cambios.progreso,
    },
    items: cambios.items ?? [],
    ...(cambios.canceladas != null ? { canceladas: cambios.canceladas } : {}),
  };
}

const respuesta = (body: unknown, ok = true) => ({ ok, json: async () => body });

const contador = (label: string) => within(screen.getByTestId(`lote-contador-${label}`));

describe("LoteFiscalProgreso", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("muestra la barra, los contadores por estado y el estado del lote", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        respuesta(
          lote({
            progreso: { autorizados: 1, rechazados: 1, porVerificar: 1, pendientes: 0, procesados: 3, porcentaje: 100 },
            estadoGeneral: "FINALIZADO",
          }),
        ),
      ),
    );
    renderWithQueryClient(<LoteFiscalProgreso loteId={7} puedeCancelar intervaloMs={20} />);

    expect(await screen.findByTestId("lote-estado")).toHaveTextContent("Finalizado");
    expect(screen.getByRole("progressbar", { name: "Progreso del lote" })).toHaveAttribute(
      "aria-valuenow",
      "100",
    );
    expect(contador("Autorizados").getByText("1")).toBeInTheDocument();
    expect(contador("Rechazados").getByText("1")).toBeInTheDocument();
    expect(contador("Por verificar").getByText("1")).toBeInTheDocument();
    expect(contador("Omitidos").getByText("1")).toBeInTheDocument();
    expect(screen.getByText("3 de 3 resueltos")).toBeInTheDocument();
  });

  it("sondea mientras el lote está abierto, deja de hacerlo al cerrar y avisa una sola vez", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(respuesta(lote({ estadoGeneral: "PENDIENTE" })))
      .mockResolvedValueOnce(
        respuesta(lote({ progreso: { autorizados: 1, pendientes: 2, procesados: 1, porcentaje: 33 } })),
      )
      .mockResolvedValue(
        respuesta(
          lote({
            estadoGeneral: "FINALIZADO",
            progreso: { autorizados: 3, pendientes: 0, procesados: 3, porcentaje: 100 },
          }),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const onCerrado = vi.fn();
    renderWithQueryClient(
      <LoteFiscalProgreso loteId={7} puedeCancelar onCerrado={onCerrado} intervaloMs={20} />,
    );

    await waitFor(() => expect(screen.getByTestId("lote-estado")).toHaveTextContent("Finalizado"));
    expect(fetchMock).toHaveBeenCalledWith("/api/facturacion/lotes/7");
    expect(onCerrado).toHaveBeenCalledTimes(1);
    expect(onCerrado.mock.calls[0][0].lote.estadoGeneral).toBe("FINALIZADO");

    // Cerrado: ya no consulta más
    const llamadas = fetchMock.mock.calls.length;
    await new Promise((r) => setTimeout(r, 120));
    expect(fetchMock.mock.calls.length).toBe(llamadas);
    expect(onCerrado).toHaveBeenCalledTimes(1);
  });

  it("lista los ítems excluidos u omitidos con su motivo", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        respuesta(
          lote({
            estadoGeneral: "FINALIZADO",
            progreso: { pendientes: 0 },
            items: [
              { comprobanteId: 1, numero: 25, tipoComprobante: 2, orden: 0, estado: "AUTORIZADO", motivo: null },
              {
                comprobanteId: 2,
                numero: 26,
                tipoComprobante: 2,
                orden: 1,
                estado: "OMITIDO",
                motivo: "Por verificar: verificalo en ARCA antes de volver a autorizarlo",
              },
            ],
          }),
        ),
      ),
    );
    renderWithQueryClient(<LoteFiscalProgreso loteId={7} puedeCancelar intervaloMs={20} />);

    const filas = await screen.findAllByTestId("lote-item-motivo");
    expect(filas).toHaveLength(1);
    expect(within(filas[0]).getByText("Comprobante #00000026")).toBeInTheDocument();
    expect(within(filas[0]).getByText(/Por verificar: verificalo en ARCA/)).toBeInTheDocument();
    expect(within(filas[0]).getByText("Omitido")).toBeInTheDocument();
  });

  it("serie aguardando verificación: muestra el aviso claro", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        respuesta(
          lote({
            estadoGeneral: "FINALIZADO",
            progreso: { pendientes: 0 },
            items: [
              {
                comprobanteId: 2,
                numero: 26,
                tipoComprobante: 2,
                orden: 1,
                estado: "OMITIDO",
                motivo: "Serie aguardando verificación de un intento previo",
              },
            ],
          }),
        ),
      ),
    );
    renderWithQueryClient(<LoteFiscalProgreso loteId={7} puedeCancelar intervaloMs={20} />);

    const alerta = await screen.findByRole("alert");
    expect(within(alerta).getByText("Serie aguardando verificación")).toBeInTheDocument();
  });

  it("avisa cuántos comprobantes seleccionados no se encontraron y no entraron al lote", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(respuesta(lote({ estadoGeneral: "FINALIZADO", progreso: { pendientes: 0 } }))),
    );
    const creado: LoteFiscalCreado = {
      loteId: 7,
      estadoGeneral: "PENDIENTE",
      resumen: { total: 4, elegibles: 3, excluidos: 1, noEncontrados: 1 },
      excluidos: [{ comprobanteId: 9, motivo: "Ya está autorizado en ARCA" }],
      noEncontrados: [88],
    };
    renderWithQueryClient(
      <LoteFiscalProgreso loteId={7} creado={creado} puedeCancelar intervaloMs={20} />,
    );
    expect(screen.getByTestId("lote-cargando")).toBeInTheDocument();
    expect(await screen.findByText(/1 comprobante\(s\) seleccionado\(s\) no se encontraron/)).toBeInTheDocument();
  });

  it("cancelar llama al PATCH, actualiza el progreso y avisa cuántos ítems se cancelaron", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        return respuesta(
          lote({
            estadoGeneral: "CANCELADO",
            progreso: { cancelados: 2, pendientes: 0, porcentaje: 100 },
            canceladas: 2,
          }),
        );
      }
      return respuesta(lote({ estadoGeneral: "PROCESANDO" }));
    });
    vi.stubGlobal("fetch", fetchMock);
    renderWithQueryClient(<LoteFiscalProgreso loteId={7} puedeCancelar intervaloMs={20} />);

    await user.click(await screen.findByRole("button", { name: /Cancelar lote/ }));

    await waitFor(() => expect(screen.getByTestId("lote-estado")).toHaveTextContent("Cancelado"));
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH")!;
    expect(patch[0]).toBe("/api/facturacion/lotes/7");
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ accion: "cancelar" });
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Lote cancelado", description: expect.stringContaining("2 comprobante(s)") }),
    );
    // Cerrado: el botón desaparece
    expect(screen.queryByRole("button", { name: /Cancelar lote/ })).toBeNull();
  });

  it("sin comprobantes:set no hay botón de cancelar", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respuesta(lote({}))));
    renderWithQueryClient(<LoteFiscalProgreso loteId={7} puedeCancelar={false} intervaloMs={20} />);
    await screen.findByTestId("lote-estado");
    expect(screen.queryByRole("button", { name: /Cancelar lote/ })).toBeNull();
  });

  it("si no hay pendientes el botón de cancelar queda deshabilitado", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(respuesta(lote({ progreso: { pendientes: 0 } }))),
    );
    renderWithQueryClient(<LoteFiscalProgreso loteId={7} puedeCancelar intervaloMs={20} />);
    await screen.findByTestId("lote-estado");
    expect(screen.getByRole("button", { name: /Cancelar lote/ })).toBeDisabled();
  });

  it("un error de la consulta ofrece reintentar", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(respuesta({ error: "Lote no encontrado" }, false))
      .mockResolvedValue(respuesta(lote({ estadoGeneral: "FINALIZADO", progreso: { pendientes: 0 } })));
    vi.stubGlobal("fetch", fetchMock);
    renderWithQueryClient(<LoteFiscalProgreso loteId={7} puedeCancelar intervaloMs={20} />);

    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo consultar el progreso del lote");
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByTestId("lote-estado")).toHaveTextContent("Finalizado");
  });
});
