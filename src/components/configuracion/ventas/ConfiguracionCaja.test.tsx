/**
 * Tests de ConfiguracionCaja: selector de modalidad de caja (tres opciones),
 * conflicto 409 y copy de "Separar venta y cobro".
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ConfiguracionCaja } from "./ConfiguracionCaja";
import {
  ConfiguracionApiError,
  useConfiguracion,
} from "@/hooks/useConfiguracion";

vi.mock("@/hooks/useConfiguracion", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useConfiguracion")>(
    "@/hooks/useConfiguracion",
  );
  return { ...actual, useConfiguracion: vi.fn() };
});

// Los catálogos piden sus datos solos: se prueban en CatalogoPagos.test.tsx
vi.mock("./CatalogoPagos", () => ({
  CatalogoPagos: ({ titulo, puedeEditar }: any) => (
    <div data-testid="catalogo">{`${titulo}: ${puedeEditar ? "edita" : "solo mira"}`}</div>
  ),
}));

const estadoUsuario = vi.hoisted(() => ({
  isAdministrador: true,
  isSuperAdmin: false,
  permissions: [] as string[],
}));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: () => estadoUsuario,
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return {
    ...actual,
    addToast: vi.fn(),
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

const configBase = {
  tipoFormaPagoPorDefectoVenta: 1,
  tipoFormaPagoPorDefectoCompra: 1,
  ingresoManualCajaInicial: false,
  puestoCajaSeparado: false,
  activarRetiroDeCaja: false,
  montoMaximoRetiroCaja: 0,
  modalidadCajaPredeterminada: "TURNO_UNICO",
};

function montar(
  configuracion: Record<string, unknown> = configBase,
  saveConfiguracion = vi.fn().mockResolvedValue({}),
) {
  vi.mocked(useConfiguracion).mockReturnValue({
    configuracion,
    saveConfiguracion,
    isSavingConfiguracion: false,
  } as any);
  render(<ConfiguracionCaja />);
  return { saveConfiguracion };
}

describe("ConfiguracionCaja", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    estadoUsuario.isAdministrador = true;
    estadoUsuario.isSuperAdmin = false;
    estadoUsuario.permissions = [];
  });

  it("muestra el selector con las tres modalidades, su explicación y el alcance", () => {
    montar();
    expect(screen.getByRole("radiogroup", { name: /Modalidad de caja del comercio/ })).toBeInTheDocument();
    const porUsuario = screen.getByRole("radio", { name: /Caja por usuario/ });
    expect(porUsuario).not.toBeChecked();
    expect(porUsuario).toBeEnabled();
    expect(screen.getByText(/Cada cajero abre y cierra su propia caja/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Turno único/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Caja compartida/ })).not.toBeChecked();
    expect(screen.getByText(/solamente quien la abrió/)).toBeInTheDocument();
    expect(screen.getByText(/Varios usuarios con permiso de caja/)).toBeInTheDocument();
    expect(
      screen.getByText(/sucursales que usan la modalidad del comercio/),
    ).toBeInTheDocument();
    // Es un selector, no un interruptor.
    expect(screen.queryByRole("switch", { name: /Modalidad de caja/ })).toBeNull();
  });

  it("no ofrece el botón de guardar hasta que hay cambios", () => {
    montar();
    expect(screen.queryByRole("button", { name: /Guardar caja/ })).toBeNull();
  });

  it("al elegir otra modalidad pide confirmar y guarda el valor elegido", async () => {
    const { saveConfiguracion } = montar();
    fireEvent.click(screen.getByRole("radio", { name: /Caja compartida/ }));
    fireEvent.click(screen.getByRole("button", { name: /Guardar caja/ }));

    expect(screen.getByTestId("modal")).toHaveTextContent(
      "Cambiar la modalidad de caja",
    );
    expect(saveConfiguracion).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Confirmar cambio/ }));
    await waitFor(() => expect(saveConfiguracion).toHaveBeenCalledTimes(1));
    const enviado = saveConfiguracion.mock.calls[0][0];
    expect(enviado.modalidadCajaPredeterminada).toBe("COMPARTIDA");
  });

  it("permite elegir Caja por usuario y la guarda tras confirmar", async () => {
    const { saveConfiguracion } = montar();
    fireEvent.click(screen.getByRole("radio", { name: /Caja por usuario/ }));
    fireEvent.click(screen.getByRole("button", { name: /Guardar caja/ }));

    expect(screen.getByTestId("modal")).toHaveTextContent("Caja por usuario");
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cambio/ }));
    await waitFor(() => expect(saveConfiguracion).toHaveBeenCalledTimes(1));
    expect(saveConfiguracion.mock.calls[0][0].modalidadCajaPredeterminada).toBe(
      "POR_USUARIO",
    );
  });

  it("sin cambio de modalidad guarda sin confirmar y sin mandarla", async () => {
    const { saveConfiguracion } = montar();
    fireEvent.click(screen.getByRole("switch", { name: "Ingreso manual de caja inicial" }));
    fireEvent.click(screen.getByRole("button", { name: /Guardar caja/ }));

    expect(screen.queryByTestId("modal")).toBeNull();
    await waitFor(() => expect(saveConfiguracion).toHaveBeenCalledTimes(1));
    const enviado = saveConfiguracion.mock.calls[0][0];
    expect(enviado.ingresoManualCajaInicial).toBe(true);
    expect(enviado).not.toHaveProperty("modalidadCajaPredeterminada");
  });

  it("ante un 409 muestra el mensaje, las sucursales y conserva la elección pendiente", async () => {
    const saveConfiguracion = vi.fn().mockRejectedValue(
      new ConfiguracionApiError(
        "No se puede cambiar la modalidad de caja mientras haya caja abierta en: Centro, Norte.",
        409,
        {
          sucursales: [
            { id: 1, nombre: "Centro" },
            { id: 2, nombre: "Norte" },
          ],
        },
      ),
    );
    montar(configBase, saveConfiguracion);

    fireEvent.click(screen.getByRole("radio", { name: /Caja compartida/ }));
    fireEvent.click(screen.getByRole("button", { name: /Guardar caja/ }));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cambio/ }));

    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent("No se puede cambiar la modalidad de caja");
    expect(alerta).toHaveTextContent("Sucursales con la caja abierta");
    expect(screen.getByText("Centro")).toBeInTheDocument();
    expect(screen.getByText("Norte")).toBeInTheDocument();
    // La elección sigue pendiente y se puede reintentar.
    expect(screen.getByRole("radio", { name: /Caja compartida/ })).toBeChecked();
    expect(screen.getByRole("button", { name: /Guardar caja/ })).toBeInTheDocument();
    expect(screen.queryByTestId("modal")).toBeNull();
  });

  it("una modalidad guardada POR_USUARIO se ve elegida, sin avisos de no disponible", () => {
    montar({ ...configBase, modalidadCajaPredeterminada: "POR_USUARIO" });
    expect(screen.getByRole("radio", { name: /Caja por usuario/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Turno único/ })).not.toBeChecked();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/no está disponible|etapa 1/i)).toBeNull();
  });

  it("el texto de PuestoCajaSeparado dice \"Separar venta y cobro\"", () => {
    montar();
    expect(screen.getByText("Separar venta y cobro")).toBeInTheDocument();
    expect(screen.queryByText("Puesto de caja separado")).toBeNull();
    // El contrato no cambia: el switch sigue guardando puestoCajaSeparado.
    expect(
      screen.getByRole("switch", { name: "Separar venta y cobro" }),
    ).toBeInTheDocument();
  });

  it("quien solo consulta ve la modalidad pero no puede cambiarla", () => {
    estadoUsuario.isAdministrador = false;
    estadoUsuario.permissions = ["configuracion:get"];
    montar();
    expect(screen.getByRole("radio", { name: /Turno único/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Caja compartida/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Caja por usuario/ })).toBeDisabled();
    expect(screen.getByText(/solo quien administra la/)).toBeInTheDocument();
  });

  describe("medios de pago (SPEC-PAGO-001)", () => {
    const medio = (name: string) => screen.getByRole("switch", { name });

    it("muestra los cinco habilitados y guarda los que quedan", async () => {
      const { saveConfiguracion } = montar();
      expect(medio("Cheque")).toBeChecked();
      expect(screen.queryByRole("button", { name: /Guardar caja/ })).toBeNull();
      fireEvent.click(medio("Cheque"));
      fireEvent.click(screen.getByRole("button", { name: /Guardar caja/ }));
      await waitFor(() => expect(saveConfiguracion).toHaveBeenCalledTimes(1));
      expect(saveConfiguracion.mock.calls[0][0].mediosPagoHabilitados).toEqual([1, 2, 5, 4]);
    });

    it("no deja apagar el último", () => {
      montar({ ...configBase, mediosPagoHabilitados: [1] });
      expect(medio("Efectivo")).toBeDisabled();
      expect(medio("Tarjeta")).toBeEnabled();
      expect(screen.getByText(/al menos un medio habilitado/)).toBeInTheDocument();
    });

    it("avisa si el medio por defecto queda deshabilitado, y no lo cambia", async () => {
      const { saveConfiguracion } = montar({ ...configBase, tipoFormaPagoPorDefectoVenta: 2 });
      fireEvent.click(medio("Tarjeta"));
      expect(screen.getByText(/Tarjeta es la forma de pago por defecto en ventas/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Guardar caja/ }));
      await waitFor(() => expect(saveConfiguracion).toHaveBeenCalledTimes(1));
      expect(saveConfiguracion.mock.calls[0][0].tipoFormaPagoPorDefectoVenta).toBe(2);
    });

    it("avisa qué implica quedarse sin cuenta corriente", () => {
      montar();
      fireEvent.click(medio("Cuenta Corriente"));
      expect(screen.getByText(/no se puede vender, comprar ni facturar pedidos a cuenta/)).toBeInTheDocument();
    });

    it("sin permiso para administrar se ve y no se edita", () => {
      estadoUsuario.isAdministrador = false;
      estadoUsuario.permissions = ["configuracion:get"];
      montar();
      expect(medio("Efectivo")).toBeDisabled();
      expect(screen.getByText("Tarjetas: solo mira")).toBeInTheDocument();
      expect(screen.getByText("Plataformas de pago: solo mira")).toBeInTheDocument();
    });
  });
});
