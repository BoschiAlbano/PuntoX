/**
 * ConsolidadoCajas (SPEC-CAJA-002 T13): tres bloques rotulados, período y sucursal.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ConsolidadoCajas from "./ConsolidadoCajas";
import { useConsolidadoCajas } from "@/hooks/useSupervisionCaja";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: () => ({
    branches: [
      { Id: "1", Nombre: "Central" },
      { Id: "2", Nombre: "Norte" },
    ],
  }),
}));
vi.mock("@/hooks/useSupervisionCaja", () => ({ useConsolidadoCajas: vi.fn() }));

const medio = (tipoPago: number, entradas: number, salidas: number) => ({
  tipoPago,
  entradas,
  salidas,
  neto: entradas - salidas,
});

const totalesAbiertas = (extra: Record<string, unknown> = {}) => ({
  cantidad: 2,
  fondoInicial: 2000,
  entradasEfectivo: 8000,
  salidasEfectivo: 1000,
  efectivoEsperado: 9000,
  tarjeta: 3000,
  cheque: 0,
  transferencia: 1500,
  totalCaja: 13500,
  porMedio: [medio(1, 8000, 1000)],
  cuentaCorriente: { creditoOtorgado: 700, creditoRecibido: 0 },
  ...extra,
});

const flujos = (extra: Record<string, unknown> = {}) => ({
  cantidadFormasPago: 4,
  entradas: 20000,
  salidas: 2500,
  neto: 17500,
  efectivoNeto: 9000,
  porMedio: [medio(1, 12000, 2500), medio(2, 8000, 0)],
  cuentaCorriente: { creditoOtorgado: 300, creditoRecibido: 50, cantidad: 2 },
  inconsistencias: 0,
  ...extra,
});

const arqueo = (extra: Record<string, unknown> = {}) => ({
  cajaId: 31,
  sucursalId: 1,
  sucursalNombre: "Central",
  titular: { id: 5, nombre: "Ana López" },
  usuarioCierre: { id: 5, nombre: "Ana López" },
  modalidad: "POR_USUARIO",
  fechaApertura: "2026-12-10T12:00:00.000Z",
  fechaCierre: "2026-12-10T23:00:00.000Z",
  fondoInicial: 1000,
  efectivoEsperado: 5990,
  montoContado: 5890,
  diferencia: -100,
  motivoDiferencia: "Vuelto mal dado",
  tipoCierre: "ORDINARIO",
  motivoCierreExcepcional: null,
  snapshot: "V1",
  legacy: false,
  totalesPorMedio: null,
  ...extra,
});

function consolidado(extra: Record<string, unknown> = {}) {
  return {
    // 10/12 en hora Argentina; `hasta` es exclusivo (medianoche del día siguiente)
    periodo: { desde: "2026-12-10T03:00:00.000Z", hasta: "2026-12-11T03:00:00.000Z" },
    alcance: { todasLasAutorizadas: true, sucursales: [{ id: 1, nombre: "Central" }] },
    cajasAbiertas: {
      total: totalesAbiertas(),
      porSucursal: [{ sucursalId: 1, sucursalNombre: "Central", ...totalesAbiertas() }],
      cajas: [],
    },
    flujosPeriodo: {
      total: flujos(),
      porSucursal: [{ sucursalId: 1, sucursalNombre: "Central", ...flujos() }],
    },
    arqueosCerrados: {
      total: {
        cantidad: 2,
        cantidadLegacy: 1,
        fondoInicial: 2000,
        efectivoEsperado: 5990,
        montoContado: 5890,
        diferencia: -100,
      },
      porSucursal: [],
      arqueos: [
        arqueo(),
        arqueo({
          cajaId: 32,
          efectivoEsperado: null,
          montoContado: 4000,
          diferencia: null,
          snapshot: "LEGACY",
          legacy: true,
          tipoCierre: null,
        }),
      ],
    },
    ...extra,
  };
}

function respuesta(data: unknown, extra: Record<string, unknown> = {}) {
  vi.mocked(useConsolidadoCajas).mockReturnValue({
    data,
    isLoading: false,
    isError: false,
    error: null,
    ...extra,
  } as any);
}

describe("ConsolidadoCajas", () => {
  beforeEach(() => vi.clearAllMocks());

  it("muestra los tres bloques rotulados y separados", () => {
    respuesta(consolidado());
    render(<ConsolidadoCajas />);

    const a = screen.getByRole("region", { name: /A\. Cajas abiertas ahora/ });
    const b = screen.getByRole("region", { name: /B\. Flujos del período/ });
    const c = screen.getByRole("region", { name: /C\. Arqueos de cajas cerradas/ });
    expect(a).not.toBe(b);
    expect(b).not.toBe(c);
    expect(within(a).getByText(/No depende del período/)).toBeInTheDocument();
    expect(within(b).getByText(/No incluye el fondo inicial/)).toBeInTheDocument();
    expect(within(c).getByText(/no se recalculan/)).toBeInTheDocument();
  });

  it("bloque A: importes de las cajas abiertas, con la cuenta corriente aparte", () => {
    respuesta(consolidado());
    render(<ConsolidadoCajas />);

    const a = within(screen.getByRole("region", { name: /A\. Cajas abiertas ahora/ }));
    expect(a.getByText("Fondo inicial", { selector: "p" }).nextSibling).toHaveTextContent("$2.000,00");
    expect(a.getByText("Efectivo esperado", { selector: "p" }).nextSibling).toHaveTextContent("$9.000,00");
    expect(a.getByText("Total de caja", { selector: "p" }).nextSibling).toHaveTextContent("$13.500,00");
    expect(a.getByText(/Cuenta corriente \(crédito, no es dinero/)).toHaveTextContent("$700,00");
  });

  it("bloque B: entradas, salidas, neto y detalle por medio, sin fondo inicial", () => {
    respuesta(consolidado());
    render(<ConsolidadoCajas />);

    const b = within(screen.getByRole("region", { name: /B\. Flujos del período/ }));
    expect(b.getByText("Entradas", { selector: "p" }).nextSibling).toHaveTextContent("$20.000,00");
    expect(b.getByText("Salidas", { selector: "p" }).nextSibling).toHaveTextContent("$2.500,00");
    expect(b.getByText("Neto", { selector: "p" }).nextSibling).toHaveTextContent("$17.500,00");
    expect(b.getByText("Efectivo neto", { selector: "p" }).nextSibling).toHaveTextContent("$9.000,00");
    expect(b.getByRole("row", { name: /Efectivo/ })).toBeInTheDocument();
    expect(b.getByRole("row", { name: /Tarjeta/ })).toBeInTheDocument();
    expect(b.queryByText(/Fondo inicial/)).toBeNull();
  });

  it("bloque B: avisa de los pagos excluidos por inconsistencia", () => {
    const base = consolidado();
    respuesta({
      ...base,
      flujosPeriodo: { ...base.flujosPeriodo, total: flujos({ inconsistencias: 2 }) },
    });
    render(<ConsolidadoCajas />);

    expect(screen.getByRole("alert")).toHaveTextContent("2 pagos excluidos");
  });

  it("bloque C: valores guardados por cierre, con el legacy marcado y sin arqueo", () => {
    respuesta(consolidado());
    render(<ConsolidadoCajas />);

    const c = within(screen.getByRole("region", { name: /C\. Arqueos de cajas cerradas/ }));
    expect(c.getByText(/1 cierre es anterior al arqueo \(legacy\)/)).toBeInTheDocument();
    const filaOrdinaria = c.getByRole("row", { name: /#31/ });
    expect(within(filaOrdinaria).getByText("Faltan $100,00")).toBeInTheDocument();
    expect(filaOrdinaria).toHaveTextContent("$5.990,00");
    expect(filaOrdinaria).toHaveTextContent("$5.890,00");
    const filaLegacy = c.getByRole("row", { name: /#32/ });
    expect(within(filaLegacy).getByText("Legacy: sin arqueo")).toBeInTheDocument();
    expect(filaLegacy).toHaveTextContent("$4.000,00");
  });

  it("un cierre excepcional se rotula con quién lo hizo", () => {
    const base = consolidado();
    respuesta({
      ...base,
      arqueosCerrados: {
        ...base.arqueosCerrados,
        arqueos: [
          arqueo({
            tipoCierre: "EXCEPCIONAL",
            usuarioCierre: { id: 9, nombre: "Marta Díaz" },
          }),
        ],
      },
    });
    render(<ConsolidadoCajas />);

    expect(screen.getByText(/Cierre excepcional · Marta Díaz/)).toBeInTheDocument();
  });

  it("el detalle de un arqueo abre la caja en sólo lectura", async () => {
    respuesta(consolidado());
    render(<ConsolidadoCajas />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Ver la caja 31" }));

    expect(push).toHaveBeenCalledWith("/caja/historial/31");
  });

  it("muestra el período real que resolvió el servidor (hasta inclusive)", () => {
    respuesta(consolidado());
    render(<ConsolidadoCajas />);

    expect(screen.getByTestId("periodo-consolidado")).toHaveTextContent("Período: 10/12/2026");
    expect(screen.getByTestId("periodo-consolidado")).toHaveTextContent("todas las sucursales");
  });

  it("un período de varios días se muestra de punta a punta", () => {
    respuesta(
      consolidado({
        periodo: { desde: "2026-12-01T03:00:00.000Z", hasta: "2026-12-11T03:00:00.000Z" },
      }),
    );
    render(<ConsolidadoCajas />);

    expect(screen.getByTestId("periodo-consolidado")).toHaveTextContent("01/12/2026 al 10/12/2026");
  });

  it("pide el consolidado con la sucursal y el período elegidos", async () => {
    respuesta(consolidado());
    const user = userEvent.setup();
    render(<ConsolidadoCajas />);
    expect(vi.mocked(useConsolidadoCajas)).toHaveBeenLastCalledWith(
      { sucursalId: undefined, desde: "", hasta: "" },
      { enabled: true },
    );

    await user.type(screen.getByLabelText("Período desde"), "2026-12-01");
    await user.type(screen.getByLabelText("Período hasta"), "2026-12-05");

    expect(vi.mocked(useConsolidadoCajas)).toHaveBeenLastCalledWith(
      { sucursalId: undefined, desde: "2026-12-01", hasta: "2026-12-05" },
      { enabled: true },
    );
    // "Hoy" vuelve al período por defecto
    await user.click(screen.getByRole("button", { name: "Hoy" }));
    expect(vi.mocked(useConsolidadoCajas)).toHaveBeenLastCalledWith(
      { sucursalId: undefined, desde: "", hasta: "" },
      { enabled: true },
    );
  });

  it("con desde posterior a hasta avisa y no consulta ni muestra datos viejos", async () => {
    respuesta(consolidado());
    const user = userEvent.setup();
    render(<ConsolidadoCajas />);

    await user.type(screen.getByLabelText("Período desde"), "2026-12-10");
    await user.type(screen.getByLabelText("Período hasta"), "2026-12-01");

    expect(screen.getByRole("alert")).toHaveTextContent("anterior o igual");
    expect(vi.mocked(useConsolidadoCajas)).toHaveBeenLastCalledWith(
      { sucursalId: undefined, desde: "2026-12-10", hasta: "2026-12-01" },
      { enabled: false },
    );
    expect(screen.queryByRole("region", { name: /A\. Cajas abiertas ahora/ })).toBeNull();
  });

  it("con varias sucursales agrega el detalle por sucursal", () => {
    const base = consolidado();
    respuesta({
      ...base,
      alcance: {
        todasLasAutorizadas: true,
        sucursales: [
          { id: 1, nombre: "Central" },
          { id: 2, nombre: "Norte" },
        ],
      },
      cajasAbiertas: {
        ...base.cajasAbiertas,
        porSucursal: [
          { sucursalId: 1, sucursalNombre: "Central", ...totalesAbiertas({ cantidad: 1 }) },
          { sucursalId: 2, sucursalNombre: "Norte", ...totalesAbiertas({ cantidad: 1 }) },
        ],
      },
    });
    render(<ConsolidadoCajas />);

    const tabla = screen.getByRole("grid", { name: "Cajas abiertas por sucursal" });
    expect(within(tabla).getByText("Central")).toBeInTheDocument();
    expect(within(tabla).getByText("Norte")).toBeInTheDocument();
  });

  it("muestra el error del servidor (por ejemplo, un período de más de 366 días)", () => {
    respuesta(undefined, { isError: true, error: new Error("El período no puede superar los 366 días") });
    render(<ConsolidadoCajas />);

    expect(screen.getByRole("alert")).toHaveTextContent("El período no puede superar los 366 días");
  });

  it("mientras carga muestra un indicador y ningún bloque", () => {
    respuesta(undefined, { isLoading: true });
    render(<ConsolidadoCajas />);

    expect(screen.getByRole("status", { name: "Cargando consolidado" })).toBeInTheDocument();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("es sólo lectura: no hay botones que operen", () => {
    respuesta(consolidado());
    render(<ConsolidadoCajas />);

    expect(
      screen.queryByRole("button", { name: /vender|cobrar|gasto|abrir|cerrar|retiro|transferir/i }),
    ).toBeNull();
  });
});
