/**
 * Tests del historial fiscal del comprobante (SPEC-FISC-003 T13).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});

import HistorialFiscal, { type HistorialFiscalRespuesta, type IntentoFiscal } from "./HistorialFiscal";

function intento(cambios: Partial<IntentoFiscal> = {}): IntentoFiscal {
  return {
    id: 1,
    intentoNumero: 1,
    tipoAccion: "SOLICITUD_INICIAL",
    esRegistroAccion: false,
    estadoIntento: "RESULTADO_INCIERTO",
    puntoVenta: 3,
    cbteTipo: 6,
    cbteNumero: 125,
    cbteFch: "2026-12-10",
    resultado: null,
    codigosError: null,
    mensaje: "Sin respuesta de ARCA (timeout)",
    evidencia: null,
    motivo: null,
    usuarioId: 7,
    procesoOrigen: "VENTA",
    loteId: null,
    creadoEn: "2026-12-10T15:00:00.000Z",
    eventos: [],
    ...cambios,
  };
}

function respuesta(
  estadoVisible: HistorialFiscalRespuesta["estadoVisible"],
  intentos: IntentoFiscal[],
): HistorialFiscalRespuesta {
  return { comprobanteId: 10, estadoVisible, intentos };
}

type Ruta = { ok: boolean; json: () => Promise<unknown> };

function renderHistorial(
  datos: Ruta,
  props: { puedeVerificar?: boolean } = {},
  verificar?: Ruta,
) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return verificar ?? { ok: true, json: async () => ({}) };
    return datos;
  });
  vi.stubGlobal("fetch", fetchMock);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HistorialFiscal comprobanteId={10} {...props} />
    </QueryClientProvider>,
  );
  return { fetchMock, queryClient };
}

const ok = (body: unknown): Ruta => ({ ok: true, json: async () => body });

describe("HistorialFiscal", () => {
  beforeEach(() => addToast.mockClear());
  afterEach(() => vi.unstubAllGlobals());

  it("muestra la carga mientras llega el historial", async () => {
    renderHistorial({ ok: true, json: () => new Promise(() => {}) });
    expect(await screen.findByTestId("historial-cargando")).toBeInTheDocument();
  });

  it("sin intentos muestra el estado vacío", async () => {
    renderHistorial(ok(respuesta("No", [])));
    expect(await screen.findByText(/Todavía no hay intentos fiscales/)).toBeInTheDocument();
  });

  it("si falla la carga muestra el error y deja reintentar", async () => {
    const { fetchMock } = renderHistorial({
      ok: false,
      json: async () => ({ error: "boom" }),
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo cargar el historial fiscal");
    await userEvent.click(screen.getByRole("button", { name: /Reintentar/ }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(1));
  });

  it("dice quién actuó: nombre, id si no llega el nombre, o proceso automático", async () => {
    renderHistorial(
      ok(
        respuesta("Por verificar", [
          intento({ usuario: "ana.caja" }),
          intento({ id: 2, intentoNumero: 2, usuarioId: 8 }),
          intento({ id: 3, intentoNumero: 3, usuarioId: null, usuario: null }),
        ]),
      ),
    );
    expect(await screen.findByText("ana.caja")).toBeInTheDocument();
    expect(screen.getByText("Usuario #8")).toBeInTheDocument();
    expect(screen.getByText("Proceso automático")).toBeInTheDocument();
  });

  it("lista los intentos con número, acción, estado, fecha, usuario y mensaje", async () => {
    renderHistorial(
      ok(
        respuesta("Por verificar", [
          intento(),
          intento({
            id: 2,
            intentoNumero: 2,
            tipoAccion: "REPROCESO",
            estadoIntento: "RECHAZO_ARCA_CONFIRMADO",
            mensaje: "CUIT inválido",
            usuarioId: null,
          }),
        ]),
      ),
    );

    const filas = await screen.findAllByTestId("intento-fiscal");
    expect(filas).toHaveLength(2);
    expect(within(filas[0]).getByText("#1")).toBeInTheDocument();
    expect(within(filas[0]).getByText("Solicitud inicial")).toBeInTheDocument();
    expect(within(filas[0]).getByText("Por verificar")).toBeInTheDocument();
    expect(within(filas[0]).getByText("Usuario #7")).toBeInTheDocument();
    expect(within(filas[0]).getByText("Sin respuesta de ARCA (timeout)")).toBeInTheDocument();
    expect(within(filas[0]).getByText(/0003-00000125/)).toBeInTheDocument();
    expect(within(filas[0]).getByText(/10\/12\/2026/)).toBeInTheDocument();
    expect(within(filas[1]).getByText("Reproceso")).toBeInTheDocument();
    expect(within(filas[1]).getByText("Rechazado por ARCA")).toBeInTheDocument();
    expect(within(filas[1]).queryByText(/Usuario #/)).not.toBeInTheDocument();
  });

  it("un registro de acción se muestra como acción realizada, nunca como error de validación", async () => {
    renderHistorial(
      ok(
        respuesta("Sí", [
          intento({
            id: 3,
            intentoNumero: 3,
            tipoAccion: "RESOLUCION_SUPERVISADA",
            esRegistroAccion: true,
            estadoIntento: null,
            motivo: "Verificado con el contador",
            mensaje: "Derivado a soporte",
          }),
          intento({
            id: 4,
            intentoNumero: 4,
            tipoAccion: "RECUPERACION",
            esRegistroAccion: true,
            // Aunque llegara el estado técnico, la UI se guía por el registro de acción
            estadoIntento: "ERROR_PREVALIDACION",
          }),
        ]),
      ),
    );

    const filas = await screen.findAllByTestId("intento-fiscal");
    expect(within(filas[0]).getByText("Resolución supervisada")).toBeInTheDocument();
    expect(within(filas[0]).getByText("Acción realizada")).toBeInTheDocument();
    expect(within(filas[0]).getByText(/Verificado con el contador/)).toBeInTheDocument();
    expect(within(filas[1]).getByText("Recuperación de autorización")).toBeInTheDocument();
    expect(within(filas[1]).getByText("Acción realizada")).toBeInTheDocument();
    expect(screen.queryByText(/Error de validación previa/)).not.toBeInTheDocument();
  });

  it("los eventos están plegados y se despliegan a pedido", async () => {
    renderHistorial(
      ok(
        respuesta("Por verificar", [
          intento({
            eventos: [
              {
                id: 9,
                tipo: "VERIFICACION",
                resultado: "NO_FIGURA",
                mensaje: "ARCA no tiene ese número",
                evidencia: null,
                usuarioId: 7,
                creadoEn: "2026-12-10T16:00:00.000Z",
              },
            ],
          }),
        ]),
      ),
    );

    await screen.findByTestId("intento-fiscal");
    expect(screen.queryByTestId("evento-fiscal")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Ver detalle \(1 eventos\)/ }));
    const evento = await screen.findByTestId("evento-fiscal");
    expect(within(evento).getByText("Verificación en ARCA")).toBeInTheDocument();
    expect(within(evento).getByText("ARCA no tiene ese número")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Ocultar detalle/ }));
    expect(screen.queryByTestId("evento-fiscal")).not.toBeInTheDocument();
  });

  describe("Verificar en ARCA", () => {
    it("aparece con permiso y un estado verificable, y manda el POST", async () => {
      const { fetchMock, queryClient } = renderHistorial(
        ok(respuesta("Por verificar", [intento()])),
        { puedeVerificar: true },
        ok({ estadoObservado: "NO_FIGURA", mensaje: "ARCA no tiene ese número todavía" }),
      );
      const invalidar = vi.spyOn(queryClient, "invalidateQueries");

      await userEvent.click(await screen.findByRole("button", { name: /Verificar en ARCA/ }));

      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/facturacion/electronica/10/verificar",
          { method: "POST" },
        ),
      );
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            description: "ARCA no tiene ese número todavía",
            color: "warning",
          }),
        ),
      );
      expect(invalidar).toHaveBeenCalledWith({ queryKey: ["historial-fiscal", 10] });
    });

    it("no aparece sin permiso", async () => {
      renderHistorial(ok(respuesta("Por verificar", [intento()])), { puedeVerificar: false });
      await screen.findByTestId("intento-fiscal");
      expect(screen.queryByRole("button", { name: /Verificar en ARCA/ })).not.toBeInTheDocument();
    });

    it("no aparece si el estado no es Por verificar ni Inconsistente", async () => {
      renderHistorial(ok(respuesta("Sí", [intento()])), { puedeVerificar: true });
      await screen.findByTestId("intento-fiscal");
      expect(screen.queryByRole("button", { name: /Verificar en ARCA/ })).not.toBeInTheDocument();
    });
  });
});

describe("decisión y fechas (SPEC-FISC-005)", () => {
  const con = (estado: HistorialFiscalRespuesta["estadoVisible"], extra: Partial<HistorialFiscalRespuesta>) =>
    renderHistorial({ ok: true, json: async () => ({ ...respuesta(estado, []), ...extra }) });

  it("postergada: quién, la fecha original y el aviso de fecha", async () => {
    con("No", {
      avisoFecha: "ARCA acepta esta fecha hasta el 15/12.",
      decision: { decision: "DELEGAR", usuarioId: 7, usuario: "ana", fechaComprobante: "2026-12-10", creadoEn: "2026-12-10T15:00:00.000Z" },
    });
    expect(await screen.findByText(/Se dejó para autorizar después: ana/)).toHaveTextContent("10/12/2026");
    expect(screen.getByText(/hasta el 15\/12/)).toBeInTheDocument();
  });

  it("recuperada sin fecha de ARCA: 'Sin dato', y la recuperación aparte", async () => {
    con("Sí", { fechaAutorizacionArca: null, fechaRegistroRecuperacionArca: "2026-12-10T15:00:00.000Z" });
    expect(await screen.findByText(/Autorizada por ARCA: Sin dato/)).toBeInTheDocument();
    expect(screen.getByText(/Recuperada en PuntoX: 10\/12\/2026/)).toBeInTheDocument();
  });

  it("sin decisión ni fechas no agrega nada", async () => {
    con("No", { decision: null, avisoFecha: null });
    await screen.findByText(/Todavía no hay intentos/);
    expect(screen.queryByText(/autorizar después|Autorizada por ARCA/)).toBeNull();
  });
});
