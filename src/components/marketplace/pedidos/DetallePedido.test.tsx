/**
 * Detalle de un pedido de la tienda: estado, reservado, a reponer, línea de tiempo,
 * cancelar y entrega (SPEC-PROV-005, §5.4, D9, D17, D19).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import DetallePedido from "./DetallePedido";
import { useCarritoB2BStore } from "@/store/useCarritoB2BStore";
import { llamadas, renderConQuery, respuestaError, respuestaJson, simularApi } from "../test-utils";
import { pedidoDetalle } from "../fixtures-pedidos";

const { addToast, push, sesion } = vi.hoisted(() => ({
  addToast: vi.fn(),
  push: vi.fn(),
  sesion: {
    user: { Id: 7 },
    tenant: { Id: 1 },
    roles: [] as Array<{ Tipo: string }>,
    permissions: ["marketplace:set"] as string[],
  },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

const rutaDetalle = (cuerpo: unknown, status = 200) => (url: string, init?: RequestInit) =>
  url.startsWith("/api/marketplace/pedidos?Id=") && !init?.method
    ? respuestaJson(cuerpo, status)
    : undefined;

describe("DetallePedido", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sesion.permissions = ["marketplace:set"];
    sesion.roles = [];
    useCarritoB2BStore.setState({ porCuenta: {}, avisosRepetir: null });
  });

  it("muestra el número, el proveedor, el estado y el total", async () => {
    simularApi(rutaDetalle(pedidoDetalle(5)));
    renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByRole("heading", { name: "PED-000005" })).toBeInTheDocument();
    expect(screen.getByText(/Distribuidora Norte ·/)).toBeInTheDocument();
    expect(screen.getByText("Pendiente", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByTestId("total-pedido")).toHaveTextContent("$112.400");
    expect(screen.getByText("Cuenta corriente")).toBeInTheDocument();
  });

  it("en un pedido pendiente muestra lo pedido, lo reservado y lo que queda a reponer", async () => {
    simularApi(rutaDetalle(pedidoDetalle(5)));
    renderConQuery(<DetallePedido id={5} />);
    const coca = (await screen.findByText("Coca-Cola 500 ml")).closest("tr")!;
    const celdas = within(coca).getAllByRole("cell");
    expect(celdas[1]).toHaveTextContent("6"); // pedido
    expect(celdas[2]).toHaveTextContent("4"); // reservado
    expect(celdas[3]).toHaveTextContent("2"); // a reponer
    const sprite = screen.getByText("Sprite 500 ml").closest("tr")!;
    expect(within(sprite).getAllByRole("cell")[3]).toHaveTextContent("—");
    expect(screen.getByText(/hay artículos sin reserva/i)).toBeInTheDocument();
  });

  it("un pedido en revisión no tiene nada reservado y lo explica", async () => {
    simularApi(
      rutaDetalle(
        pedidoDetalle(5, {
          estado: "EN_REVISION",
          estadoTexto: "En revisión del proveedor",
          hayAReponer: false,
          renglones: pedidoDetalle(5).renglones.map((r) => ({ ...r, reservada: 0, aReponer: 0 })),
        }),
      ),
    );
    renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByText("En revisión del proveedor", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText(/tiene que revisar el pedido antes de aceptarlo/i)).toBeInTheDocument();
    const coca = screen.getByText("Coca-Cola 500 ml").closest("tr")!;
    expect(within(coca).getAllByRole("cell")[2]).toHaveTextContent("—");
  });

  it("un pedido rechazado muestra el motivo y no se puede cancelar", async () => {
    simularApi(
      rutaDetalle(
        pedidoDetalle(5, {
          estado: "RECHAZADO",
          estadoTexto: "Rechazado",
          motivoRechazo: "Sin cobertura en tu zona",
        }),
      ),
    );
    renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByText("Rechazado: Sin cobertura en tu zona")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cancelar pedido/i })).toBeNull();
    // Repetir sirve con el pedido en cualquier estado (Q11)
    expect(screen.getByRole("button", { name: "Repetir el pedido PED-000005" })).toBeInTheDocument();
  });

  it("un pedido cancelado no se puede volver a cancelar", async () => {
    simularApi(rutaDetalle(pedidoDetalle(5, { estado: "CANCELADO", estadoTexto: "Cancelado" })));
    renderConQuery(<DetallePedido id={5} />);
    await screen.findByRole("heading", { name: "PED-000005" });
    expect(screen.queryByRole("button", { name: /cancelar pedido/i })).toBeNull();
  });

  it("muestra la línea de tiempo con lo que ve la tienda", async () => {
    simularApi(rutaDetalle(pedidoDetalle(5)));
    renderConQuery(<DetallePedido id={5} />);
    const linea = await screen.findByTestId("linea-de-tiempo");
    const eventos = within(linea).getAllByRole("listitem");
    expect(eventos).toHaveLength(2);
    expect(eventos[0]).toHaveTextContent("Enviaste el pedido");
    expect(eventos[1]).toHaveTextContent("Distribuidora Norte aceptó el pedido");
  });

  it("muestra la entrega: reparto a la sucursal o retiro con la dirección (D17)", async () => {
    simularApi(rutaDetalle(pedidoDetalle(5)));
    const { unmount } = renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByTestId("entrega-pedido")).toHaveTextContent("Reparto a Casa Central, San Martín 100");
    unmount();

    simularApi(
      rutaDetalle(
        pedidoDetalle(6, {
          formaEntrega: "RETIRO",
          depositoRetiro: { id: 3, nombre: "Depósito Norte", direccion: "Belgrano 450" },
        }),
      ),
    );
    renderConQuery(<DetallePedido id={6} />);
    expect(await screen.findByTestId("entrega-pedido")).toHaveTextContent("Retiro en Depósito Norte, Belgrano 450");
  });

  it("cancelar pide confirmación y manda la cancelación", async () => {
    const fetchMock = simularApi(
      rutaDetalle(pedidoDetalle(5)),
      (url, init) =>
        url === "/api/marketplace/pedidos" && init?.method === "PATCH"
          ? respuestaJson({ pedido: { id: 5, estado: "CANCELADO" } })
          : undefined,
    );
    renderConQuery(<DetallePedido id={5} />);
    fireEvent.click(await screen.findByRole("button", { name: /^cancelar pedido$/i }));

    const modal = await screen.findByRole("dialog");
    expect(within(modal).getByText(/¿querés cancelar el pedido/i)).toBeInTheDocument();
    // Todavía no se mandó nada
    expect(llamadas(fetchMock, "PATCH")).toHaveLength(0);

    fireEvent.click(within(modal).getByRole("button", { name: /^cancelar pedido$/i }));
    await waitFor(() => expect(llamadas(fetchMock, "PATCH")).toHaveLength(1));
    expect(JSON.parse(String(llamadas(fetchMock, "PATCH")[0][1]?.body))).toEqual({
      id: 5,
      accion: "CANCELAR",
    });
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pedido cancelado" }));
  });

  it("'Volver' en la confirmación no cancela nada", async () => {
    const fetchMock = simularApi(rutaDetalle(pedidoDetalle(5)));
    renderConQuery(<DetallePedido id={5} />);
    fireEvent.click(await screen.findByRole("button", { name: /^cancelar pedido$/i }));
    const modal = await screen.findByRole("dialog");
    fireEvent.click(within(modal).getByRole("button", { name: "Volver" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(llamadas(fetchMock, "PATCH")).toHaveLength(0);
  });

  it("si el pedido cambió y ya no se puede cancelar (409) muestra el mensaje en el modal", async () => {
    simularApi(
      rutaDetalle(pedidoDetalle(5)),
      (url, init) =>
        url === "/api/marketplace/pedidos" && init?.method === "PATCH"
          ? respuestaError(409, "El pedido está rechazado: no se puede cancelar")
          : undefined,
    );
    renderConQuery(<DetallePedido id={5} />);
    fireEvent.click(await screen.findByRole("button", { name: /^cancelar pedido$/i }));
    const modal = await screen.findByRole("dialog");
    fireEvent.click(within(modal).getByRole("button", { name: /^cancelar pedido$/i }));
    expect(await within(modal).findByRole("alert")).toHaveTextContent(
      "El pedido está rechazado: no se puede cancelar",
    );
  });

  it("sin permiso para escribir no ofrece cancelar", async () => {
    sesion.permissions = [];
    simularApi(rutaDetalle(pedidoDetalle(5)));
    renderConQuery(<DetallePedido id={5} />);
    await screen.findByRole("heading", { name: "PED-000005" });
    expect(screen.queryByRole("button", { name: /^cancelar pedido$/i })).toBeNull();
  });

  it("un pedido ajeno o inexistente dice que no se encontró", async () => {
    simularApi(rutaDetalle({ error: { code: "NOT_FOUND", message: "Pedido no encontrado" } }, 404));
    renderConQuery(<DetallePedido id={999} />);
    expect(await screen.findByText("No encontramos este pedido.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /volver a mis pedidos/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/pedidos",
    );
  });
});
