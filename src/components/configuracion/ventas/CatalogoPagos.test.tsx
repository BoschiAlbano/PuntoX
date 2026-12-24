/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { addToast } from "@heroui/react";
import { CreditCard } from "lucide-react";
import { CatalogoPagos } from "./CatalogoPagos";

vi.mock("@heroui/react", async () => ({
  ...(await vi.importActual<object>("@heroui/react")),
  addToast: vi.fn(),
}));

const filas = [
  { Id: 1, Nombre: "Payway", Descripcion: null, EstaEliminado: false },
  { Id: 2, Nombre: "Rapipago", Descripcion: null, EstaEliminado: true },
];
const pedido = vi.fn();
const respuesta = (cuerpo: unknown, ok = true) => ({ ok, json: async () => cuerpo });

function montar(puedeEditar = true) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CatalogoPagos
        icon={CreditCard}
        titulo="Plataformas de pago"
        descripcion=""
        singular="plataforma"
        ejemplo=""
        ruta="/api/plataformas-pago"
        campo="Nombre"
        maximo={80}
        puedeEditar={puedeEditar}
      />
    </QueryClientProvider>,
  );
}
/** Los pedidos que escriben: [método, url, cuerpo]. */
const escrituras = () =>
  pedido.mock.calls
    .filter(([, init]) => init?.method)
    .map(([url, init]) => [init.method, url, init.body ? JSON.parse(init.body) : null]);

beforeEach(() => {
  vi.clearAllMocks();
  pedido.mockResolvedValue(respuesta({ data: filas, pagination: { total: 2 } }));
  vi.stubGlobal("fetch", pedido);
});

describe("CatalogoPagos", () => {
  it("lista también las desactivadas, marcadas", async () => {
    montar();
    expect(await screen.findByText("Payway")).toBeInTheDocument();
    expect(screen.getByText("Rapipago (desactivada)")).toBeInTheDocument();
    expect(pedido.mock.calls[0][0]).toContain("incluirInactivos=true");
  });

  it("agrega con el nombre sin espacios de más", async () => {
    montar();
    await screen.findByText("Payway");
    fireEvent.change(screen.getByLabelText("Nombre de la nueva plataforma"), {
      target: { value: "  Mercado Pago " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Agregar plataforma" }));
    await waitFor(() =>
      expect(escrituras()).toEqual([["POST", "/api/plataformas-pago", { Nombre: "Mercado Pago" }]]),
    );
    await waitFor(() => expect(screen.getByLabelText("Nombre de la nueva plataforma")).toHaveValue(""));
  });

  it("cambia el nombre y activa o desactiva", async () => {
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Cambiar el nombre de Payway" }));
    fireEvent.change(screen.getByLabelText("Nuevo nombre de Payway"), { target: { value: "Prisma" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar nombre" }));
    await waitFor(() => expect(screen.queryByLabelText("Nuevo nombre de Payway")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Activar Rapipago" }));
    await waitFor(() =>
      expect(escrituras()).toEqual([
        ["PATCH", "/api/plataformas-pago", { Id: 1, Nombre: "Prisma" }],
        ["DELETE", "/api/plataformas-pago?Id=2", null],
      ]),
    );
  });

  it("si el servidor la rechaza, muestra el motivo y no borra lo escrito", async () => {
    montar();
    await screen.findByText("Payway");
    pedido.mockResolvedValueOnce(respuesta({ error: "Ya existe una plataforma activa" }, false));
    fireEvent.change(screen.getByLabelText("Nombre de la nueva plataforma"), { target: { value: "payway" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar plataforma" }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "Ya existe una plataforma activa" }),
      ),
    );
    expect(screen.getByLabelText("Nombre de la nueva plataforma")).toHaveValue("payway");
  });

  it("sin permiso se ve la lista y no se puede tocar", async () => {
    montar(false);
    expect(await screen.findByText("Payway")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
