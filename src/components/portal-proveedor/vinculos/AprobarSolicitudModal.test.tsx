/**
 * Modal de aprobación de una solicitud de vínculo (SPEC-PROV-003, D8, D10, D13, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AprobarSolicitudModal } from "./AprobarSolicitudModal";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    addToast,
    // El modal real anima y usa portales: acá solo importa lo que se le pasa
    Modal: ({ children, isOpen, placement, backdrop }: any) =>
      isOpen ? (
        <div data-testid="modal" data-placement={placement} data-backdrop={backdrop}>
          {typeof children === "function" ? children(() => {}) : children}
        </div>
      ) : null,
    ModalContent: ({ children }: any) => (
      <div>{typeof children === "function" ? children(() => {}) : children}</div>
    ),
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

const tienda = {
  nombre: "Almacén Don Pepe",
  tenantId: 3,
  razonSocial: "Don Pepe S.R.L.",
  nombreFantasia: "Almacén Don Pepe",
  cuit: "20123456786",
  direccion: "Belgrano 100",
  localidad: "Rosario",
  condicionIva: "Responsable Inscripto",
  telefono: "341 555-1234",
  email: "pepe@tienda.test",
  sucursalEntrega: { id: 1, nombre: "Casa Central", direccion: "Belgrano 100" },
};

const detalleBase = {
  id: 7,
  estado: "PENDIENTE",
  origen: "SOLICITUD",
  mensajeSolicitud: "Quiero comprarles",
  motivoEstado: null,
  fechaSolicitud: "2026-12-15T12:00:00.000Z",
  fechaEstado: "2026-12-15T12:00:00.000Z",
  tienda,
  cliente: null,
  clientesSugeridos: [{ id: 5, nombre: "Don Pepe S.R.L.", mail: "pepe@cliente.test" }],
};

const fetchMock = vi.fn();
let detalle: unknown;
let respuestaPatch: () => Response;

function json(cuerpo: unknown, status = 200): Response {
  return { ok: status < 400, status, json: async () => cuerpo } as Response;
}

function errorApi(status: number, message: string, details?: unknown): Response {
  return json({ error: { code: "X", message, ...(details ? { details } : {}) } }, status);
}

const patches = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === "PATCH")
    .map(([, init]) => JSON.parse(init.body));

function renderModal(onClose = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <AprobarSolicitudModal vinculoId={7} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

describe("AprobarSolicitudModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    detalle = detalleBase;
    respuestaPatch = () =>
      json({ id: 7, estado: "APROBADO", cliente: { id: 5, nombre: "Don Pepe" }, clienteCreado: false });
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return respuestaPatch();
      if (url.startsWith("/api/portal-proveedor/vinculos?Id=")) return json(detalle);
      if (url === "/api/listas-precios") {
        return json({ data: [{ Id: 2, Nombre: "Mayorista" }] });
      }
      return json([]);
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("es un modal centrado y opaco", async () => {
    renderModal();
    const modal = await screen.findByTestId("modal");
    expect(modal).toHaveAttribute("data-placement", "center");
    expect(modal).toHaveAttribute("data-backdrop", "opaque");
  });

  it("muestra los datos de la tienda (D10) y la sucursal de entrega", async () => {
    renderModal();
    expect(await screen.findByText("Don Pepe S.R.L.", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("20-12345678-6")).toBeInTheDocument();
    expect(screen.getByText("Rosario")).toBeInTheDocument();
    expect(screen.getByText("pepe@tienda.test")).toBeInTheDocument();
    expect(screen.getByText("Casa Central · Belgrano 100")).toBeInTheDocument();
    expect(screen.getByText("Quiero comprarles")).toBeInTheDocument();
  });

  it("propone el cliente sugerido y 'Crear cliente nuevo'", async () => {
    renderModal();
    const sugerido = await screen.findByRole("radio", { name: /don pepe s\.r\.l\./i });
    const crear = screen.getByRole("radio", { name: /crear cliente nuevo/i });
    expect(sugerido).toBeChecked();
    expect(crear).not.toBeChecked();
  });

  it("aprobar con el sugerido manda personaClienteId y ninguna condición si no se tocó nada", async () => {
    const onClose = renderModal();
    await screen.findByRole("radio", { name: /don pepe s\.r\.l\./i });

    await userEvent.setup().click(screen.getByRole("button", { name: "Aprobar" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(patches()).toEqual([
      { id: 7, accion: "APROBAR", cliente: { personaClienteId: 5 } },
    ]);
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Solicitud aprobada", color: "success" }),
    );
  });

  it("sin sugeridos propone crear el cliente, con las condiciones elegidas", async () => {
    detalle = { ...detalleBase, clientesSugeridos: [] };
    respuestaPatch = () =>
      json({ id: 7, estado: "APROBADO", cliente: { id: 9, nombre: "Don Pepe" }, clienteCreado: true });
    const user = userEvent.setup();
    const onClose = renderModal();
    expect(await screen.findByRole("radio", { name: /crear cliente nuevo/i })).toBeChecked();

    await user.click(screen.getByRole("switch", { name: /cuenta corriente/i }));
    await user.type(screen.getByLabelText(/plazo de pago/i), "30");
    await user.click(screen.getByRole("button", { name: "Aprobar" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(patches()).toEqual([
      {
        id: 7,
        accion: "APROBAR",
        cliente: { crear: {} },
        condiciones: { activarCtaCte: true, diasPlazoPago: 30 },
      },
    ]);
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Solicitud aprobada",
        description: expect.stringContaining("Se creó el cliente"),
      }),
    );
  });

  it("el plazo de pago está deshabilitado sin cuenta corriente", async () => {
    renderModal();
    await screen.findByRole("radio", { name: /crear cliente nuevo/i });

    expect(screen.getByLabelText(/plazo de pago/i)).toBeDisabled();

    await userEvent.setup().click(screen.getByRole("switch", { name: /cuenta corriente/i }));
    expect(screen.getByLabelText(/plazo de pago/i)).toBeEnabled();
  });

  it("al cambiar a 'Crear cliente nuevo' manda crear en vez del cliente sugerido", async () => {
    const user = userEvent.setup();
    const onClose = renderModal();
    await screen.findByRole("radio", { name: /don pepe s\.r\.l\./i });

    await user.click(screen.getByRole("radio", { name: /crear cliente nuevo/i }));
    await user.click(screen.getByRole("button", { name: "Aprobar" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(patches()[0].cliente).toEqual({ crear: {} });
  });

  it("si faltan datos de la tienda los pide y reintenta con ellos (D13)", async () => {
    detalle = { ...detalleBase, clientesSugeridos: [] };
    let intento = 0;
    respuestaPatch = () => {
      intento += 1;
      return intento === 1
        ? errorApi(400, "Completá el mail, la localidad y la condición IVA de la tienda", {
            faltan: ["mail"],
          })
        : json({ id: 7, estado: "APROBADO", cliente: { id: 9, nombre: "Pepe" }, clienteCreado: true });
    };
    const user = userEvent.setup();
    const onClose = renderModal();
    await screen.findByRole("radio", { name: /crear cliente nuevo/i });

    await user.click(screen.getByRole("button", { name: "Aprobar" }));

    const mail = await screen.findByLabelText(/email del cliente/i);
    expect(screen.getByText(/le faltan datos para crear el cliente/i)).toBeInTheDocument();
    // Hasta completar el mail no se puede volver a aprobar
    expect(screen.getByRole("button", { name: "Aprobar" })).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();

    await user.type(mail, "pepe@tienda.test");
    await user.click(screen.getByRole("button", { name: "Aprobar" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(patches()).toEqual([
      { id: 7, accion: "APROBAR", cliente: { crear: {} } },
      { id: 7, accion: "APROBAR", cliente: { crear: { mail: "pepe@tienda.test" } } },
    ]);
  });

  it("pide localidad y condición IVA cuando la API los reclama", async () => {
    detalle = { ...detalleBase, clientesSugeridos: [] };
    respuestaPatch = () =>
      errorApi(400, "Completá …", { faltan: ["localidadId", "condicionIvaId"] });
    renderModal();
    await screen.findByRole("radio", { name: /crear cliente nuevo/i });

    await userEvent.setup().click(screen.getByRole("button", { name: "Aprobar" }));

    expect(await screen.findByRole("button", { name: /condición iva/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /provincia/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /localidad/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/email del cliente/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aprobar" })).toBeDisabled();
  });

  it("muestra el 409 de mail repetido y deja el modal abierto", async () => {
    detalle = { ...detalleBase, clientesSugeridos: [] };
    respuestaPatch = () =>
      errorApi(409, "Ya tenés un cliente con ese mail: asociá la solicitud a ese cliente");
    const onClose = renderModal();
    await screen.findByRole("radio", { name: /crear cliente nuevo/i });

    await userEvent.setup().click(screen.getByRole("button", { name: "Aprobar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ya tenés un cliente con ese mail: asociá la solicitud a ese cliente",
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("al asociar un cliente solo manda las condiciones que se tocaron", async () => {
    const user = userEvent.setup();
    const onClose = renderModal();
    await screen.findByRole("radio", { name: /don pepe s\.r\.l\./i });

    await user.click(screen.getByRole("switch", { name: /cuenta corriente/i }));
    await user.click(screen.getByRole("button", { name: "Aprobar" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(patches()[0]).toEqual({
      id: 7,
      accion: "APROBAR",
      cliente: { personaClienteId: 5 },
      condiciones: { activarCtaCte: true },
    });
  });
});
