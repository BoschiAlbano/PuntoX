/**
 * Modal de motivo para rechazar, suspender y bloquear (SPEC-PROV-003, D2, D8, D9, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotivoVinculoModal, type AccionConMotivo } from "./MotivoVinculoModal";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen, placement, backdrop }: any) =>
      isOpen ? (
        <div data-testid="modal" data-placement={placement} data-backdrop={backdrop}>
          {typeof children === "function" ? children(() => {}) : children}
        </div>
      ) : null,
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

const fetchMock = vi.fn();

function renderModal(accion: AccionConMotivo) {
  const onClose = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MotivoVinculoModal
        destino={{ accion, vinculoId: 7, tienda: "Almacén Don Pepe" }}
        onClose={onClose}
      />
    </QueryClientProvider>,
  );
  return onClose;
}

const cuerpoEnviado = () => JSON.parse(fetchMock.mock.calls[0][1].body);

describe("MotivoVinculoModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 7, estado: "SUSPENDIDO" }),
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("es un modal centrado y opaco", () => {
    renderModal("SUSPENDER");
    expect(screen.getByTestId("modal")).toHaveAttribute("data-placement", "center");
    expect(screen.getByTestId("modal")).toHaveAttribute("data-backdrop", "opaque");
  });

  it.each(["SUSPENDER", "BLOQUEAR"] as const)(
    "%s exige el motivo: sin escribirlo no se puede confirmar",
    (accion) => {
      renderModal(accion);
      const confirmar = screen.getByRole("button", {
        name: accion === "SUSPENDER" ? "Suspender" : "Bloquear",
      });
      expect(confirmar).toBeDisabled();
    },
  );

  it("suspender con motivo manda el PATCH, avisa y cierra", async () => {
    const user = userEvent.setup();
    const onClose = renderModal("SUSPENDER");

    await user.type(screen.getByLabelText(/motivo/i), "  Deuda vencida ");
    await user.click(screen.getByRole("button", { name: "Suspender" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe("/api/portal-proveedor/vinculos");
    expect(fetchMock.mock.calls[0][1].method).toBe("PATCH");
    expect(cuerpoEnviado()).toEqual({ id: 7, accion: "SUSPENDER", motivo: "Deuda vencida" });
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Vínculo suspendido", color: "success" }),
    );
  });

  it("bloquear manda la acción BLOQUEAR con el motivo", async () => {
    const user = userEvent.setup();
    const onClose = renderModal("BLOQUEAR");

    await user.type(screen.getByLabelText(/motivo/i), "Fraude");
    await user.click(screen.getByRole("button", { name: "Bloquear" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(cuerpoEnviado()).toEqual({ id: 7, accion: "BLOQUEAR", motivo: "Fraude" });
  });

  it("rechazar no exige motivo y no lo manda si está vacío", async () => {
    const user = userEvent.setup();
    const onClose = renderModal("RECHAZAR");

    const confirmar = screen.getByRole("button", { name: "Rechazar" });
    expect(confirmar).toBeEnabled();
    await user.click(confirmar);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(cuerpoEnviado()).toEqual({ id: 7, accion: "RECHAZAR" });
  });

  it("si la API responde un error lo muestra y no cierra", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({
        error: { code: "CONFLICT", message: "No se puede suspender el vínculo: el vínculo está bloqueado." },
      }),
    });
    const user = userEvent.setup();
    const onClose = renderModal("SUSPENDER");

    await user.type(screen.getByLabelText(/motivo/i), "x");
    await user.click(screen.getByRole("button", { name: "Suspender" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se puede suspender el vínculo: el vínculo está bloqueado.",
    );
    expect(onClose).not.toHaveBeenCalled();
  });
});
