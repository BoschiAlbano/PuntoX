/**
 * Estado fiscal, historial y resolución en el detalle del comprobante
 * (SPEC-FISC-003 T13): chip de los 8 estados y permisos de cada sección.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useConfiguracion", () => ({ useConfiguracion: vi.fn() }));
vi.mock("@/store/useUserStore", () => ({ useUserStore: vi.fn() }));
vi.mock("react-to-print", () => ({ useReactToPrint: () => vi.fn() }));
vi.mock("@/components/comprobantes/NotaDebitoModal", () => ({ default: () => null }));
vi.mock("@/components/comprobantes/NotaCreditoModal", () => ({ default: () => null }));

import { useConfiguracion } from "@/hooks/useConfiguracion";
import { useUserStore } from "@/store/useUserStore";
import { ESTADOS_VISIBLES_FISCALES } from "@/lib/facturacion/estadoVisible";
import ComprobanteDetalleScreen from "./ComprobanteDetalleScreen";

const TIPO_FACTURA_B = 2;
const TIPO_PRESUPUESTO = 4;

function detalle(cambios: Record<string, unknown> = {}) {
  return {
    Id: 10,
    Numero: 12,
    TipoComprobante: TIPO_FACTURA_B,
    Fecha: "2026-12-01T12:00:00.000Z",
    SubTotal: "100",
    Descuento: "0",
    Total: "100",
    DetalleComprobante: [
      { Id: 1, Cantidad: 1, Descripcion: "Coca Cola", Precio: "100", SubTotal: "100", Costo: "50", Iva: 21 },
    ],
    FormaPago: [{ Id: 1, TipoPago: 1, Monto: "100" }],
    cliente: null,
    FacturaElectronica: null,
    ...cambios,
  };
}

const feConEstado = (Estado: string, extra: Record<string, unknown> = {}) => ({
  Estado,
  EstadoTecnico: null,
  CAE: null,
  PuntoVenta: 3,
  CbteNumero: 125,
  ...extra,
});

function usuario(
  permissions: string[],
  roles: { isAdministrador?: boolean; isSuperAdmin?: boolean } = {},
) {
  vi.mocked(useUserStore).mockReturnValue({
    isAdministrador: false,
    isSuperAdmin: false,
    permissions,
    hasPermission: () => false,
    ...roles,
  } as any);
}

function renderPantalla(comprobante: Record<string, unknown>, intentos: unknown[] = []) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes("/intentos")) {
      return {
        ok: true,
        json: async () => ({
          comprobanteId: 10,
          estadoVisible: comprobante.estadoVisible ?? "No",
          intentos,
        }),
      };
    }
    if (init?.method === "POST") return { ok: true, json: async () => ({}) };
    return { ok: true, json: async () => comprobante };
  });
  vi.stubGlobal("fetch", fetchMock);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ComprobanteDetalleScreen id={10} />
    </QueryClientProvider>,
  );
  return fetchMock;
}

const urlsLlamadas = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map((c) => String(c[0]));

describe("ComprobanteDetalleScreen: estado fiscal", () => {
  beforeEach(() => {
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: { cuit: "30-99999999-9", observacionPieFactura: "" },
    } as any);
    usuario([]);
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("chip desde estadoVisible", () => {
    it.each(ESTADOS_VISIBLES_FISCALES.filter((e) => e !== "No aplica"))(
      "muestra '%s' como lo manda la API, no el estado binario de la FE",
      async (estado) => {
        renderPantalla(
          detalle({
            estadoVisible: estado,
            // El estado binario de la FE no debe aparecer en pantalla
            FacturaElectronica: feConEstado("PENDIENTE"),
          }),
        );
        const chip = await screen.findByTestId("estado-fiscal-chip");
        expect(chip).toHaveAttribute("data-estado", estado);
        expect(chip).toHaveTextContent(estado);
        expect(screen.queryByText("PENDIENTE")).not.toBeInTheDocument();
      },
    );

    it("sin estadoVisible en la respuesta lo deriva de la factura electrónica", async () => {
      renderPantalla(
        detalle({
          FacturaElectronica: feConEstado("AUTORIZADO", {
            CAE: "70123456789012",
            CAEFchVto: "2026-12-20T00:00:00.000Z",
          }),
        }),
      );
      expect(await screen.findByTestId("estado-fiscal-chip")).toHaveAttribute("data-estado", "Sí");
      expect(screen.getByText("70123456789012")).toBeInTheDocument();
    });

    it("factura sin FE todavía: muestra 'No'", async () => {
      renderPantalla(detalle({ estadoVisible: "No" }));
      expect(await screen.findByTestId("estado-fiscal-chip")).toHaveAttribute("data-estado", "No");
    });

    it("'No aplica' sin FE: no muestra la tarjeta fiscal ni el historial", async () => {
      renderPantalla(
        detalle({ TipoComprobante: TIPO_PRESUPUESTO, estadoVisible: "No aplica" }),
      );
      await screen.findByText("Detalle de Ítems");
      expect(screen.queryByTestId("estado-fiscal-chip")).not.toBeInTheDocument();
      expect(screen.queryByText("Historial fiscal")).not.toBeInTheDocument();
    });

    it("rechazada: sigue mostrando el motivo de ARCA", async () => {
      renderPantalla(
        detalle({
          estadoVisible: "Rechazada",
          FacturaElectronica: feConEstado("RECHAZADO", { Observaciones: "CUIT inválido" }),
        }),
      );
      expect(await screen.findByText("CUIT inválido")).toBeInTheDocument();
      expect(screen.getByTestId("estado-fiscal-chip")).toHaveAttribute("data-estado", "Rechazada");
    });
  });

  describe("historial fiscal y permisos", () => {
    const base = () =>
      detalle({ estadoVisible: "Por verificar", FacturaElectronica: feConEstado("PENDIENTE") });

    it("con comprobantes:get muestra el historial y lo pide a la API", async () => {
      usuario(["comprobantes:get"]);
      const fetchMock = renderPantalla(base(), [
        {
          id: 1,
          intentoNumero: 1,
          tipoAccion: "SOLICITUD_INICIAL",
          esRegistroAccion: false,
          estadoIntento: "RESULTADO_INCIERTO",
          puntoVenta: 3,
          cbteNumero: 125,
          mensaje: "Timeout",
          motivo: null,
          usuarioId: null,
          creadoEn: "2026-12-10T15:00:00.000Z",
          eventos: [],
        },
      ]);
      expect(await screen.findByText("Historial fiscal")).toBeInTheDocument();
      expect(await screen.findByTestId("intento-fiscal")).toBeInTheDocument();
      expect(urlsLlamadas(fetchMock)).toContain("/api/facturacion/electronica/10/intentos");
      // Con comprobantes:get también puede verificar en ARCA
      expect(screen.getByRole("button", { name: /Verificar en ARCA/ })).toBeInTheDocument();
    });

    it("sin comprobantes:get no muestra ni pide el historial", async () => {
      usuario(["ventas:get"]);
      const fetchMock = renderPantalla(base());
      await screen.findByTestId("estado-fiscal-chip");
      expect(screen.queryByText("Historial fiscal")).not.toBeInTheDocument();
      expect(urlsLlamadas(fetchMock).some((u) => u.includes("/intentos"))).toBe(false);
    });

    it("administrador lo ve sin permisos explícitos", async () => {
      usuario([], { isAdministrador: true });
      renderPantalla(base());
      expect(await screen.findByText("Historial fiscal")).toBeInTheDocument();
    });
  });

  describe("Resolver inconsistencia", () => {
    const inconsistente = () =>
      detalle({ estadoVisible: "Inconsistente", FacturaElectronica: feConEstado("PENDIENTE") });

    it("con facturacion_supervision:set y estado Inconsistente: abre el modal", async () => {
      usuario(["comprobantes:get", "facturacion_supervision:set"]);
      renderPantalla(inconsistente());
      await userEvent.click(await screen.findByRole("button", { name: /Resolver inconsistencia/ }));
      expect(await screen.findByLabelText(/Motivo/)).toBeInTheDocument();
      expect(screen.getByText(/Volver a verificar en ARCA/)).toBeInTheDocument();
    });

    it("administrador también puede resolver", async () => {
      usuario([], { isSuperAdmin: true });
      renderPantalla(inconsistente());
      expect(
        await screen.findByRole("button", { name: /Resolver inconsistencia/ }),
      ).toBeInTheDocument();
    });

    it("sin facturacion_supervision:set no aparece (aunque tenga comprobantes:set)", async () => {
      usuario(["comprobantes:get", "comprobantes:set", "facturacion:set", "facturacion_supervision:get"]);
      renderPantalla(inconsistente());
      await screen.findByTestId("estado-fiscal-chip");
      expect(screen.queryByRole("button", { name: /Resolver inconsistencia/ })).not.toBeInTheDocument();
    });

    it("con el permiso pero en otro estado no aparece", async () => {
      usuario(["comprobantes:get", "facturacion_supervision:set"]);
      renderPantalla(
        detalle({ estadoVisible: "Por verificar", FacturaElectronica: feConEstado("PENDIENTE") }),
      );
      await screen.findByTestId("estado-fiscal-chip");
      await waitFor(() => expect(screen.getByText("Historial fiscal")).toBeInTheDocument());
      expect(screen.queryByRole("button", { name: /Resolver inconsistencia/ })).not.toBeInTheDocument();
    });
  });
});
