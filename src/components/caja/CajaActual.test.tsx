/**
 * CajaActual (SPEC-CAJA-001 T16): botones según las capacidades del backend,
 * flujo de cierre ordinario / excepcional y resumen sin sumas en el front.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQueryClient } from "@/test/render";
import CajaActual from "./CajaActual";
import { CajaApiError } from "@/hooks/useCaja";
import {
  cajaAbierta,
  capacidades,
  resumenLedger,
  sesion,
} from "@/test/cajaFixtures";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
// Se conservan CajaApiError y pendientesDeError reales: el modal de cierre los usa.
vi.mock("@/hooks/useCaja", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useCaja")>("@/hooks/useCaja");
  return { ...actual, useCaja: vi.fn() };
});
vi.mock("@/hooks/useGastos", () => ({
  useGastos: vi.fn(),
}));
vi.mock("@/hooks/useConfiguracion", () => ({
  useConfiguracion: () => ({ configuracion: { nombreFantasia: "Kiosco" }, fiscal: null }),
}));
vi.mock("@/hooks/usePlanFeatures", () => ({
  usePlanFeatures: () => ({ tieneAFIP: false }),
}));
vi.mock("react-to-print", () => ({
  useReactToPrint: () => vi.fn(),
}));

import { useCaja } from "@/hooks/useCaja";
import { useGastos } from "@/hooks/useGastos";

const cerrarCaja = vi.fn();

type EstadoHook = {
  cajaActual: any;
  sesion: any;
  resumenFinanciero: any;
  listaMovimientos: any;
};

function mockUseCaja(estado: Partial<EstadoHook> = {}, extra: Record<string, unknown> = {}) {
  vi.mocked(useCaja).mockReturnValue({
    cajaActual: cajaAbierta(),
    sesion: null,
    resumenFinanciero: resumenLedger(),
    listaMovimientos: null,
    isLoading: false,
    isFetching: false,
    isOpening: false,
    isClosing: false,
    isCajaAbierta: true,
    abrirCaja: vi.fn(),
    cerrarCaja,
    refetch: vi.fn(),
    fetchDetalleComprobante: vi.fn(),
    ...estado,
    ...extra,
  } as any);
}

const sesionResponsable = () =>
  sesion({
    esResponsable: true,
    capacidades: capacidades({ operar: true, cerrarOrdinariamente: true }),
  });
const sesionOperador = () =>
  sesion({ capacidades: capacidades({ operar: true }) });
const sesionSupervisor = () =>
  sesion({
    capacidades: capacidades({ operar: false, cerrarExcepcionalmente: true }),
  });

const botonCerrar = () => screen.queryByRole("button", { name: "Cerrar Caja" });
const botonExcepcional = () => screen.queryByRole("button", { name: "Cierre excepcional" });

describe("CajaActual", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve([]) }),
    );
    mockUseCaja({ cajaActual: null, isCajaAbierta: false });
    vi.mocked(useGastos).mockReturnValue({
      conceptosGasto: [],
      agregarGasto: vi.fn(),
      editarGasto: vi.fn(),
      eliminarGasto: vi.fn(),
      agregarConceptoGasto: vi.fn(),
      isAddingGasto: false,
      isEditingGasto: false,
      isDeletingGasto: false,
      isAddingConcepto: false,
    } as any);
  });

  it("renderiza sin crash y muestra opción de abrir caja cuando no hay caja abierta", () => {
    renderWithQueryClient(<CajaActual />);
    expect(screen.getByText(/Abrir Caja/i)).toBeInTheDocument();
  });

  describe("POR_USUARIO", () => {
    it("sin caja propia aunque otros tengan la suya: pide abrir 'mi caja' con el mensaje del catálogo", () => {
      mockUseCaja({
        cajaActual: null,
        isCajaAbierta: false,
        sesion: sesion({
          modalidad: null,
          modalidadCajasAbiertas: "POR_USUARIO",
          responsable: null,
          capacidades: capacidades({ operar: true }),
        }),
      });
      renderWithQueryClient(<CajaActual />);
      expect(screen.getByRole("button", { name: "Abrir mi caja" })).toBeInTheDocument();
      expect(
        screen.getByText("No tenés una caja abierta en esta sucursal. Abrí tu caja para operar."),
      ).toBeInTheDocument();
      expect(screen.queryByText("La caja está cerrada")).toBeNull();
    });

    it("sin ninguna caja abierta en la sucursal: sigue el texto de siempre", () => {
      mockUseCaja({
        cajaActual: null,
        isCajaAbierta: false,
        sesion: sesion({ modalidad: null, modalidadCajasAbiertas: null }),
      });
      renderWithQueryClient(<CajaActual />);
      expect(screen.getByRole("button", { name: "Abrir Caja" })).toBeInTheDocument();
      expect(screen.getByText("La caja está cerrada")).toBeInTheDocument();
    });

    it("al cerrar con pendientes porque quedan otras cajas: avisa con un toast de advertencia", async () => {
      const user = userEvent.setup();
      cerrarCaja.mockResolvedValue({ pendientesNoAsignados: 0, pendientesInformados: 2 });
      mockUseCaja({
        sesion: sesion({
          modalidad: "POR_USUARIO",
          esResponsable: true,
          capacidades: capacidades({ operar: true, cerrarOrdinariamente: true }),
        }),
      });
      renderWithQueryClient(<CajaActual />);

      await user.click(botonCerrar()!);
      await user.type(await screen.findByLabelText("Efectivo contado en la caja"), "6000");
      await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Cobros pendientes en la sucursal",
            color: "warning",
            description: expect.stringContaining("2 cobro(s) pendiente(s)"),
          }),
        ),
      );
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Caja cerrada" }));
    });
  });

  describe("botones según las capacidades del backend", () => {
    it("responsable (cerrarOrdinariamente): ve 'Cerrar Caja' y no el cierre excepcional", () => {
      mockUseCaja({ sesion: sesionResponsable() });
      renderWithQueryClient(<CajaActual />);
      expect(botonCerrar()).toBeInTheDocument();
      expect(botonExcepcional()).toBeNull();
      expect(screen.getByText("Sos la persona responsable")).toBeInTheDocument();
    });

    it("operador compartido no responsable: no ve ningún botón de cierre", () => {
      mockUseCaja({ sesion: sesionOperador() });
      renderWithQueryClient(<CajaActual />);
      expect(botonCerrar()).toBeNull();
      expect(botonExcepcional()).toBeNull();
      expect(screen.getByText("Podés operar en esta caja")).toBeInTheDocument();
    });

    it("supervisor con cerrarExcepcionalmente: ve 'Cierre excepcional' y no 'Cerrar Caja'", () => {
      mockUseCaja({ sesion: sesionSupervisor() });
      renderWithQueryClient(<CajaActual />);
      expect(botonExcepcional()).toBeInTheDocument();
      expect(botonCerrar()).toBeNull();
    });

    it("si el backend da las dos capacidades, manda la ordinaria (no se ofrece excepcional)", () => {
      mockUseCaja({
        sesion: sesion({
          esResponsable: true,
          capacidades: capacidades({ cerrarOrdinariamente: true, cerrarExcepcionalmente: true }),
        }),
      });
      renderWithQueryClient(<CajaActual />);
      expect(botonCerrar()).toBeInTheDocument();
      expect(botonExcepcional()).toBeNull();
    });

    it("no deduce permisos: esResponsable sin la capacidad cerrarOrdinariamente no muestra el cierre", () => {
      mockUseCaja({
        sesion: sesion({
          esResponsable: true,
          capacidades: capacidades({ cerrarOrdinariamente: false }),
        }),
      });
      renderWithQueryClient(<CajaActual />);
      expect(botonCerrar()).toBeNull();
      expect(botonExcepcional()).toBeNull();
    });

    it("sin sesión (todavía no cargó): no ofrece cierre", () => {
      mockUseCaja({ sesion: null });
      renderWithQueryClient(<CajaActual />);
      expect(botonCerrar()).toBeNull();
      expect(botonExcepcional()).toBeNull();
    });

    it("sesión suspendida: muestra el aviso y, para el supervisor, el cierre excepcional", () => {
      mockUseCaja({
        sesion: sesion({
          suspendida: true,
          capacidades: capacidades({ operar: false, cerrarExcepcionalmente: true }),
        }),
      });
      renderWithQueryClient(<CajaActual />);
      expect(screen.getByText("Sesión suspendida")).toBeInTheDocument();
      expect(screen.getByText(/Caja suspendida: Juan Pérez/)).toBeInTheDocument();
      expect(botonCerrar()).toBeNull();
      expect(botonExcepcional()).toBeInTheDocument();
    });

    it("sesión suspendida sin supervisión: ni cierre ni excepcional, solo el aviso", () => {
      mockUseCaja({
        sesion: sesion({
          suspendida: true,
          capacidades: capacidades({ operar: false }),
        }),
      });
      renderWithQueryClient(<CajaActual />);
      expect(screen.getByText("Sesión suspendida")).toBeInTheDocument();
      expect(botonCerrar()).toBeNull();
      expect(botonExcepcional()).toBeNull();
    });
  });

  describe("cierre ordinario", () => {
    it("abre el modal, manda montoCierre sin cajaId y avisa que se cerró", async () => {
      const user = userEvent.setup();
      cerrarCaja.mockResolvedValue({ pendientesNoAsignados: 0 });
      mockUseCaja({ sesion: sesionResponsable() });
      renderWithQueryClient(<CajaActual />);

      await user.click(botonCerrar()!);
      expect(await screen.findByText("Cierre de Caja")).toBeInTheDocument();
      // Esperado del backend en el modal
      const modal = screen.getByRole("dialog");
      expect(within(modal).getByText("$6.000,00")).toBeInTheDocument();

      await user.type(screen.getByLabelText("Efectivo contado en la caja"), "6000");
      await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));

      await waitFor(() => expect(cerrarCaja).toHaveBeenCalledTimes(1));
      expect(cerrarCaja).toHaveBeenCalledWith({
        montoCierre: 6000,
        motivoDiferencia: undefined,
      });
      expect(cerrarCaja.mock.calls[0][0]).not.toHaveProperty("cajaId");
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Caja cerrada",
            description: "La caja se cerró exitosamente",
            color: "success",
          }),
        ),
      );
    });

    it("con diferencia manda el motivo; sin motivo no llama al PATCH", async () => {
      const user = userEvent.setup();
      cerrarCaja.mockResolvedValue({ pendientesNoAsignados: 0 });
      mockUseCaja({ sesion: sesionResponsable() });
      renderWithQueryClient(<CajaActual />);

      await user.click(botonCerrar()!);
      await user.type(await screen.findByLabelText("Efectivo contado en la caja"), "5900");
      await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));
      expect(cerrarCaja).not.toHaveBeenCalled();

      await user.type(screen.getByLabelText(/Motivo de la diferencia/i), "Faltante de vuelto");
      await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));
      await waitFor(() =>
        expect(cerrarCaja).toHaveBeenCalledWith({
          montoCierre: 5900,
          motivoDiferencia: "Faltante de vuelto",
        }),
      );
    });

    it("si el servidor rechaza el cierre, el modal queda abierto con el error", async () => {
      const user = userEvent.setup();
      cerrarCaja.mockRejectedValue(
        new CajaApiError("hay 2 pendientes", 409, "CONFLICT", {
          codigo: "COBROS_PENDIENTES",
          pendientesCount: 2,
        }),
      );
      mockUseCaja({ sesion: sesionResponsable() });
      renderWithQueryClient(<CajaActual />);

      await user.click(botonCerrar()!);
      await user.type(await screen.findByLabelText("Efectivo contado en la caja"), "6000");
      await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));

      expect(await screen.findByText("2 cobros pendientes")).toBeInTheDocument();
      expect(screen.getByText("Cierre de Caja")).toBeInTheDocument();
      expect(addToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ title: "Caja cerrada" }),
      );
    });

    it("avisa de los cobros pendientes históricos sin sucursal sin bloquear el cierre", async () => {
      const user = userEvent.setup();
      cerrarCaja.mockResolvedValue({ pendientesNoAsignados: 4 });
      mockUseCaja({ sesion: sesionResponsable() });
      renderWithQueryClient(<CajaActual />);

      await user.click(botonCerrar()!);
      await user.type(await screen.findByLabelText("Efectivo contado en la caja"), "6000");
      await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Cobros pendientes sin sucursal",
            color: "warning",
            description: expect.stringContaining("4 cobro(s) pendiente(s)"),
          }),
        ),
      );
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Caja cerrada" }),
      );
    });

    it("avisa de los pendientes de la sucursal que dejó un cierre excepcional (V11)", async () => {
      const user = userEvent.setup();
      cerrarCaja.mockResolvedValue({ pendientesNoAsignados: 0, pendientesExceptuados: 2 });
      mockUseCaja({ sesion: sesionResponsable() });
      renderWithQueryClient(<CajaActual />);

      await user.click(botonCerrar()!);
      await user.type(await screen.findByLabelText("Efectivo contado en la caja"), "6000");
      await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Cobros pendientes sin resolver",
            color: "warning",
            description: expect.stringContaining("2 cobro(s) pendiente(s)"),
          }),
        ),
      );
    });
  });

  describe("cierre excepcional", () => {
    it("exige el motivo y manda cajaId + motivoCierreExcepcional", async () => {
      const user = userEvent.setup();
      cerrarCaja.mockResolvedValue({ pendientesNoAsignados: 0 });
      mockUseCaja({ sesion: sesionSupervisor() });
      renderWithQueryClient(<CajaActual />);

      await user.click(botonExcepcional()!);
      const modal = await screen.findByRole("dialog");
      expect(within(modal).getByRole("note")).toHaveTextContent(
        "Vas a cerrar la caja de Juan Pérez como supervisión",
      );

      await user.type(screen.getByLabelText("Efectivo contado en la caja"), "6000");
      await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));
      expect(cerrarCaja).not.toHaveBeenCalled();

      await user.type(
        screen.getByLabelText(/Motivo del cierre excepcional/i),
        "Responsable ausente",
      );
      await user.click(screen.getByRole("button", { name: /Confirmar Cierre/i }));

      await waitFor(() => expect(cerrarCaja).toHaveBeenCalledTimes(1));
      expect(cerrarCaja).toHaveBeenCalledWith({
        montoCierre: 6000,
        motivoDiferencia: undefined,
        cajaId: 7,
        motivoCierreExcepcional: "Responsable ausente",
      });
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            description: "La caja se cerró exitosamente (cierre excepcional)",
          }),
        ),
      );
    });
  });

  describe("resumen del backend (sin sumas en el front)", () => {
    it("el esperado y los totales salen del resumenFinanciero, no de los acumuladores de la caja", () => {
      mockUseCaja({
        sesion: sesionResponsable(),
        cajaActual: cajaAbierta({
          // Acumulador "falso": si el front sumara DetalleCaja/Total*, aparecería
          TotalEntradaEfectivo: 77777,
          TotalSalidaEfectivo: 11111,
        }),
      });
      const { container } = renderWithQueryClient(<CajaActual />);
      expect(screen.getAllByText("$6.000,00").length).toBeGreaterThan(0);
      expect(container.textContent).not.toMatch(/77\.777/);
      expect(container.textContent).not.toMatch(/11\.111/);
    });

    it("muestra el aviso de lista truncada pero los importes siguen siendo los del backend", () => {
      mockUseCaja({
        sesion: sesionResponsable(),
        listaMovimientos: { total: 120, mostrados: 50, truncada: true },
      });
      renderWithQueryClient(<CajaActual />);
      expect(screen.getByRole("note")).toHaveTextContent(
        "Se listan los últimos 50 de 120 movimientos. Los importes del resumen incluyen todos.",
      );
    });

    it("sin truncar no muestra el aviso", () => {
      mockUseCaja({
        sesion: sesionResponsable(),
        listaMovimientos: { total: 3, mostrados: 3, truncada: false },
      });
      renderWithQueryClient(<CajaActual />);
      expect(screen.queryByText(/Se listan los últimos/)).toBeNull();
    });

    it("la responsable sale de la sesión; muestra el resumen por usuario del backend", () => {
      mockUseCaja({
        sesion: sesion({
          esResponsable: false,
          responsable: { id: 9, nombre: "María Gómez" },
          capacidades: capacidades({ operar: true }),
        }),
      });
      renderWithQueryClient(<CajaActual />);
      expect(screen.getByText(/Abierta por María Gómez/)).toBeInTheDocument();
      expect(screen.getByRole("list", { name: "Entradas y salidas por usuario" })).toBeInTheDocument();
    });
  });
});
