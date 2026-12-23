/**
 * "Para entregar" y "Para retirar": columnas, filtros, "Armar carga" y "Entregar en el local"
 * (SPEC-PROV-008, T11, D1, D18).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ParaEntregarTabla } from "./ParaEntregarTabla";
import type { FilaParaEntregar } from "./tipos";

const { push, useGenericApi, usuario, bulk } = vi.hoisted(() => ({
  push: vi.fn(),
  useGenericApi: vi.fn(),
  usuario: { puedeEscribir: true },
  bulk: { items: [] as unknown[] },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/portal-proveedor/entregas",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/hooks/useGenericApi", () => ({ useGenericApi }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({
      tenant: { Tipo: "PROVEEDOR" },
      roles: usuario.puedeEscribir ? [{ Tipo: "ADMINISTRADOR" }] : [{ Tipo: "EMPLEADO" }],
      permissions: [],
    }),
}));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    addToast: vi.fn(),
    Modal: ({ children, isOpen }: any) => (isOpen ? <div data-testid="modal">{children}</div> : null),
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

const fila = (id: number, extra: Partial<FilaParaEntregar> = {}): FilaParaEntregar => ({
  pedidoId: id,
  numero: `PED-00000${id}`,
  numeroPedido: id,
  estado: "FACTURADO",
  formaEntrega: "REPARTO",
  fechaEstimada: "2026-12-15",
  zona: { id: 5, nombre: "Centro" },
  localidad: { id: 7, nombre: "Godoy Cruz" },
  cliente: { id: 40 + id, nombre: `Cliente ${id}` },
  direccion: `Calle ${id}`,
  bultos: 12.5,
  condicionPago: "CONTRA_ENTREGA",
  montoACobrar: 124630,
  comprobante: { id: 500 + id, numero: "0001-00000123", tipo: "Factura B" },
  renglones: [{ detalleId: 11, articuloId: 1, descripcion: "Coca-Cola", unidad: "Caja", cantidadFacturada: 24 }],
  ...extra,
});

const fetchMock = vi.fn();
const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

let datos: FilaParaEntregar[] = [];

function renderTabla(modo: "REPARTO" | "RETIRO") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ParaEntregarTabla modo={modo} />
    </QueryClientProvider>,
  );
}

/** La tabla se dibuja dos veces (pantalla e impresión): se consulta solo la de pantalla. */
const tabla = () => within(screen.getAllByRole("grid")[0]);

describe("ParaEntregarTabla", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usuario.puedeEscribir = true;
    datos = [
      fila(1),
      fila(2, { condicionPago: "ANTICIPADO", montoACobrar: 0, estado: "NO_ENTREGADO", zona: null }),
    ];
    useGenericApi.mockImplementation((opts: { transformer?: (d: unknown) => unknown }) => ({
      data: opts.transformer ? opts.transformer(datos) : datos,
      paginationMeta: { page: 1, limit: 10, total: datos.length, totalPages: 1 },
      isLoading: false,
      isFetching: false,
      isError: false,
      saveMutation: { mutateAsync: vi.fn(), isPending: false },
      deleteMutation: { mutateAsync: vi.fn(), isPending: false },
      hardDeleteMutation: { mutateAsync: vi.fn(), isPending: false },
      refetch: vi.fn(),
      prefetchWithParams: vi.fn(),
    }));
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith("/api/portal-proveedor/reparto/zonas")) {
        return respuesta({ data: [{ id: 5, nombre: "Centro" }, { id: 6, nombre: "Zona sur" }] });
      }
      // Lo que lee "Acciones masivas" para saber qué filas hay elegidas
      if (url.startsWith("/api/portal-proveedor/entregas?")) return respuesta({ data: datos });
      if (url.startsWith("/api/portal-proveedor/pedidos?Id=")) {
        return respuesta({
          renglones: [
            { id: 11, articuloId: 1, descripcion: "Coca-Cola", unidad: "Caja", cantidadFacturada: 24 },
            { id: 12, articuloId: 2, descripcion: "Sin facturar", unidad: "Caja", cantidadFacturada: 0 },
          ],
        });
      }
      return respuesta({});
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("Para entregar (reparto)", () => {
    it("pide al servidor los pedidos de reparto y los muestra con su monto a cobrar", () => {
      renderTabla("REPARTO");

      expect(useGenericApi).toHaveBeenCalledWith(
        expect.objectContaining({
          endpoint: "/api/portal-proveedor/entregas",
          extraParams: expect.objectContaining({ formaEntrega: "REPARTO" }),
        }),
      );
      const t = tabla();
      expect(t.getByRole("link", { name: "PED-000001" })).toHaveAttribute("href", "/portal-proveedor/pedidos/1");
      expect(t.getByText("Cliente 1")).toBeInTheDocument();
      expect(t.getByText("Calle 1")).toBeInTheDocument();
      expect(t.getAllByText("15/12/2026", { selector: "span" })).toHaveLength(2);
      expect(t.getAllByText("12,5")).toHaveLength(2);
      expect(t.getByText("$124.630")).toBeInTheDocument();
      expect(t.getByText("Anticipado")).toBeInTheDocument();
    });

    it("marca los pedidos que vuelven de un 'No entregado'", () => {
      renderTabla("REPARTO");
      expect(tabla().getByText("No entregado")).toBeInTheDocument();
    });

    it("ofrece los filtros de fecha, zona, localidad y cliente, y los manda al servidor", async () => {
      const user = userEvent.setup();
      renderTabla("REPARTO");

      expect(screen.getByLabelText("Filtrar por localidad")).toBeInTheDocument();
      expect(screen.getByLabelText("Filtrar por cliente")).toBeInTheDocument();

      await user.click(await screen.findByRole("button", { name: /filtrar por zona/i }));
      await user.click(within(screen.getByRole("listbox")).getByText("Zona sur"));
      await waitFor(() =>
        expect(useGenericApi).toHaveBeenCalledWith(
          expect.objectContaining({ extraParams: expect.objectContaining({ zonaId: 6 }) }),
        ),
      );

      const fecha = screen.getByLabelText("Filtrar por fecha estimada");
      await user.type(fecha, "2026-12-16");
      await waitFor(() =>
        expect(useGenericApi).toHaveBeenCalledWith(
          expect.objectContaining({ extraParams: expect.objectContaining({ fecha: "2026-12-16", zonaId: 6 }) }),
        ),
      );

      await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));
      await waitFor(() =>
        expect(useGenericApi).toHaveBeenLastCalledWith(
          expect.objectContaining({ extraParams: { formaEntrega: "REPARTO" } }),
        ),
      );
    });

    it("elegir pedidos y 'Armar carga' abre el modal con esos pedidos", async () => {
      const user = userEvent.setup();
      renderTabla("REPARTO");

      const filaTabla = tabla().getByText("Cliente 1").closest("tr") as HTMLElement;
      await user.click(within(filaTabla).getByRole("checkbox"));
      await user.click(screen.getAllByRole("button", { name: /más opciones/i })[0]);
      await user.click(await screen.findByRole("menuitem", { name: "Armar carga" }));

      const modal = await screen.findByTestId("modal");
      expect(within(modal).getByText("1 pedido elegido")).toBeInTheDocument();
      expect(within(modal).getByLabelText(/Fecha de la carga/)).toHaveValue("2026-12-15");
    });

    it("sin permiso de escritura no hay selección masiva", () => {
      usuario.puedeEscribir = false;
      renderTabla("REPARTO");
      expect(tabla().queryAllByRole("checkbox")).toHaveLength(0);
    });

    it("no ofrece 'Entregar en el local' en esta pestaña", () => {
      renderTabla("REPARTO");
      expect(screen.queryByRole("button", { name: /entregar en el local/i })).not.toBeInTheDocument();
    });
  });

  describe("Para retirar", () => {
    beforeEach(() => {
      datos = [fila(3, { formaEntrega: "RETIRO", zona: null, direccion: null })];
    });

    it("pide solo los de retiro y no tiene filtros de zona", () => {
      renderTabla("RETIRO");

      expect(useGenericApi).toHaveBeenCalledWith(
        expect.objectContaining({ extraParams: expect.objectContaining({ formaEntrega: "RETIRO" }) }),
      );
      expect(screen.queryByRole("button", { name: /filtrar por zona/i })).not.toBeInTheDocument();
      expect(tabla().getByText("RETIRA DESDE")).toBeInTheDocument();
    });

    it("'Entregar en el local' abre el formulario con 'Retiró' y usa los renglones de la fila", async () => {
      const user = userEvent.setup();
      renderTabla("RETIRO");

      await user.click(screen.getByRole("button", { name: "Entregar en el local PED-000003" }));

      const modal = screen.getByTestId("modal");
      expect(within(modal).getByText("Entregar en el local", { selector: "span" })).toBeInTheDocument();
      expect(within(modal).getByLabelText("Retiró (opcional)")).toBeInTheDocument();
      expect(within(modal).queryByRole("radio", { name: "No entregado" })).not.toBeInTheDocument();

      await user.click(within(modal).getByRole("radio", { name: "Entregado parcial" }));
      expect(await within(modal).findByLabelText("Entregó de Coca-Cola")).toHaveValue("24");
      // Un renglón sin facturar no se ofrece
      expect(within(modal).queryByLabelText("Entregó de Sin facturar")).not.toBeInTheDocument();
    });

    it("sin permiso de escritura el botón está deshabilitado", () => {
      usuario.puedeEscribir = false;
      renderTabla("RETIRO");
      expect(screen.getByRole("button", { name: "Entregar en el local PED-000003" })).toBeDisabled();
    });
  });
});
