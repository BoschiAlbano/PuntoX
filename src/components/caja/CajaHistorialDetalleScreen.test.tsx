/**
 * CajaHistorialDetalleScreen (SPEC-CAJA-001 T16): arqueo guardado, cierre excepcional,
 * LEGACY sin esperado ni diferencia y caja cerrada de solo lectura.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import CajaHistorialDetalleScreen from "./CajaHistorialDetalleScreen";
import {
  cajaAbierta,
  cajaCerradaLegacy,
  cajaCerradaSnapshot,
  filasLedger,
  resumenLedger,
} from "@/test/cajaFixtures";

vi.mock("@/hooks/useCaja", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useCaja")>("@/hooks/useCaja");
  return { ...actual, useCajaByIdQuery: vi.fn() };
});
vi.mock("react-to-print", () => ({
  useReactToPrint: () => vi.fn(),
}));

import { useCajaByIdQuery } from "@/hooks/useCaja";

function mockDetalle(
  detalle: Record<string, unknown> | null,
  estado: { isLoading?: boolean; isError?: boolean; error?: Error | null } = {},
) {
  vi.mocked(useCajaByIdQuery).mockReturnValue({
    data: detalle,
    isLoading: false,
    isError: false,
    error: null,
    ...estado,
  } as any);
}

const resumenSnapshot = (extra: Record<string, unknown> = {}) => ({
  origen: "SNAPSHOT",
  version: 1,
  montoInicial: "1000.00",
  montoCierre: "5890.00",
  filas: filasLedger,
  efectivoEsperado: "5990.00",
  cuentaCorriente: null,
  ...extra,
});

const seccion = (nombre: string) => screen.getByRole("region", { name: nombre });
const sinSeccion = (nombre: string) => screen.queryByRole("region", { name: nombre });

describe("CajaHistorialDetalleScreen", () => {
  beforeEach(() => vi.clearAllMocks());

  it("consulta la caja por el id recibido", () => {
    mockDetalle({ caja: cajaCerradaSnapshot(), resumenFinanciero: resumenSnapshot() });
    render(<CajaHistorialDetalleScreen id={7} />);
    expect(useCajaByIdQuery).toHaveBeenCalledWith(7);
  });

  describe("caja con snapshot", () => {
    it("muestra el arqueo de los campos guardados: esperado, contado, diferencia y motivo", () => {
      mockDetalle({ caja: cajaCerradaSnapshot(), resumenFinanciero: resumenSnapshot() });
      render(<CajaHistorialDetalleScreen id={7} />);

      const arqueo = within(seccion("Arqueo"));
      expect(arqueo.getByText("Efectivo esperado")).toBeInTheDocument();
      expect(arqueo.getByText("$5.990,00")).toBeInTheDocument();
      expect(arqueo.getByText("Efectivo contado")).toBeInTheDocument();
      expect(arqueo.getByText("$5.890,00")).toBeInTheDocument();
      expect(arqueo.getByText("Faltan $100,00")).toBeInTheDocument();
      expect(arqueo.getByText("Vuelto mal dado")).toBeInTheDocument();
    });

    it("la diferencia sale del campo guardado, no del esperado menos el contado", () => {
      mockDetalle({
        caja: cajaCerradaSnapshot({ DiferenciaCierre: "-250.00" }),
        resumenFinanciero: resumenSnapshot(),
      });
      render(<CajaHistorialDetalleScreen id={7} />);
      expect(within(seccion("Arqueo")).getByText("Faltan $250,00")).toBeInTheDocument();
    });

    it("cierre ordinario: tipo 'Ordinario' y quién cerró", () => {
      mockDetalle({ caja: cajaCerradaSnapshot(), resumenFinanciero: resumenSnapshot() });
      render(<CajaHistorialDetalleScreen id={7} />);
      const arqueo = within(seccion("Arqueo"));
      expect(arqueo.getByText("Tipo de cierre")).toBeInTheDocument();
      expect(arqueo.getByText("Ordinario")).toBeInTheDocument();
      expect(arqueo.getByText("Cerrada por")).toBeInTheDocument();
      expect(arqueo.getByText("Ana López")).toBeInTheDocument();
      expect(arqueo.queryByText("Motivo del cierre excepcional")).toBeNull();
      expect(screen.queryByText("Cierre excepcional")).toBeNull();
    });

    it("cierre excepcional: tipo, supervisor, responsable y motivo; chip en el encabezado", () => {
      mockDetalle({
        caja: cajaCerradaSnapshot({
          TipoCierre: "EXCEPCIONAL",
          MotivoCierreExcepcional: "Responsable ausente",
        }),
        resumenFinanciero: resumenSnapshot(),
      });
      render(<CajaHistorialDetalleScreen id={7} />);

      expect(screen.getByText("Cierre excepcional")).toBeInTheDocument(); // chip del encabezado
      const arqueo = within(seccion("Arqueo"));
      expect(arqueo.getByText("Excepcional")).toBeInTheDocument();
      expect(arqueo.getByText("Cerrada por (supervisión)")).toBeInTheDocument();
      expect(arqueo.getByText("Ana López")).toBeInTheDocument();
      expect(arqueo.getByText("Responsable de la caja")).toBeInTheDocument();
      expect(arqueo.getByText("Juan Pérez")).toBeInTheDocument();
      expect(arqueo.getByText("Motivo del cierre excepcional")).toBeInTheDocument();
      expect(arqueo.getByText("Responsable ausente")).toBeInTheDocument();
    });

    it("sin diferencia: 'Sin diferencia' y no muestra motivo de diferencia", () => {
      mockDetalle({
        caja: cajaCerradaSnapshot({
          MontoCierre: "5990.00",
          DiferenciaCierre: "0.00",
          MotivoDiferencia: null,
        }),
        resumenFinanciero: resumenSnapshot({ montoCierre: "5990.00" }),
      });
      render(<CajaHistorialDetalleScreen id={7} />);
      const arqueo = within(seccion("Arqueo"));
      expect(arqueo.getByText("Sin diferencia")).toBeInTheDocument();
      expect(arqueo.queryByText("Motivo de la diferencia")).toBeNull();
    });

    it("muestra el resumen por medio y por usuario desde las filas del snapshot", () => {
      mockDetalle({ caja: cajaCerradaSnapshot(), resumenFinanciero: resumenSnapshot() });
      render(<CajaHistorialDetalleScreen id={7} />);

      const porMedio = within(seccion("Resumen de la Caja"));
      expect(porMedio.getByText("Efectivo")).toBeInTheDocument();
      expect(porMedio.getByText("$5.000,00")).toBeInTheDocument(); // 5500 - 500 de efectivo
      const porUsuario = within(seccion("Por usuario"));
      expect(porUsuario.getByText("Juan Pérez")).toBeInTheDocument();
      expect(porUsuario.getByText("Ana López")).toBeInTheDocument();
    });

    it("sin resumenFinanciero en la respuesta lee el arqueo y las filas del snapshot de la caja", () => {
      mockDetalle({ caja: cajaCerradaSnapshot(), resumenFinanciero: null });
      render(<CajaHistorialDetalleScreen id={7} />);
      const arqueo = within(seccion("Arqueo"));
      expect(arqueo.getByText("$5.990,00")).toBeInTheDocument();
      expect(arqueo.getByText("Faltan $100,00")).toBeInTheDocument();
    });

    it("el tipo de cierre desconocido en la fila no inventa un tipo", () => {
      mockDetalle({
        caja: cajaCerradaSnapshot({ TipoCierre: null }),
        resumenFinanciero: resumenSnapshot(),
      });
      render(<CajaHistorialDetalleScreen id={7} />);
      const arqueo = within(seccion("Arqueo"));
      expect(arqueo.queryByText("Tipo de cierre")).toBeNull();
      expect(arqueo.queryByText("Cerrada por")).toBeNull();
    });

    it("no suma en el front: un acumulador falso en la caja no aparece como importe del resumen", () => {
      mockDetalle({
        caja: cajaCerradaSnapshot({
          TotalEntradaEfectivo: "77777.00",
          TotalSalidaEfectivo: "88888.00",
          TotalEntradaTarjeta: "99999.00",
        }),
        resumenFinanciero: resumenSnapshot(),
      });
      const { container } = render(<CajaHistorialDetalleScreen id={7} />);
      expect(container.textContent).not.toMatch(/77\.777/);
      expect(container.textContent).not.toMatch(/88\.888/);
      expect(container.textContent).not.toMatch(/99\.999/);
      // Los totales son los de las filas: entradas 10.500, salidas 500
      expect(screen.getByText("$10.500,00")).toBeInTheDocument();
    });
  });

  describe("caja LEGACY (anterior al snapshot)", () => {
    const legacy = () =>
      mockDetalle({
        caja: cajaCerradaLegacy(),
        resumenFinanciero: {
          origen: "LEGACY",
          version: null,
          montoInicial: "1000.00",
          montoCierre: "4321.00",
          acumuladoresLegacy: null,
        },
      });

    it("marca el cierre como legacy y muestra el contado y los acumulados guardados", () => {
      legacy();
      render(<CajaHistorialDetalleScreen id={7} />);

      expect(screen.getByText("Legacy: sin arqueo")).toBeInTheDocument();
      const guardados = within(seccion("Importes guardados"));
      expect(guardados.getByText("Cierre anterior al resumen (legacy)")).toBeInTheDocument();
      expect(guardados.getByText("Efectivo contado")).toBeInTheDocument();
      expect(guardados.getByText("$4.321,00")).toBeInTheDocument();
      const acumulados = within(guardados.getByRole("list", { name: "Acumulados guardados de la caja" }));
      expect(acumulados.getByText("Efectivo")).toBeInTheDocument();
      expect(acumulados.getByText(/\$1\.111,00/)).toBeInTheDocument();
      expect(acumulados.getByText(/\$222,00/)).toBeInTheDocument();
    });

    it("no inventa esperado ni diferencia ni arqueo", () => {
      legacy();
      render(<CajaHistorialDetalleScreen id={7} />);

      expect(sinSeccion("Arqueo")).toBeNull();
      expect(screen.queryByText("Efectivo esperado")).toBeNull();
      expect(screen.queryByText("Diferencia")).toBeNull();
      expect(screen.queryByText(/Sobran|Faltan|Sin diferencia/)).toBeNull();
      expect(
        screen.getByText(/No se calcula el efectivo esperado ni la diferencia/),
      ).toBeInTheDocument();
      // Tampoco hay desglose por medio/usuario reconstruido
      expect(sinSeccion("Por usuario")).toBeNull();
      expect(sinSeccion("Resumen de la Caja")).toBeNull();
    });

    it("avisa que no hay arqueo ni desglose", () => {
      legacy();
      render(<CajaHistorialDetalleScreen id={7} />);
      // El reporte imprimible (oculto) repite el aviso: alcanza con que esté en pantalla.
      const avisos = screen.getAllByText(/Caja cerrada antes del resumen versionado/);
      expect(avisos.length).toBeGreaterThan(0);
    });
  });

  describe("solo lectura", () => {
    it("caja cerrada: rotula 'Cerrada · solo lectura' y no ofrece reabrir, cerrar ni modificar", () => {
      mockDetalle({ caja: cajaCerradaSnapshot(), resumenFinanciero: resumenSnapshot() });
      render(<CajaHistorialDetalleScreen id={7} />);

      expect(screen.getByText("Cerrada · solo lectura")).toBeInTheDocument();
      const botones = screen.getAllByRole("button").map((b) => b.textContent ?? "");
      expect(botones.join(" | ")).not.toMatch(/reabrir|cerrar caja|cierre|editar|modificar|eliminar/i);
      // Lo único que ofrece: volver e imprimir
      expect(screen.getByRole("button", { name: "Volver" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Imprimir Reporte/i })).toBeInTheDocument();
    });

    it("una caja todavía abierta se rotula 'Abierta' y sigue sin acciones de cierre", () => {
      mockDetalle({
        caja: cajaAbierta(),
        resumenFinanciero: resumenLedger(),
      });
      render(<CajaHistorialDetalleScreen id={7} />);
      expect(screen.getByText("Abierta")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /cerrar caja|reabrir/i })).toBeNull();
      // Abierta: el contado y la diferencia se registran al cerrar
      expect(
        screen.getByText("El contado y la diferencia se registran al cerrar la caja."),
      ).toBeInTheDocument();
    });
  });

  describe("estados", () => {
    it("lista truncada: avisa que los importes incluyen todos los movimientos", () => {
      mockDetalle({
        caja: cajaCerradaSnapshot(),
        resumenFinanciero: resumenSnapshot(),
        listaMovimientos: { total: 120, mostrados: 50, truncada: true },
      });
      render(<CajaHistorialDetalleScreen id={7} />);
      expect(screen.getByRole("note")).toHaveTextContent(
        "Se listan los últimos 50 de 120 movimientos. Los importes del resumen incluyen todos.",
      );
    });

    it("error de la API: muestra el mensaje como texto, nunca '[object Object]'", () => {
      mockDetalle(null, { isError: true, error: new Error("No tenés acceso a esta sucursal") });
      render(<CajaHistorialDetalleScreen id={7} />);
      const alerta = screen.getByRole("alert");
      expect(alerta).toHaveTextContent("No tenés acceso a esta sucursal");
      expect(alerta).not.toHaveTextContent("[object Object]");
    });

    it("caja inexistente: 'No se encontró información de la caja.'", () => {
      mockDetalle(null);
      render(<CajaHistorialDetalleScreen id={7} />);
      expect(screen.getByRole("alert")).toHaveTextContent(
        "No se encontró información de la caja.",
      );
    });

    it("cargando: muestra el indicador y no el contenido", () => {
      mockDetalle(null, { isLoading: true });
      render(<CajaHistorialDetalleScreen id={7} />);
      expect(screen.getByText("Cargando detalles de caja...")).toBeInTheDocument();
      expect(screen.queryByText("Historial de Caja")).toBeNull();
    });
  });
});
