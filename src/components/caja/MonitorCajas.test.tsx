/**
 * MonitorCajas (SPEC-CAJA-002 T13): tabla y tarjetas, estado, ver, cierre excepcional.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import MonitorCajas from "./MonitorCajas";
import {
  useCajasAbiertas,
  useCierreExcepcionalCaja,
  useDetalleCajaParaCierre,
} from "@/hooks/useSupervisionCaja";
import { cajaAbierta, resumenLedger } from "@/test/cajaFixtures";

const { push, addToast } = vi.hoisted(() => ({ push: vi.fn(), addToast: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("@/store/useUserStore", () => ({
  useUserStore: () => ({
    branches: [
      { Id: "1", Nombre: "Central" },
      { Id: "2", Nombre: "Norte" },
    ],
  }),
}));
vi.mock("@/hooks/useSupervisionCaja", () => ({
  useCajasAbiertas: vi.fn(),
  useCierreExcepcionalCaja: vi.fn(),
  useDetalleCajaParaCierre: vi.fn(),
}));

// Tabla de prueba: una fila por caja y una tarjeta por caja (el componente decide el contenido).
vi.mock("@/components/shared/GenericTable", () => ({
  default: (props: any) => (
    <div data-testid="generic-table">
      <input
        aria-label="buscar"
        value={props.search}
        onChange={(e) => props.onSearchChange(e.target.value)}
      />
      <p>{props.emptyText}</p>
      {props.extraRightContent}
      <output data-testid="pagination-meta">{JSON.stringify(props.paginationMeta)}</output>
      <output data-testid="view-mode">{props.viewMode}</output>
      {props.data.map((item: any) => (
        <div key={item.Id} data-testid={`fila-${item.Id}`}>
          {props.columns.map((c: any) => (
            <div key={c.uid} data-testid={`celda-${item.Id}-${c.uid}`}>
              {props.renderCell(item, c.uid)}
            </div>
          ))}
          {props.renderCards(item)}
        </div>
      ))}
    </div>
  ),
  Column: {},
}));

const caja = (extra: Record<string, unknown> = {}) => ({
  id: 11,
  sucursalId: 1,
  sucursalNombre: "Central",
  titular: { id: 5, nombre: "Ana López" },
  modalidad: "POR_USUARIO",
  fechaApertura: "2026-12-10T12:00:00.000Z",
  ultimaActividad: "2026-12-10T15:30:00.000Z",
  estado: "ACTIVA",
  fondoInicial: 1000,
  entradasEfectivo: 5500,
  salidasEfectivo: 500,
  efectivoEsperado: 6000,
  totalesPorMedio: [],
  cuentaCorriente: { creditoOtorgado: 0, creditoRecibido: 0, cantidad: 0 },
  integro: true,
  inconsistencias: 0,
  ...extra,
});

function monitor(cajas: any[], cierreExcepcional = true, extra: Record<string, unknown> = {}) {
  vi.mocked(useCajasAbiertas).mockReturnValue({
    data: { data: cajas, total: cajas.length, permisos: { cierreExcepcional } },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
    ...extra,
  } as any);
}

describe("MonitorCajas", () => {
  const mutateAsync = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mutateAsync.mockResolvedValue({});
    vi.mocked(useCierreExcepcionalCaja).mockReturnValue({
      mutateAsync,
      isPending: false,
    } as any);
    vi.mocked(useDetalleCajaParaCierre).mockReturnValue({
      data: {
        caja: cajaAbierta({ Id: 11, MontoInicial: "1000.00" as any }),
        resumenFinanciero: resumenLedger(),
      },
      isLoading: false,
      isError: false,
      error: null,
    } as any);
  });

  it("lista cada caja con su responsable, sucursal, importes y estado", () => {
    monitor([caja(), caja({ id: 12, titular: { id: 6, nombre: "Luis Gómez" }, estado: "SUSPENDIDA" })]);
    render(<MonitorCajas />);

    const fila = within(screen.getByTestId("fila-11"));
    expect(fila.getAllByText("Ana López").length).toBeGreaterThan(0);
    expect(within(screen.getByTestId("celda-11-sucursal")).getByText("Central")).toBeInTheDocument();
    expect(screen.getByTestId("celda-11-efectivoEsperado")).toHaveTextContent("$6.000,00");
    expect(screen.getByTestId("celda-11-fondoInicial")).toHaveTextContent("$1.000,00");
    expect(screen.getByTestId("celda-11-titular")).toHaveTextContent("Caja por usuario");
    expect(screen.getByTestId("celda-11-estado")).toHaveTextContent("Activa");
    expect(screen.getByTestId("celda-12-estado")).toHaveTextContent("Suspendida");
  });

  it("muestra una tarjeta por caja con el estado y el efectivo esperado", () => {
    monitor([caja({ estado: "SUSPENDIDA" })]);
    render(<MonitorCajas />);

    const tarjeta = within(screen.getByTestId("tarjeta-caja-11"));
    expect(tarjeta.getByText("Ana López")).toBeInTheDocument();
    expect(tarjeta.getByText("Suspendida")).toBeInTheDocument();
    expect(tarjeta.getByText("$6.000,00")).toBeInTheDocument();
    expect(tarjeta.getByRole("button", { name: /ver la caja de ana lópez/i })).toBeInTheDocument();
  });

  it("'Ver' abre el detalle de sólo lectura de esa caja", async () => {
    monitor([caja()]);
    render(<MonitorCajas />);

    const celda = within(screen.getByTestId("celda-11-acciones"));
    await userEvent.setup().click(celda.getByRole("button", { name: /ver la caja de ana lópez/i }));

    expect(push).toHaveBeenCalledWith("/caja/historial/11");
  });

  it("sin permiso de cierre excepcional no ofrece el botón", () => {
    monitor([caja()], false);
    render(<MonitorCajas />);

    expect(screen.queryByRole("button", { name: /cierre excepcional/i })).toBeNull();
    expect(screen.getAllByRole("button", { name: /ver la caja/i }).length).toBeGreaterThan(0);
  });

  it("no ofrece ninguna acción de operación (vender, cobrar, gastar, abrir)", () => {
    monitor([caja()]);
    render(<MonitorCajas />);

    expect(screen.queryByRole("button", { name: /vender|cobrar|gasto|abrir|retiro|transferir/i })).toBeNull();
  });

  it("cierre excepcional: reutiliza el modal con el motivo y cierra por cajaId y sucursal de esa caja", async () => {
    const user = userEvent.setup();
    monitor([caja({ sucursalId: 2, sucursalNombre: "Norte" })]);
    render(<MonitorCajas />);

    await user.click(
      within(screen.getByTestId("celda-11-acciones")).getByRole("button", {
        name: /cierre excepcional de la caja de ana lópez/i,
      }),
    );

    // Pide el detalle de ESA caja y de su sucursal, no el de la sucursal del selector
    expect(useDetalleCajaParaCierre).toHaveBeenCalledWith(11, 2);
    expect(screen.getByRole("note")).toHaveTextContent("Vas a cerrar la caja de Ana López como supervisión");
    // La supervisión no imprime desde acá
    expect(screen.queryByRole("button", { name: /imprimir reporte/i })).toBeNull();

    await user.type(screen.getByLabelText("Efectivo contado en la caja"), "6000");
    await user.type(screen.getByLabelText(/Motivo del cierre excepcional/i), "Se fue sin cerrar");
    await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync).toHaveBeenCalledWith({
      cajaId: 11,
      sucursalId: 2,
      montoCierre: 6000,
      motivoDiferencia: undefined,
      motivoCierreExcepcional: "Se fue sin cerrar",
    });
    await waitFor(() => expect(addToast).toHaveBeenCalled());
    // Cerró el modal
    await waitFor(() => expect(screen.queryByLabelText("Efectivo contado en la caja")).toBeNull());
  });

  it("cierre excepcional sin motivo no manda el cierre", async () => {
    const user = userEvent.setup();
    monitor([caja()]);
    render(<MonitorCajas />);

    await user.click(
      within(screen.getByTestId("celda-11-acciones")).getByRole("button", {
        name: /cierre excepcional/i,
      }),
    );
    await user.type(screen.getByLabelText("Efectivo contado en la caja"), "6000");
    await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));

    expect(mutateAsync).not.toHaveBeenCalled();
    expect(await screen.findByText("El cierre excepcional requiere un motivo")).toBeInTheDocument();
  });

  it("si el servidor rechaza el cierre (409), el error queda en el modal y no se cierra", async () => {
    const user = userEvent.setup();
    mutateAsync.mockRejectedValueOnce(new Error("La caja indicada no es una caja abierta de esta sucursal"));
    monitor([caja()]);
    render(<MonitorCajas />);

    await user.click(
      within(screen.getByTestId("celda-11-acciones")).getByRole("button", {
        name: /cierre excepcional/i,
      }),
    );
    await user.type(screen.getByLabelText("Efectivo contado en la caja"), "6000");
    await user.type(screen.getByLabelText(/Motivo del cierre excepcional/i), "Motivo");
    await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));

    expect(await screen.findByText(/no es una caja abierta de esta sucursal/)).toBeInTheDocument();
    expect(addToast).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Efectivo contado en la caja")).toBeInTheDocument();
  });

  it("mientras llega el detalle muestra un aviso de carga y no el modal de cierre", async () => {
    vi.mocked(useDetalleCajaParaCierre).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      error: null,
    } as any);
    monitor([caja()]);
    render(<MonitorCajas />);

    await userEvent
      .setup()
      .click(
        within(screen.getByTestId("celda-11-acciones")).getByRole("button", {
          name: /cierre excepcional/i,
        }),
      );

    expect(await screen.findByText(/Cargando el resumen de la caja/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Efectivo contado en la caja")).toBeNull();
  });

  it("si falla el detalle muestra el error del servidor", async () => {
    vi.mocked(useDetalleCajaParaCierre).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error("No tenés acceso a esta caja"),
    } as any);
    monitor([caja()]);
    render(<MonitorCajas />);

    await userEvent
      .setup()
      .click(
        within(screen.getByTestId("celda-11-acciones")).getByRole("button", {
          name: /cierre excepcional/i,
        }),
      );

    expect(await screen.findByText("No tenés acceso a esta caja")).toBeInTheDocument();
  });

  it("la búsqueda filtra por responsable o sucursal y reinicia la página", async () => {
    monitor([caja(), caja({ id: 12, titular: { id: 6, nombre: "Luis Gómez" }, sucursalNombre: "Norte" })]);
    render(<MonitorCajas />);
    expect(screen.getByTestId("fila-11")).toBeInTheDocument();
    expect(screen.getByTestId("fila-12")).toBeInTheDocument();

    await userEvent.setup().type(screen.getByLabelText("buscar"), "luis");

    expect(screen.queryByTestId("fila-11")).toBeNull();
    expect(screen.getByTestId("fila-12")).toBeInTheDocument();
    expect(JSON.parse(screen.getByTestId("pagination-meta").textContent!)).toMatchObject({
      total: 1,
      page: 1,
    });
  });

  it("sin cajas abiertas muestra el texto vacío", () => {
    monitor([]);
    render(<MonitorCajas />);
    expect(screen.getByText(/No hay cajas abiertas/)).toBeInTheDocument();
  });

  it("muestra el error del servidor (por ejemplo, sin permiso de supervisión)", () => {
    vi.mocked(useCajasAbiertas).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error("No tenés permiso para supervisar las cajas"),
      refetch: vi.fn(),
      isFetching: false,
    } as any);
    render(<MonitorCajas />);

    expect(screen.getByRole("alert")).toHaveTextContent("No tenés permiso para supervisar las cajas");
  });

  it("en pantallas chicas arranca en tarjetas", async () => {
    const original = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    monitor([caja()]);
    render(<MonitorCajas />);

    await waitFor(() => expect(screen.getByTestId("view-mode")).toHaveTextContent("cards"));
    Object.defineProperty(window, "innerWidth", { configurable: true, value: original });
  });
});
