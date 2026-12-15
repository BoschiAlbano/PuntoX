/**
 * Sección "PuntoX" dentro de la ficha del cliente: solo proveedores y solo al editar
 * (SPEC-PROV-003, T07, R10).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ClienteForm from "./ClienteForm";
import { useUserStore } from "@/store/useUserStore";
import type { Cliente } from "@/lib/validations/cliente.schema";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast: vi.fn() };
});

const cliente: Cliente = {
  Id: 7,
  Nombre: "Ana",
  Apellido: "Gómez",
  Dni: "20123456786",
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
};

function renderForm(initialData: Cliente | null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, json: async () => [] }),
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <ClienteForm
        initialData={initialData}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
        isSaving={false}
      />
    </QueryClientProvider>,
  );
}

describe("ClienteForm: sección PuntoX", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    vi.unstubAllGlobals();
    useUserStore.setState({ tenant: null });
  });

  it("un proveedor que edita un cliente la ve", () => {
    useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" } });
    renderForm(cliente);
    expect(screen.getByTestId("seccion-puntox")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /invitar a puntox/i })).toBeInTheDocument();
  });

  it("un proveedor que crea un cliente nuevo no la ve", () => {
    useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" } });
    renderForm(null);
    expect(screen.queryByTestId("seccion-puntox")).not.toBeInTheDocument();
  });

  it("una tienda no la ve, aunque edite un cliente", () => {
    useUserStore.setState({ tenant: { Tipo: "TIENDA" } });
    renderForm(cliente);
    expect(screen.queryByTestId("seccion-puntox")).not.toBeInTheDocument();
    expect(screen.queryByText(/invitar a puntox/i)).not.toBeInTheDocument();
  });

  it("sin datos del comercio (todavía cargando) tampoco se ve", () => {
    renderForm(cliente);
    expect(screen.queryByTestId("seccion-puntox")).not.toBeInTheDocument();
  });

  it("un proveedor con el cliente ya vinculado ve el estado", () => {
    useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" } });
    renderForm({ ...cliente, VinculoPuntoX: { id: 3, estado: "APROBADO" } });
    expect(screen.getByText("Tienda en PuntoX · Vinculada")).toBeInTheDocument();
  });
});
