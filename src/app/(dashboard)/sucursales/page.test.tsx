/**
 * Sucursales: al desactivar el depósito de pedidos del proveedor el servidor
 * responde 400 con el texto de D16 (SPEC-PROV-005) y la pantalla lo muestra tal cual.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({ addToast: vi.fn(), refreshUserData: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast: mocks.addToast };
});
vi.mock("@/hooks/usePlanFeatures", () => ({
  usePlanFeatures: () => ({ puedeCrearSucursal: true, sucursales: { limite: null } }),
}));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: any) => selector({ refreshUserData: mocks.refreshUserData }),
}));
vi.mock("@/components/sucursales/SucursalForm", () => ({ default: () => null }));
// La tabla real no interesa: se dibuja solo la celda de acciones de una sucursal
vi.mock("@/components/shared/GenericCrud", () => ({
  default: ({ renderCell }: any) => (
    <div>
      {renderCell(
        {
          Id: 3,
          nombre: "Depósito Norte",
          direccion: null,
          telefono: null,
          esPrincipal: false,
          estaActiva: true,
          fechaCreacion: "2026-01-01T00:00:00.000Z",
          cantidadUsuarios: 0,
        },
        "acciones",
        { onPreview: vi.fn(), onEdit: vi.fn() },
      )}
    </div>
  ),
}));

import SucursalesPage from "./page";

function montar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SucursalesPage />
    </QueryClientProvider>,
  );
}

describe("SucursalesPage: depósito de pedidos (D16)", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("muestra el mensaje del servidor tal cual cuando es el depósito de pedidos", async () => {
    const mensaje = "Es el depósito de pedidos: cambialo antes en el perfil";
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { code: "VALIDATION_ERROR", message: mensaje } }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    montar();

    fireEvent.click(screen.getByLabelText("Desactivar Depósito Norte"));

    await waitFor(() =>
      expect(mocks.addToast).toHaveBeenCalledWith({
        title: "Error",
        description: mensaje,
        color: "danger",
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sucursales/3",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ estaActiva: false }) }),
    );
    expect(mocks.refreshUserData).not.toHaveBeenCalled();
  });

  it("una sucursal común se desactiva y avisa éxito", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })),
    );
    montar();

    fireEvent.click(screen.getByLabelText("Desactivar Depósito Norte"));

    await waitFor(() =>
      expect(mocks.addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Estado actualizado", color: "success" }),
      ),
    );
    expect(mocks.refreshUserData).toHaveBeenCalled();
  });
});
