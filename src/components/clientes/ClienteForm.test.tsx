/**
 * Tests mínimos para ClienteForm: render condicional y modal.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ClienteForm from "./ClienteForm";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return {
    ...actual,
    addToast: vi.fn(),
    useDisclosure: () => ({ isOpen: false, onOpen: vi.fn(), onClose: vi.fn() }),
    Modal: ({ children, isOpen }: any) => isOpen ? <div data-testid="modal">{typeof children === 'function' ? children(() => {}) : children}</div> : null,
    ModalContent: ({ children }: any) => <div>{typeof children === 'function' ? children(() => {}) : children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual("@tanstack/react-query");
  return { ...actual };
});

vi.mock("@/lib/auth/errorHandler", () => ({ handleError: vi.fn() }));

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  );
}

// ClienteForm es un formulario de página completa (/new y /[id]), ya no un modal.
describe("ClienteForm", () => {
  beforeEach(() => vi.clearAllMocks());

  it("muestra el título \"Nuevo Cliente\" cuando no hay initialData", () => {
    renderWithProviders(
      <ClienteForm
        initialData={null}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
        isSaving={false}
      />
    );
    expect(screen.getByText("Nuevo Cliente")).toBeInTheDocument();
  });

  it("llama a onCancel al tocar Cancelar", () => {
    const onCancel = vi.fn();
    renderWithProviders(
      <ClienteForm
        initialData={null}
        onSubmit={vi.fn()}
        onCancel={onCancel}
        isSaving={false}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  describe("plazo de pago (SPEC-CTA-001, D1)", () => {
    const clienteBase = {
      Id: 7,
      Nombre: "Ana",
      Apellido: "Gómez",
      Dni: null,
      Direccion: "Calle 1",
      Telefono: null,
      Mail: "ana@ejemplo.com",
      LocalidadId: 1,
      Localidad: "Centro",
      ProvinciaId: 1,
      Provincia: "Buenos Aires",
      DepartamentoId: 1,
      Departamento: "Capital",
      CondicionIvaId: 5,
      CondicionIva: "Consumidor Final",
      ActivarCtaCte: false,
      TieneLimiteCompra: false,
      MontoMaximoCtaCte: 0,
      ListaPrecioId: null,
      DiasPlazoPago: null,
    };

    const campoPlazo = () => screen.getByLabelText("Plazo de pago (días)");

    it("muestra la ayuda y deja el campo deshabilitado y vacío con la cuenta corriente apagada", () => {
      renderWithProviders(
        <ClienteForm
          initialData={clienteBase}
          onSubmit={vi.fn()}
          onCancel={vi.fn()}
          isSaving={false}
        />,
      );

      expect(campoPlazo()).toBeDisabled();
      expect(campoPlazo()).toHaveValue(null);
      expect(screen.getByText("Vacío: sin plazo. 0: contado")).toBeInTheDocument();
    });

    it("con la cuenta corriente activa el campo se habilita y muestra el plazo guardado", () => {
      renderWithProviders(
        <ClienteForm
          initialData={{ ...clienteBase, ActivarCtaCte: true, DiasPlazoPago: 30 }}
          onSubmit={vi.fn()}
          onCancel={vi.fn()}
          isSaving={false}
        />,
      );

      expect(campoPlazo()).toBeEnabled();
      expect(campoPlazo()).toHaveValue(30);
    });

    it("envía el plazo como número, incluido el 0 (contado)", () => {
      const onSubmit = vi.fn();
      renderWithProviders(
        <ClienteForm
          initialData={{ ...clienteBase, ActivarCtaCte: true }}
          onSubmit={onSubmit}
          onCancel={vi.fn()}
          isSaving={false}
        />,
      );

      fireEvent.change(campoPlazo(), { target: { value: "15" } });
      fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
      expect(onSubmit).toHaveBeenLastCalledWith(
        expect.objectContaining({ ActivarCtaCte: true, DiasPlazoPago: 15 }),
      );

      fireEvent.change(campoPlazo(), { target: { value: "0" } });
      fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
      expect(onSubmit).toHaveBeenLastCalledWith(
        expect.objectContaining({ DiasPlazoPago: 0 }),
      );
    });

    it("envía null si el campo queda vacío (sin plazo)", () => {
      const onSubmit = vi.fn();
      renderWithProviders(
        <ClienteForm
          initialData={{ ...clienteBase, ActivarCtaCte: true, DiasPlazoPago: 30 }}
          onSubmit={onSubmit}
          onCancel={vi.fn()}
          isSaving={false}
        />,
      );

      fireEvent.change(campoPlazo(), { target: { value: "" } });
      fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));

      expect(onSubmit).toHaveBeenLastCalledWith(
        expect.objectContaining({ DiasPlazoPago: null }),
      );
    });

    it("al apagar la cuenta corriente vacía el plazo y manda null", () => {
      const onSubmit = vi.fn();
      renderWithProviders(
        <ClienteForm
          initialData={{ ...clienteBase, ActivarCtaCte: true, DiasPlazoPago: 30 }}
          onSubmit={onSubmit}
          onCancel={vi.fn()}
          isSaving={false}
        />,
      );

      fireEvent.click(screen.getByRole("switch", { name: /Activar Cuenta Corriente/ }));

      expect(campoPlazo()).toBeDisabled();
      expect(campoPlazo()).toHaveValue(null);
      fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
      expect(onSubmit).toHaveBeenLastCalledWith(
        expect.objectContaining({ ActivarCtaCte: false, DiasPlazoPago: null }),
      );
    });

    it("un plazo fuera de 0 a 365 marca el error y no deja guardar", () => {
      const onSubmit = vi.fn();
      renderWithProviders(
        <ClienteForm
          initialData={{ ...clienteBase, ActivarCtaCte: true }}
          onSubmit={onSubmit}
          onCancel={vi.fn()}
          isSaving={false}
        />,
      );

      fireEvent.change(campoPlazo(), { target: { value: "400" } });

      expect(screen.getByText("El plazo va de 0 a 365 días")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Actualizar" })).toBeDisabled();
    });

    it("en un cliente nuevo el campo arranca deshabilitado y vacío (sin plazo)", () => {
      renderWithProviders(
        <ClienteForm
          initialData={null}
          onSubmit={vi.fn()}
          onCancel={vi.fn()}
          isSaving={false}
        />,
      );

      expect(campoPlazo()).toBeDisabled();
      expect(campoPlazo()).toHaveValue(null);
    });
  });
});
