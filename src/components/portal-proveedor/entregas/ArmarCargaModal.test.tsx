/**
 * "Armar carga": fecha, zona, vehículo y chofer; arma la carga y abre su detalle
 * (SPEC-PROV-008, T11, D2, D3, D14).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ArmarCargaModal } from "./ArmarCargaModal";
import type { FilaParaEntregar } from "./tipos";

const { push, addToast } = vi.hoisted(() => ({ push: vi.fn(), addToast: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
}));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen, placement, backdrop, motionProps }: any) =>
      isOpen ? (
        <div data-testid="modal" data-placement={placement} data-backdrop={backdrop} data-motion={motionProps ? "si" : "no"}>
          {children}
        </div>
      ) : null,
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

const fetchMock = vi.fn();
const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

const fila = (id: number, extra: Partial<FilaParaEntregar> = {}): FilaParaEntregar => ({
  pedidoId: id,
  numero: `PED-00000${id}`,
  numeroPedido: id,
  estado: "FACTURADO",
  formaEntrega: "REPARTO",
  fechaEstimada: "2026-12-15",
  zona: { id: 5, nombre: "Centro" },
  localidad: null,
  cliente: { id: 40 + id, nombre: `Cliente ${id}` },
  direccion: null,
  bultos: 4,
  condicionPago: "CONTRA_ENTREGA",
  montoACobrar: 1000,
  comprobante: null,
  ...extra,
});

function renderModal(pedidos: FilaParaEntregar[] = [fila(1), fila(2)]) {
  const onClose = vi.fn();
  const onArmada = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ArmarCargaModal pedidos={pedidos} onClose={onClose} onArmada={onArmada} />
    </QueryClientProvider>,
  );
  return { onClose, onArmada };
}

const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");

describe("ArmarCargaModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.startsWith("/api/portal-proveedor/reparto/zonas")) {
        return respuesta({ data: [{ id: 5, nombre: "Centro" }, { id: 6, nombre: "Zona sur" }] });
      }
      if (init?.method === "POST") {
        return respuesta({ id: 15, numero: 15, estado: "ARMADO", paradas: [], pedidosConFechaNueva: [] }, 201);
      }
      return respuesta({});
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sin pedidos no se muestra", () => {
    renderModal([]);
    expect(screen.queryByTestId("modal")).not.toBeInTheDocument();
  });

  it("es un modal centrado y opaco, con la cantidad de pedidos elegidos", () => {
    renderModal();
    const modal = screen.getByTestId("modal");
    expect(modal).toHaveAttribute("data-placement", "center");
    expect(modal).toHaveAttribute("data-backdrop", "opaque");
    expect(modal).toHaveAttribute("data-motion", "si");
    expect(screen.getByText("2 pedidos elegidos")).toBeInTheDocument();
  });

  it("propone la fecha estimada y la zona que comparten los pedidos", () => {
    renderModal();
    expect(screen.getByLabelText(/Fecha de la carga/)).toHaveValue("2026-12-15");
  });

  it("arma la carga con los pedidos y los datos, avisa y abre el detalle", async () => {
    const user = userEvent.setup();
    const { onClose, onArmada } = renderModal();

    await user.type(screen.getByLabelText("Vehículo"), "Fiorino");
    await user.type(screen.getByLabelText("Chofer"), "Juan");
    await user.click(screen.getByRole("button", { name: "Armar carga" }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    const [url, init] = posts()[0];
    expect(url).toBe("/api/portal-proveedor/entregas/cargas");
    expect(JSON.parse(init.body)).toEqual({
      pedidoIds: [1, 2],
      fecha: "2026-12-15",
      zonaRepartoId: 5,
      vehiculo: "Fiorino",
      chofer: "Juan",
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/portal-proveedor/entregas/cargas/15"));
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Carga N.º 15 armada", color: "success" }));
    expect(onClose).toHaveBeenCalled();
    expect(onArmada).toHaveBeenCalled();
  });

  it("con otra fecha avisa que las tiendas reciben la fecha nueva", async () => {
    const user = userEvent.setup();
    renderModal();

    const fecha = screen.getByLabelText(/Fecha de la carga/);
    await user.clear(fecha);
    await user.type(fecha, "2026-12-17");

    expect(screen.getByRole("note")).toHaveTextContent(/las tiendas reciben el aviso de la fecha nueva/i);
  });

  it("muestra el error del servidor (por ejemplo, un pedido para retirar)", async () => {
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (init?.method === "POST") return respuesta({ error: { message: "Este pedido es para retirar en el local" } }, 409);
      return respuesta({ data: [] });
    });
    const user = userEvent.setup();
    const { onClose } = renderModal();

    await user.click(screen.getByRole("button", { name: "Armar carga" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Este pedido es para retirar en el local");
    expect(onClose).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("no deja armar más de 200 pedidos", () => {
    renderModal(Array.from({ length: 201 }, (_, i) => fila(i + 1)));
    expect(screen.getByRole("alert")).toHaveTextContent("hasta 200 pedidos");
    expect(screen.getByRole("button", { name: "Armar carga" })).toBeDisabled();
  });
});
