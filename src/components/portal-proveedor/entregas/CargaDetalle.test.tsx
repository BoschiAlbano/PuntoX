/**
 * Detalle de una carga: Carga, Paradas, impresión, "Salió" y acciones de las paradas
 * (SPEC-PROV-008, T11, D3, D4, D11, D12, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CargaDetalle } from "./CargaDetalle";
import type { DatosHoja } from "./tipos";

const { addToast, usuario } = vi.hoisted(() => ({ addToast: vi.fn(), usuario: { puedeEscribir: true } }));

vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({
      tenant: { Tipo: "PROVEEDOR" },
      roles: usuario.puedeEscribir ? [{ Tipo: "ADMINISTRADOR" }] : [{ Tipo: "EMPLEADO" }],
      permissions: usuario.puedeEscribir ? [] : ["entregas:get"],
    }),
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

let hoja: DatosHoja;

const COCA = { detalleId: 11, articuloId: 1, descripcion: "Coca-Cola", unidad: "Caja", cantidadFacturada: 24 };
const SPRITE = { detalleId: 12, articuloId: 2, descripcion: "Sprite", unidad: "Caja", cantidadFacturada: 10 };

function armarHoja(estado: "ARMADO" | "EN_CURSO" | "CERRADO" = "ARMADO"): DatosHoja {
  return {
    carga: {
      id: 15,
      numero: 15,
      fecha: "2026-12-15",
      estado,
      deposito: { id: 1, nombre: "Casa Central" },
      zona: { id: 5, nombre: "Centro" },
      vehiculo: "Fiorino",
      chofer: "Juan Pérez",
      observaciones: null,
      fechaSalida: estado === "ARMADO" ? null : "2026-12-15T11:00:00.000Z",
      fechaCierre: null,
    },
    totalPorArticulo: [
      { articuloId: 1, codigo: 101, descripcion: "Coca-Cola", rubro: "Bebidas", ubicacion: "Pasillo 2", unidad: "Caja", cantidad: 40 },
      { articuloId: 2, codigo: 102, descripcion: "Sprite", rubro: "Bebidas", ubicacion: null, unidad: "Caja", cantidad: 16 },
    ],
    paradas: [
      {
        paradaId: 1,
        orden: 1,
        pedido: { id: 31, numero: "PED-000031", numeroPedido: 31 },
        cliente: { id: 41, nombre: "Almacén Don Pepe" },
        direccion: "Mitre 50",
        localidad: "Centro",
        telefono: "11-5555",
        comprobante: { id: 501, numero: "0001-00000123", tipo: "Factura B" },
        bultos: 34,
        renglones: [COCA, SPRITE],
        condicionPago: "CONTRA_ENTREGA",
        montoACobrar: 124630,
        notas: "Tocar timbre",
        resultado: "PENDIENTE",
      },
      {
        paradaId: 2,
        orden: 2,
        pedido: { id: 32, numero: "PED-000032", numeroPedido: 32 },
        cliente: { id: 42, nombre: "Kiosco Sur" },
        direccion: null,
        localidad: null,
        telefono: null,
        comprobante: null,
        bultos: 6,
        renglones: [COCA],
        condicionPago: "ANTICIPADO",
        montoACobrar: 0,
        notas: null,
        resultado: estado === "ARMADO" ? "PENDIENTE" : "ENTREGADO",
      },
    ],
  };
}

function renderDetalle() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <CargaDetalle id={15} />
    </QueryClientProvider>,
  );
}

const llamadas = (metodo: string) => fetchMock.mock.calls.filter(([, init]) => init?.method === metodo);
const cuerpo = (metodo: string, i = 0) => JSON.parse(llamadas(metodo)[i][1].body as string);

describe("CargaDetalle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usuario.puedeEscribir = true;
    hoja = armarHoja("ARMADO");
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.startsWith("/api/portal-proveedor/entregas/cargas?Id=15")) return respuesta(hoja);
      if (init?.method === "PATCH") return respuesta({ id: 15 });
      if (url.startsWith("/api/portal-proveedor/entregas?")) return respuesta({ data: [] });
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

  it("muestra el número, el estado, los datos de la carga y el total por artículo", async () => {
    renderDetalle();

    expect(await screen.findByRole("heading", { name: "Carga N.º 15" })).toBeInTheDocument();
    expect(screen.getByText("Armada")).toBeInTheDocument();
    expect(screen.getByText("15/12/2026")).toBeInTheDocument();
    expect(screen.getByText("Casa Central")).toBeInTheDocument();
    expect(screen.getByText("Juan Pérez")).toBeInTheDocument();
    const total = within(screen.getByTestId("total-por-articulo"));
    expect(total.getByText("Coca-Cola")).toBeInTheDocument();
    expect(total.getByText("40")).toBeInTheDocument();
    expect(total.getByText("16")).toBeInTheDocument();
  });

  it("'Imprimir A4' y 'Imprimir ticket' abren la hoja en una pestaña nueva (el ticket llama a window.print)", async () => {
    renderDetalle();
    await screen.findByRole("heading", { name: "Carga N.º 15" });

    const a4 = screen.getByRole("link", { name: /imprimir a4/i });
    const ticket = screen.getByRole("link", { name: /imprimir ticket/i });
    expect(a4).toHaveAttribute("href", "/api/portal-proveedor/entregas/cargas/15/imprimir?formato=a4&orden=rubro");
    expect(ticket).toHaveAttribute("href", "/api/portal-proveedor/entregas/cargas/15/imprimir?formato=ticket&orden=rubro");
    for (const link of [a4, ticket]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
    }
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("al cambiar el orden vuelve a pedir la hoja y la impresión sigue ese orden", async () => {
    const user = userEvent.setup();
    renderDetalle();
    await screen.findByRole("heading", { name: "Carga N.º 15" });

    await user.click(screen.getByRole("button", { name: /orden del total por artículo/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("Por ubicación en el depósito"));

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes("Id=15&orden=ubicacion"))).toBe(true),
    );
    expect(await screen.findByRole("link", { name: /imprimir a4/i })).toHaveAttribute(
      "href",
      "/api/portal-proveedor/entregas/cargas/15/imprimir?formato=a4&orden=ubicacion",
    );
  });

  describe("carga armada", () => {
    const irAParadas = async (user: ReturnType<typeof userEvent.setup>) => {
      await screen.findByRole("heading", { name: "Carga N.º 15" });
      await user.click(screen.getByRole("tab", { name: /paradas/i }));
    };

    it("las paradas muestran cliente, dirección, teléfono, comprobante, condición y 'Cobrar $…'", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await irAParadas(user);

      const parada = within(screen.getByTestId("parada-1"));
      expect(parada.getByText("Almacén Don Pepe")).toBeInTheDocument();
      expect(parada.getByText(/Mitre 50, Centro · Tel\. 11-5555/)).toBeInTheDocument();
      expect(parada.getByText(/Factura B 0001-00000123/)).toBeInTheDocument();
      expect(screen.getByTestId("cobrar-1")).toHaveTextContent("Cobrar $124.630");
      expect(screen.getByTestId("cobrar-2")).toHaveTextContent("Pago anticipado");
      expect(parada.getByText("Notas: Tocar timbre")).toBeInTheDocument();
    });

    it("subir y bajar mandan el orden nuevo con los ids de los pedidos", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await irAParadas(user);

      expect(screen.getByRole("button", { name: "Subir la parada 1" })).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Bajar la parada 1" }));

      await waitFor(() => expect(llamadas("PATCH")).toHaveLength(1));
      expect(cuerpo("PATCH")).toEqual({ id: 15, accion: "ORDENAR", ordenIds: [32, 31] });
    });

    it("'Quitar' pide confirmación y devuelve el pedido a 'Para entregar'", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await irAParadas(user);

      await user.click(screen.getByRole("button", { name: "Quitar PED-000032 de la carga" }));
      const modal = screen.getByTestId("modal");
      expect(modal).toHaveAttribute("data-placement", "center");
      expect(modal).toHaveAttribute("data-backdrop", "opaque");
      expect(within(modal).getByText(/vuelve a "Para entregar"/)).toBeInTheDocument();
      expect(llamadas("PATCH")).toHaveLength(0);

      await user.click(within(modal).getByRole("button", { name: "Quitar" }));

      await waitFor(() => expect(llamadas("PATCH")).toHaveLength(1));
      expect(cuerpo("PATCH")).toEqual({ id: 15, accion: "QUITAR", pedidoId: 32 });
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pedido quitado de la carga" }));
    });

    it("'Agregar pedidos' abre la lista de pedidos para entregar", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await irAParadas(user);

      await user.click(screen.getByRole("button", { name: /agregar pedidos/i }));

      expect(await screen.findByText(/No hay pedidos para entregar que se puedan sumar/)).toBeInTheDocument();
      expect(screen.getByTestId("modal")).toHaveAttribute("data-placement", "center");
    });

    it("'Salió' pide confirmación y manda SALIR", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await screen.findByRole("heading", { name: "Carga N.º 15" });

      await user.click(screen.getByRole("button", { name: "Salió" }));
      const modal = screen.getByTestId("modal");
      expect(within(modal).getByText(/ya no se pueden sumar, quitar ni reordenar/)).toBeInTheDocument();
      await user.click(within(modal).getByRole("button", { name: "Salió" }));

      await waitFor(() => expect(llamadas("PATCH")).toHaveLength(1));
      expect(cuerpo("PATCH")).toEqual({ id: 15, accion: "SALIR" });
    });

    it("muestra el error del servidor al marcar la salida y no cierra", async () => {
      fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
        if (url.startsWith("/api/portal-proveedor/entregas/cargas?Id=15")) return respuesta(hoja);
        if (init?.method === "PATCH") return respuesta({ error: { message: "La carga ya salió" } }, 409);
        return respuesta({});
      });
      const user = userEvent.setup();
      renderDetalle();
      await screen.findByRole("heading", { name: "Carga N.º 15" });

      await user.click(screen.getByRole("button", { name: "Salió" }));
      await user.click(within(screen.getByTestId("modal")).getByRole("button", { name: "Salió" }));

      expect(await screen.findByRole("alert")).toHaveTextContent("La carga ya salió");
    });

    it("sin paradas no se puede marcar la salida", async () => {
      hoja = { ...armarHoja("ARMADO"), paradas: [] };
      renderDetalle();
      await screen.findByRole("heading", { name: "Carga N.º 15" });

      expect(screen.getByRole("button", { name: "Salió" })).toBeDisabled();
    });

    it("no hay 'Cerrar carga' hasta que la carga sale", async () => {
      renderDetalle();
      await screen.findByRole("heading", { name: "Carga N.º 15" });

      expect(screen.queryByRole("button", { name: "Cerrar carga" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Cerrar carga" })).not.toBeInTheDocument();
    });
  });

  describe("carga en curso", () => {
    beforeEach(() => {
      hoja = armarHoja("EN_CURSO");
      hoja.paradas[1].resultado = "ENTREGADO";
    });

    it("no se puede reordenar ni quitar, y no hay 'Salió'", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await screen.findByRole("heading", { name: "Carga N.º 15" });
      await user.click(screen.getByRole("tab", { name: /paradas/i }));

      expect(screen.queryByRole("button", { name: "Salió" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /quitar/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /subir la parada/i })).not.toBeInTheDocument();
    });

    it("'Marcar' abre el formulario de la parada con 'Cobrar $…'", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await screen.findByRole("heading", { name: "Carga N.º 15" });
      await user.click(screen.getByRole("tab", { name: /paradas/i }));

      await user.click(screen.getByRole("button", { name: "Marcar la parada 1" }));

      const modal = screen.getByTestId("modal");
      expect(within(modal).getByText("Marcar la parada")).toBeInTheDocument();
      expect(within(modal).getByText(/PED-000031 · Almacén Don Pepe/)).toBeInTheDocument();
      expect(within(modal).getByText(/Contra entrega · Cobrar \$124\.630/)).toBeInTheDocument();
    });

    it("con la recepción de la tienda (SPEC-PROV-009): la parada dice 'La tienda confirmó 30 de 34' y 'Marcar' abre el parcial precargado", async () => {
      hoja.paradas[0].recepcionTienda = {
        fecha: "2026-12-05T15:00:00.000Z",
        renglones: [
          { detalleId: 11, cantidadRecibida: 20, motivo: "ROTURA" },
          { detalleId: 12, cantidadRecibida: 10, motivo: null },
        ],
      };
      const user = userEvent.setup();
      renderDetalle();
      await screen.findByRole("heading", { name: "Carga N.º 15" });
      await user.click(screen.getByRole("tab", { name: /paradas/i }));

      expect(screen.getByTestId("tienda-confirmo-1")).toHaveTextContent("La tienda confirmó 30 de 34");
      // La parada que la tienda no confirmó no dice nada
      expect(screen.queryByTestId("tienda-confirmo-2")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Marcar la parada 1" }));

      const modal = within(screen.getByTestId("modal"));
      expect(modal.getByRole("radio", { name: "Entregado parcial" })).toBeChecked();
      expect(modal.getByLabelText("Entregó de Coca-Cola")).toHaveValue("20");
      expect(modal.getByTestId("tienda-confirmo-11")).toHaveTextContent("La tienda confirmó 20 de 24");
      expect(modal.getByRole("radio", { name: "No entregado" })).toBeDisabled();
    });

    it("el parcial usa los renglones de la hoja, sin ir al pedido", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await screen.findByRole("heading", { name: "Carga N.º 15" });
      await user.click(screen.getByRole("tab", { name: /paradas/i }));
      await user.click(screen.getByRole("button", { name: "Marcar la parada 1" }));

      await user.click(screen.getByRole("radio", { name: "Entregado parcial" }));

      expect(screen.getByLabelText("Entregó de Coca-Cola")).toHaveValue("24");
      expect(screen.getByLabelText("Entregó de Sprite")).toHaveValue("10");
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/portal-proveedor/pedidos"))).toBe(false);
    });

    it("'Corregir' deshace el resultado de una parada marcada", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await screen.findByRole("heading", { name: "Carga N.º 15" });
      await user.click(screen.getByRole("tab", { name: /paradas/i }));

      await user.click(screen.getByRole("button", { name: "Corregir la parada 2" }));

      await waitFor(() => expect(llamadas("PATCH")).toHaveLength(1));
      expect(cuerpo("PATCH")).toEqual({ accion: "CORREGIR", paradaId: 2 });
    });

    it("si no se puede corregir muestra el motivo del servidor", async () => {
      fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
        if (url.startsWith("/api/portal-proveedor/entregas/cargas?Id=15")) return respuesta(hoja);
        if (init?.method === "PATCH") {
          return respuesta({ error: { message: "La parada generó una nota de crédito: no se puede deshacer" } }, 409);
        }
        return respuesta({});
      });
      const user = userEvent.setup();
      renderDetalle();
      await screen.findByRole("heading", { name: "Carga N.º 15" });
      await user.click(screen.getByRole("tab", { name: /paradas/i }));
      await user.click(screen.getByRole("button", { name: "Corregir la parada 2" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "No se pudo corregir la parada",
            description: "La parada generó una nota de crédito: no se puede deshacer",
            color: "danger",
          }),
        ),
      );
    });

    it("'Cerrar carga' lleva a la pestaña con una fila por parada", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await screen.findByRole("heading", { name: "Carga N.º 15" });

      await user.click(screen.getByRole("button", { name: "Cerrar carga" }));

      const cierre = await screen.findByTestId("cerrar-carga");
      expect(within(cierre).getByTestId("fila-cierre-1")).toBeInTheDocument();
      expect(within(cierre).getByTestId("fila-cierre-2")).toBeInTheDocument();
      expect(within(cierre).getByTestId("totales-carga")).toBeInTheDocument();
    });
  });

  it("sin permiso de escritura solo se mira: no hay 'Salió' ni acciones sobre las paradas", async () => {
    usuario.puedeEscribir = false;
    const user = userEvent.setup();
    renderDetalle();
    await screen.findByRole("heading", { name: "Carga N.º 15" });
    await user.click(screen.getByRole("tab", { name: /paradas/i }));

    expect(screen.queryByRole("button", { name: "Salió" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /quitar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /agregar pedidos/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /imprimir a4/i })).toBeInTheDocument();
  });

  it("una carga que no existe muestra el error y permite reintentar", async () => {
    fetchMock.mockImplementation(async () => respuesta({ error: { message: "Carga no encontrada" } }, 404));
    renderDetalle();

    expect(await screen.findByRole("alert")).toHaveTextContent("Carga no encontrada");
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});
