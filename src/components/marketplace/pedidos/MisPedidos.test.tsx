/**
 * "Mis pedidos" de la tienda: filas, filtros por estado y proveedor, y repetir (SPEC-PROV-005, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import MisPedidos from "./MisPedidos";
import { useCarritoB2BStore } from "@/store/useCarritoB2BStore";
import { renderConQuery, respuestaError, respuestaJson, simularApi } from "../test-utils";
import { pedidoFila } from "../fixtures-pedidos";

const { addToast, push, sesion } = vi.hoisted(() => ({
  addToast: vi.fn(),
  push: vi.fn(),
  sesion: { user: { Id: 7 }, tenant: { Id: 1 }, roles: [], permissions: ["marketplace:set"] },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

// Tabla de prueba: una fila por pedido y una tarjeta por pedido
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
      {props.data.map((item: any) => (
        <div key={item.Id} data-testid={`fila-${item.Id}`}>
          {props.columns.map((c: any) => (
            <div key={c.uid} data-testid={`celda-${item.Id}-${c.uid}`}>
              {props.renderCell(item, c.uid)}
            </div>
          ))}
          <button onClick={() => props.onRowClick?.(item)}>{`abrir-${item.Id}`}</button>
        </div>
      ))}
      <button onClick={() => props.onPageChange(2)}>página 2</button>
    </div>
  ),
}));

const lista = (data: unknown[], extra: Record<string, unknown> = {}) => ({
  data,
  pagination: { total: data.length, page: 1, limit: 10, totalPages: 1 },
  ...extra,
});

const rutaPedidos = (cuerpo: unknown) => (url: string, init?: RequestInit) =>
  url.startsWith("/api/marketplace/pedidos?") && !init?.method ? respuestaJson(cuerpo) : undefined;

const VINCULOS = {
  data: [
    {
      id: 1,
      estado: "APROBADO",
      proveedor: { tenantId: 100, razonSocial: "Norte S.R.L.", nombreFantasia: "Distribuidora Norte" },
    },
    {
      id: 2,
      estado: "APROBADO",
      proveedor: { tenantId: 200, razonSocial: "Sur S.A.", nombreFantasia: null },
    },
  ],
};
const rutaVinculos = (url: string) =>
  url.startsWith("/api/marketplace/vinculos") ? respuestaJson(VINCULOS) : undefined;

const urlsDePedidos = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls
    .map(([url]) => String(url))
    .filter((url) => url.startsWith("/api/marketplace/pedidos?"));

describe("MisPedidos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useCarritoB2BStore.setState({ porCuenta: {}, avisosRepetir: null });
  });

  it("muestra una fila por pedido con número, proveedor, estado, entrega y total", async () => {
    simularApi(
      rutaPedidos(
        lista([
          pedidoFila(1, { estado: "EN_REVISION", estadoTexto: "En revisión del proveedor" }),
          pedidoFila(2, { formaEntrega: "RETIRO", total: 1500.5 }),
        ]),
      ),
      rutaVinculos,
    );
    renderConQuery(<MisPedidos />);

    const fila1 = await screen.findByTestId("fila-1");
    expect(within(fila1).getByText("PED-000001")).toBeInTheDocument();
    expect(within(fila1).getByText("2 artículos")).toBeInTheDocument();
    expect(within(fila1).getByText("Distribuidora Norte")).toBeInTheDocument();
    expect(within(fila1).getByText("En revisión del proveedor")).toBeInTheDocument();
    expect(within(fila1).getByText("Reparto")).toBeInTheDocument();
    expect(within(fila1).getByText("$28.800")).toBeInTheDocument();

    const fila2 = screen.getByTestId("fila-2");
    expect(within(fila2).getByText("Retiro en el local")).toBeInTheDocument();
    expect(within(fila2).getByText("$1.500,50")).toBeInTheDocument();
  });

  it("muestra la fecha estimada de entrega o de retiro junto a la forma de entrega (SPEC-PROV-007)", async () => {
    simularApi(
      rutaPedidos(
        lista([
          pedidoFila(1, {
            entrega: { fecha: "2026-12-11", zonaId: 4, zonaNombre: "Centro", texto: "Entrega estimada: viernes 11/12" },
          }),
          pedidoFila(2, {
            formaEntrega: "RETIRO",
            entrega: { fecha: "2026-12-15", zonaId: null, zonaNombre: null, texto: "Para retirar desde el martes 15/12" },
          }),
          pedidoFila(3),
        ]),
      ),
      rutaVinculos,
    );
    renderConQuery(<MisPedidos />);

    expect(await screen.findByTestId("fecha-entrega-1")).toHaveTextContent("Entrega estimada: viernes 11/12");
    expect(within(screen.getByTestId("fila-1")).getByText("Reparto")).toBeInTheDocument();
    expect(screen.getByTestId("fecha-entrega-2")).toHaveTextContent("Para retirar desde el martes 15/12");
    // Sin fecha (sin zonas) no se muestra nada
    expect(screen.queryByTestId("fecha-entrega-3")).toBeNull();
  });

  it("un pedido rechazado muestra el motivo y uno con artículos a reponer lo avisa", async () => {
    simularApi(
      rutaPedidos(
        lista([
          pedidoFila(1, {
            estado: "RECHAZADO",
            estadoTexto: "Rechazado",
            motivoRechazo: "Sin cobertura en tu zona",
          }),
          pedidoFila(2, { hayAReponer: true }),
        ]),
      ),
      rutaVinculos,
    );
    renderConQuery(<MisPedidos />);
    expect(await screen.findByText("Rechazado: Sin cobertura en tu zona")).toBeInTheDocument();
    expect(screen.getByText("Con artículos a reponer")).toBeInTheDocument();
  });

  it("un pedido facturado muestra el chip 'Facturado' y se puede filtrar por ese estado", async () => {
    const fetchMock = simularApi(
      rutaPedidos(lista([pedidoFila(1, { estado: "FACTURADO", estadoTexto: "Facturado" })])),
      rutaVinculos,
    );
    renderConQuery(<MisPedidos />);
    const fila = await screen.findByTestId("fila-1");
    expect(within(fila).getByText("Facturado")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /filtrar por estado/i }));
    fireEvent.click(await screen.findByRole("option", { name: "Facturado" }));
    await waitFor(() =>
      expect(urlsDePedidos(fetchMock).some((u) => u.includes("estado=FACTURADO") && u.includes("page=1"))).toBe(
        true,
      ),
    );
  });

  it.each([
    ["EN_REPARTO", "En reparto"],
    ["ENTREGADO", "Entregado"],
    ["ENTREGADO_PARCIAL", "Entregado parcial"],
    ["NO_ENTREGADO", "No entregado"],
    ["ANULADO", "Anulado"],
  ])("un pedido %s muestra su chip y se puede filtrar por ese estado (SPEC-PROV-008)", async (estado, texto) => {
    const fetchMock = simularApi(
      rutaPedidos(lista([pedidoFila(1, { estado: estado as never, estadoTexto: texto })])),
      rutaVinculos,
    );
    renderConQuery(<MisPedidos />);
    expect(within(await screen.findByTestId("fila-1")).getByText(texto)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /filtrar por estado/i }));
    fireEvent.click(await screen.findByRole("option", { name: texto }));
    await waitFor(() =>
      expect(urlsDePedidos(fetchMock).some((u) => u.includes(`estado=${estado}`) && u.includes("page=1"))).toBe(true),
    );
  });

  it("marca 'Reserva vencida' solo en los pedidos que la tienen", async () => {
    simularApi(
      rutaPedidos(lista([pedidoFila(1, { reservaVencida: true }), pedidoFila(2)])),
      rutaVinculos,
    );
    renderConQuery(<MisPedidos />);
    expect(within(await screen.findByTestId("fila-1")).getByText("Reserva vencida")).toBeInTheDocument();
    expect(within(screen.getByTestId("fila-2")).queryByText("Reserva vencida")).toBeNull();
  });

  it("filtra por estado en el servidor y vuelve a la página 1", async () => {
    const fetchMock = simularApi(rutaPedidos(lista([pedidoFila(1)])), rutaVinculos);
    renderConQuery(<MisPedidos />);
    await screen.findByTestId("fila-1");
    expect(urlsDePedidos(fetchMock)[0]).not.toContain("estado=");

    fireEvent.click(screen.getByRole("button", { name: /filtrar por estado/i }));
    fireEvent.click(await screen.findByRole("option", { name: "Rechazado" }));
    await waitFor(() =>
      expect(urlsDePedidos(fetchMock).some((u) => u.includes("estado=RECHAZADO") && u.includes("page=1"))).toBe(
        true,
      ),
    );
  });

  it("filtra por proveedor con los proveedores vinculados", async () => {
    const fetchMock = simularApi(rutaPedidos(lista([pedidoFila(1)])), rutaVinculos);
    renderConQuery(<MisPedidos />);
    await screen.findByTestId("fila-1");

    fireEvent.click(screen.getByRole("button", { name: /filtrar por proveedor/i }));
    expect(await screen.findByRole("option", { name: "Sur S.A." })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "Distribuidora Norte" }));
    await waitFor(() =>
      expect(urlsDePedidos(fetchMock).some((u) => u.includes("proveedorId=100"))).toBe(true),
    );
  });

  it("cambiar de página lo pide al servidor", async () => {
    const fetchMock = simularApi(rutaPedidos(lista([pedidoFila(1)])), rutaVinculos);
    renderConQuery(<MisPedidos />);
    await screen.findByTestId("fila-1");
    fireEvent.click(screen.getByRole("button", { name: "página 2" }));
    await waitFor(() => expect(urlsDePedidos(fetchMock).some((u) => u.includes("page=2"))).toBe(true));
  });

  it("buscar filtra los pedidos de la página por número o proveedor", async () => {
    simularApi(
      rutaPedidos(
        lista([
          pedidoFila(1),
          pedidoFila(2, { proveedor: { id: 200, nombre: "Mayorista Sur" } }),
        ]),
      ),
      rutaVinculos,
    );
    renderConQuery(<MisPedidos />);
    await screen.findByTestId("fila-1");
    fireEvent.change(screen.getByLabelText("buscar"), { target: { value: "sur" } });
    expect(screen.queryByTestId("fila-1")).toBeNull();
    expect(screen.getByTestId("fila-2")).toBeInTheDocument();
  });

  it("tocar una fila abre el detalle y cada fila tiene 'Ver' y 'Repetir pedido'", async () => {
    simularApi(rutaPedidos(lista([pedidoFila(7)])), rutaVinculos);
    renderConQuery(<MisPedidos />);
    const fila = await screen.findByTestId("fila-7");
    expect(within(fila).getByRole("button", { name: "Ver el pedido PED-000007" })).toHaveAttribute(
      "href",
      "/compras/marketplace/pedidos/7",
    );
    expect(within(fila).getByRole("button", { name: "Repetir el pedido PED-000007" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "abrir-7" }));
    expect(push).toHaveBeenCalledWith("/compras/marketplace/pedidos/7");
  });

  it("sin pedidos explica cómo hacer el primero", async () => {
    simularApi(rutaPedidos(lista([])), rutaVinculos);
    renderConQuery(<MisPedidos />);
    expect(await screen.findByText(/todavía no hiciste pedidos/i)).toBeInTheDocument();
  });

  it("si falla la carga muestra el mensaje", async () => {
    simularApi(
      (url, init) =>
        url.startsWith("/api/marketplace/pedidos?") && !init?.method
          ? respuestaError(500, "No se pudieron cargar tus pedidos")
          : undefined,
      rutaVinculos,
    );
    renderConQuery(<MisPedidos />);
    expect(await screen.findByText("No se pudieron cargar tus pedidos")).toBeInTheDocument();
  });

  describe("recepción (SPEC-PROV-009, D10, D12)", () => {
    const entregado = (id: number, extra: Record<string, unknown> = {}) =>
      pedidoFila(id, { estado: "ENTREGADO", estadoTexto: "Entregado", recepcionConfirmada: false, ...extra });

    it("marca 'Sin confirmar' el pedido entregado sin recepción", async () => {
      simularApi(rutaPedidos(lista([entregado(1)], { sinConfirmar: 1 })), rutaVinculos);
      renderConQuery(<MisPedidos />);

      const fila = await screen.findByTestId("fila-1");
      expect(within(fila).getByTestId("sin-confirmar-1")).toHaveTextContent("Sin confirmar");
    });

    it("también marca el entregado parcial sin confirmar", async () => {
      simularApi(
        rutaPedidos(
          lista([entregado(1, { estado: "ENTREGADO_PARCIAL", estadoTexto: "Entregado parcial" })]),
        ),
        rutaVinculos,
      );
      renderConQuery(<MisPedidos />);

      expect(await screen.findByTestId("sin-confirmar-1")).toBeInTheDocument();
    });

    it("no marca el pedido con la recepción confirmada ni el que todavía no se entregó", async () => {
      simularApi(
        rutaPedidos(
          lista([
            entregado(1, { recepcionConfirmada: true }),
            pedidoFila(2, { estado: "EN_REPARTO", estadoTexto: "En reparto", recepcionConfirmada: false }),
            pedidoFila(3, { estado: "PENDIENTE" }),
          ]),
        ),
        rutaVinculos,
      );
      renderConQuery(<MisPedidos />);

      await screen.findByTestId("fila-1");
      expect(screen.queryByTestId("sin-confirmar-1")).toBeNull();
      expect(screen.queryByTestId("sin-confirmar-2")).toBeNull();
      expect(screen.queryByTestId("sin-confirmar-3")).toBeNull();
    });

    it("muestra el estado de la diferencia: informada, aceptada con NC o rechazada", async () => {
      simularApi(
        rutaPedidos(
          lista([
            entregado(1, { recepcionConfirmada: true, estadoDiferencia: "INFORMADA" }),
            entregado(2, { recepcionConfirmada: true, estadoDiferencia: "ACEPTADA" }),
            entregado(3, { recepcionConfirmada: true, estadoDiferencia: "RECHAZADA" }),
            entregado(4, { recepcionConfirmada: true, estadoDiferencia: null }),
          ]),
        ),
        rutaVinculos,
      );
      renderConQuery(<MisPedidos />);

      expect(await screen.findByTestId("diferencia-1")).toHaveTextContent("Diferencia informada");
      expect(screen.getByTestId("diferencia-2")).toHaveTextContent("Aceptada con NC");
      expect(screen.getByTestId("diferencia-3")).toHaveTextContent("Rechazada");
      expect(screen.queryByTestId("diferencia-4")).toBeNull();
    });
  });
});
