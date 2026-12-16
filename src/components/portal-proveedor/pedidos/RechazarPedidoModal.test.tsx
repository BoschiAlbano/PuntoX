/**
 * Modal para rechazar un pedido: el motivo es obligatorio (SPEC-PROV-005, T11, D8, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MOTIVO_RECHAZO_MAX, RechazarPedidoModal } from "./RechazarPedidoModal";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen, placement, backdrop, motionProps }: any) =>
      isOpen ? (
        <div
          data-testid="modal"
          data-placement={placement}
          data-backdrop={backdrop}
          data-motion={motionProps ? "si" : "no"}
        >
          {children}
        </div>
      ) : null,
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

const pedido = { id: 7, numeroTexto: "PED-000007", cliente: "Ana Gómez" };
const fetchMock = vi.fn();

const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

function renderModal(props: Partial<React.ComponentProps<typeof RechazarPedidoModal>> = {}) {
  const onClose = vi.fn();
  const onRechazado = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RechazarPedidoModal pedido={pedido} onClose={onClose} onRechazado={onRechazado} {...props} />
    </QueryClientProvider>,
  );
  return { onClose, onRechazado };
}

const patchs = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");
const boton = () => screen.getByRole("button", { name: "Rechazar pedido" });
const campo = () => screen.getByLabelText(/motivo/i);

describe("RechazarPedidoModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockImplementation(() => respuesta({ id: 7, numeroTexto: "PED-000007" }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("con el pedido en null no se muestra", () => {
    renderModal({ pedido: null });
    expect(screen.queryByTestId("modal")).not.toBeInTheDocument();
  });

  it("es un modal centrado y opaco, con el pedido y el cliente en el encabezado", () => {
    renderModal();
    const modal = screen.getByTestId("modal");
    expect(modal).toHaveAttribute("data-placement", "center");
    expect(modal).toHaveAttribute("data-backdrop", "opaque");
    expect(modal).toHaveAttribute("data-motion", "si");
    expect(screen.getByText("Rechazar pedido", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText("PED-000007 · Ana Gómez")).toBeInTheDocument();
  });

  it("sin motivo, o solo con espacios, no se puede rechazar", async () => {
    const user = userEvent.setup();
    renderModal();

    expect(boton()).toBeDisabled();
    await user.type(campo(), "    ");
    expect(boton()).toBeDisabled();
    expect(patchs()).toHaveLength(0);
  });

  it("con motivo manda RECHAZAR sin espacios de más, cierra y avisa", async () => {
    const user = userEvent.setup();
    const { onClose, onRechazado } = renderModal();

    await user.type(campo(), "  Sin reparto en esa zona  ");
    expect(boton()).toBeEnabled();
    await user.click(boton());

    await waitFor(() => expect(patchs()).toHaveLength(1));
    expect(JSON.parse(patchs()[0][1].body)).toEqual({
      id: 7,
      accion: "RECHAZAR",
      motivo: "Sin reparto en esa zona",
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onRechazado).toHaveBeenCalled();
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Pedido rechazado", color: "success" }),
    );
  });

  it("si la API falla deja el modal abierto con el mensaje y conserva el motivo", async () => {
    fetchMock.mockImplementation(() =>
      respuesta({ error: { code: "CONFLICT", message: "El pedido ya no está en revisión" } }, 409),
    );
    const user = userEvent.setup();
    const { onClose, onRechazado } = renderModal();

    await user.type(campo(), "No hay stock");
    await user.click(boton());

    expect(await screen.findByRole("alert")).toHaveTextContent("El pedido ya no está en revisión");
    expect(onClose).not.toHaveBeenCalled();
    expect(onRechazado).not.toHaveBeenCalled();
    expect(campo()).toHaveValue("No hay stock");
  });

  it("limita el motivo al largo que acepta el servidor y muestra el contador", async () => {
    const user = userEvent.setup();
    renderModal();

    expect(campo()).toHaveAttribute("maxlength", String(MOTIVO_RECHAZO_MAX));
    await user.type(campo(), "Hola");
    expect(screen.getByText(`4/${MOTIVO_RECHAZO_MAX}`)).toBeInTheDocument();
  });

  it("'Cancelar' cierra sin mandar nada", async () => {
    const user = userEvent.setup();
    const { onClose } = renderModal();

    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onClose).toHaveBeenCalled();
    expect(patchs()).toHaveLength(0);
  });
});
