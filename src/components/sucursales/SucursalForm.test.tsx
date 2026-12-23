/**
 * Tests de SucursalForm: modalidad de caja heredada/propia y su envío.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import SucursalForm from "./SucursalForm";

const config = vi.hoisted(() => ({
  configuracion: { modalidadCajaPredeterminada: "COMPARTIDA" } as
    | { modalidadCajaPredeterminada?: string }
    | undefined,
}));
vi.mock("@/hooks/useConfiguracion", () => ({
  useConfiguracion: () => ({ configuracion: config.configuracion }),
}));

vi.mock("@/store/useUserStore", () => ({
  useUserStore: () => ({ updateBranch: vi.fn(), pushBranch: vi.fn() }),
}));

// El selector real busca en /api/localidades con React Query: acá se reemplaza por uno simple
vi.mock("@/components/marketplace/SelectorLocalidad", () => ({
  SelectorLocalidad: ({ value, onChange }: any) => (
    <div>
      <span data-testid="localidad-valor">{value === null ? "ninguna" : String(value)}</span>
      <button type="button" onClick={() => onChange(55)}>
        Elegir Quilmes
      </button>
    </div>
  ),
}));

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen }: any) =>
      isOpen ? (
        <div data-testid="modal">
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

const sucursalHereda = {
  Id: 7,
  nombre: "Centro",
  direccion: null,
  telefono: null,
  esPrincipal: false,
  estaActiva: true,
  modalidadCajaPropia: null,
  modalidadCajaEfectiva: "COMPARTIDA" as const,
  modalidadHeredada: true,
};

const sucursalPropia = {
  ...sucursalHereda,
  modalidadCajaPropia: "TURNO_UNICO" as const,
  modalidadCajaEfectiva: "TURNO_UNICO" as const,
  modalidadHeredada: false,
};

function montar(sucursal: any, onSuccess = vi.fn()) {
  render(
    <SucursalForm
      isOpen
      onClose={vi.fn()}
      sucursal={sucursal}
      onSuccess={onSuccess}
    />,
  );
  return { onSuccess };
}

function cuerpoEnviado(fetchMock: ReturnType<typeof vi.fn>) {
  return JSON.parse(fetchMock.mock.calls[0][1].body);
}

/** Abre el selector de modalidad y elige una opción por su texto. */
function elegirModalidad(texto: RegExp) {
  fireEvent.click(
    screen.getByRole("button", { name: /Modalidad de caja de la sucursal/ }),
  );
  fireEvent.click(within(screen.getByRole("listbox")).getByText(texto));
}

describe("SucursalForm — modalidad de caja", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    config.configuracion = { modalidadCajaPredeterminada: "COMPARTIDA" };
  });

  it("una sucursal que hereda se ve como Heredada con la efectiva del comercio", () => {
    montar(sucursalHereda);
    expect(screen.getByText("Heredada")).toBeInTheDocument();
    expect(screen.getByText("Hoy rige: Caja compartida")).toBeInTheDocument();
  });

  it("una sucursal con modalidad propia se ve como Propia", () => {
    montar(sucursalPropia);
    expect(screen.getByText("Propia")).toBeInTheDocument();
    expect(screen.getByText("Hoy rige: Turno único")).toBeInTheDocument();
  });

  it("ofrece \"Usar la del comercio (X)\" con la modalidad del comercio", () => {
    montar(sucursalPropia);
    elegirModalidad(/Usar la del comercio \(Caja compartida\)/);
    expect(screen.getByText("Heredada")).toBeInTheDocument();
  });

  it("al volver a heredar envía modalidadCaja null", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { onSuccess } = montar(sucursalPropia);

    elegirModalidad(/Usar la del comercio/);
    fireEvent.click(screen.getByRole("button", { name: "Actualizar Cambios" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe("/api/sucursales/7");
    expect(cuerpoEnviado(fetchMock).modalidadCaja).toBeNull();
  });

  it("al elegir una propia envía el valor", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { onSuccess } = montar(sucursalHereda);

    elegirModalidad(/^Turno único$/);
    fireEvent.click(screen.getByRole("button", { name: "Actualizar Cambios" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(cuerpoEnviado(fetchMock).modalidadCaja).toBe("TURNO_UNICO");
  });

  it("ofrece Caja por usuario y la envía al elegirla", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { onSuccess } = montar(sucursalHereda);

    elegirModalidad(/^Caja por usuario$/);
    expect(screen.getByText("Hoy rige: Caja por usuario")).toBeInTheDocument();
    expect(
      screen.getByText(/Cada cajero abre y cierra su propia caja/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Actualizar Cambios" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(cuerpoEnviado(fetchMock).modalidadCaja).toBe("POR_USUARIO");
  });

  it("si la modalidad no cambió no la manda al editar otros datos", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { onSuccess } = montar(sucursalPropia);

    fireEvent.click(screen.getByRole("button", { name: "Actualizar Cambios" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(cuerpoEnviado(fetchMock)).not.toHaveProperty("modalidadCaja");
  });

  it("una sucursal nueva hereda por defecto y manda null", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: () => Promise.resolve({}),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { onSuccess } = montar(null);

    fireEvent.change(screen.getByLabelText(/Nombre de la sucursal/), {
      target: { value: "Norte" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crear Sucursal" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
    expect(cuerpoEnviado(fetchMock).modalidadCaja).toBeNull();
  });

  it("ante un 409 muestra el mensaje claro, bloquea guardar y no cierra el formulario", async () => {
    const mensaje =
      "No se puede cambiar la modalidad de caja de la sucursal mientras tenga la caja abierta. Cerrala y volvé a intentar.";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () =>
        Promise.resolve({ error: { code: "CONFLICT", message: mensaje } }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { onSuccess } = montar(sucursalHereda);

    elegirModalidad(/^Turno único$/);
    fireEvent.click(screen.getByRole("button", { name: "Actualizar Cambios" }));

    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent(mensaje);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Actualizar Cambios" })).toBeDisabled();

    // Cambiar la elección vuelve a habilitar el guardado.
    elegirModalidad(/^Caja compartida$/);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Actualizar Cambios" })).toBeEnabled();
  });

  it("sin acceso a la configuración igual ofrece heredar (sin mostrar el valor)", () => {
    config.configuracion = undefined;
    montar(null);
    expect(screen.getByText("Heredada")).toBeInTheDocument();
    expect(
      screen.getByText("Usa la modalidad del comercio o elegí una propia"),
    ).toBeInTheDocument();
  });
});

// SPEC-PROV-005 D16: el mensaje del servidor al desactivar el depósito de pedidos
describe("SucursalForm — depósito de pedidos (D16)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    config.configuracion = { modalidadCajaPredeterminada: "COMPARTIDA" };
  });

  it("muestra tal cual el 400 de desactivar el depósito de pedidos y no cierra", async () => {
    const mensaje = "Es el depósito de pedidos: cambialo antes en el perfil";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: () =>
        Promise.resolve({ error: { code: "VALIDATION_ERROR", message: mensaje } }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { onSuccess } = montar(sucursalHereda);

    fireEvent.click(screen.getByRole("button", { name: "Actualizar Cambios" }));

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: mensaje, color: "danger" }),
      ),
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

describe("SucursalForm — localidad (SPEC-PROV-007 D3)", () => {
  const conLocalidad = {
    ...sucursalHereda,
    localidadId: 12,
    localidad: { id: 12, nombre: "Lanús", departamento: "Lanús", provincia: "Buenos Aires" },
  };
  const respuestaOk = () =>
    vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({}) });

  beforeEach(() => {
    vi.clearAllMocks();
    config.configuracion = { modalidadCajaPredeterminada: "COMPARTIDA" };
  });

  it("muestra el campo Localidad con la ayuda de la entrega", () => {
    montar(sucursalHereda);
    expect(
      screen.getByText("Tus proveedores la usan para calcular cuándo te entregan"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("localidad-valor")).toHaveTextContent("ninguna");
  });

  it("una sucursal nueva sin localidad manda localidadId null", async () => {
    const fetchMock = respuestaOk();
    vi.stubGlobal("fetch", fetchMock);
    const { onSuccess } = montar(null);

    fireEvent.change(screen.getByLabelText(/Nombre de la sucursal/), {
      target: { value: "Norte" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crear Sucursal" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(cuerpoEnviado(fetchMock).localidadId).toBeNull();
  });

  it("al elegir una localidad la manda como localidadId", async () => {
    const fetchMock = respuestaOk();
    vi.stubGlobal("fetch", fetchMock);
    const { onSuccess } = montar(sucursalHereda);

    fireEvent.click(screen.getByRole("button", { name: "Elegir Quilmes" }));
    fireEvent.click(screen.getByRole("button", { name: "Actualizar Cambios" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(cuerpoEnviado(fetchMock).localidadId).toBe(55);
  });

  it("al editar muestra la localidad actual con su departamento y provincia", () => {
    montar(conLocalidad);
    expect(screen.getByText("Lanús, Lanús, Buenos Aires")).toBeInTheDocument();
    expect(screen.getByTestId("localidad-valor")).toHaveTextContent("12");
  });

  it("si la localidad no cambió no la manda al editar otros datos", async () => {
    const fetchMock = respuestaOk();
    vi.stubGlobal("fetch", fetchMock);
    const { onSuccess } = montar(conLocalidad);

    fireEvent.click(screen.getByRole("button", { name: "Actualizar Cambios" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(cuerpoEnviado(fetchMock)).not.toHaveProperty("localidadId");
  });

  it("permite quitar la localidad: manda localidadId null", async () => {
    const fetchMock = respuestaOk();
    vi.stubGlobal("fetch", fetchMock);
    const { onSuccess } = montar(conLocalidad);

    fireEvent.click(screen.getByRole("button", { name: "Quitar localidad" }));
    expect(screen.getByTestId("localidad-valor")).toHaveTextContent("ninguna");
    fireEvent.click(screen.getByRole("button", { name: "Actualizar Cambios" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(cuerpoEnviado(fetchMock).localidadId).toBeNull();
  });
});
