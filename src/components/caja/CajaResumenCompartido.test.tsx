/**
 * CajaResumenCompartido (SPEC-CAJA-001 T16): el resumen sale del backend; el
 * front no suma FormaPago, Movimiento, DetalleCaja ni acumuladores.
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import CajaResumenCompartido, { presentarResumenCaja } from "./CajaResumenCompartido";
import {
  cajaAbierta,
  cajaCerradaLegacy,
  cajaCerradaSnapshot,
  filasLedger,
  resumenLedger,
} from "@/test/cajaFixtures";

const seccion = (nombre: string) => screen.getByRole("region", { name: nombre });
const sinSeccion = (nombre: string) => screen.queryByRole("region", { name: nombre });

describe("CajaResumenCompartido", () => {
  it("cargando: muestra el esqueleto y ningún importe", () => {
    const { container } = render(
      <CajaResumenCompartido caja={cajaAbierta()} resumenFinanciero={resumenLedger()} isLoading />,
    );
    expect(container.textContent).not.toMatch(/\$/);
  });

  it("sin caja no renderiza nada", () => {
    const { container } = render(
      <CajaResumenCompartido caja={null} resumenFinanciero={null} isLoading={false} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  describe("caja abierta (ledger)", () => {
    it("muestra el efectivo esperado del backend 'En curso' y el arqueo sin contado", () => {
      render(
        <CajaResumenCompartido
          caja={cajaAbierta()}
          resumenFinanciero={resumenLedger()}
          isLoading={false}
        />,
      );
      expect(screen.getByText("Efectivo esperado", { selector: "p, span, div" })).toBeInTheDocument();
      expect(screen.getByText("En curso")).toBeInTheDocument();
      const arqueo = within(seccion("Arqueo"));
      expect(arqueo.getByText("$6.000,00")).toBeInTheDocument();
      expect(arqueo.queryByText("Efectivo contado")).toBeNull();
      expect(arqueo.queryByText("Diferencia")).toBeNull();
      expect(
        arqueo.getByText("El contado y la diferencia se registran al cerrar la caja."),
      ).toBeInTheDocument();
    });

    it("entradas y salidas son las de las filas clasificadas del backend", () => {
      render(
        <CajaResumenCompartido
          caja={cajaAbierta()}
          resumenFinanciero={resumenLedger()}
          isLoading={false}
        />,
      );
      // Entradas: 5500 + 3000 + 2000. Salidas: 500
      expect(screen.getByText("$10.500,00")).toBeInTheDocument();
      // $500,00 aparece como total de salidas y como salida de Efectivo
      expect(screen.getAllByText("$500,00").length).toBeGreaterThan(0);
    });

    it("no suma en el front: acumuladores, DetalleCaja y gastos falsos en la caja no cambian ningún importe", () => {
      const caja = cajaAbierta({
        TotalEntradaEfectivo: 77777,
        TotalSalidaEfectivo: 11111,
        TotalEntradaTarjeta: 22222,
        DetalleCaja: [
          { Id: 1, CajaId: 7, TipoPago: 1, Monto: 33333, EstaEliminado: false, TenantId: 1 },
        ],
        Movimiento: [
          {
            Id: 1, CajaId: 7, ComprobanteId: 1, UsuarioId: 1, Monto: 44444,
            Fecha: "2026-12-10T12:00:00.000Z", Descripcion: "x", TipoMovimiento: 1, EstaEliminado: false,
          },
        ],
      });
      const { container } = render(
        <CajaResumenCompartido caja={caja} resumenFinanciero={resumenLedger()} isLoading={false} />,
      );
      for (const falso of ["77.777", "11.111", "22.222", "33.333", "44.444"]) {
        expect(container.textContent).not.toContain(falso);
      }
      expect(within(seccion("Arqueo")).getByText("$6.000,00")).toBeInTheDocument();
    });

    it("presentarResumenCaja usa el esperado del backend aunque las filas den otro número", () => {
      const cierre = presentarResumenCaja(
        cajaAbierta(),
        resumenLedger({ efectivoEsperado: "1234.56" }),
      );
      expect(cierre.arqueo?.esperado).toBe("1234.56");
    });

    it("cuenta corriente: se rotula como crédito, no como dinero", () => {
      render(
        <CajaResumenCompartido
          caja={cajaAbierta()}
          resumenFinanciero={resumenLedger({
            cuentaCorriente: { creditoOtorgado: "800.00", creditoRecibido: "150.00", cantidad: 2 },
          })}
          isLoading={false}
        />,
      );
      expect(screen.getByText("Cuenta corriente (crédito, no es dinero)")).toBeInTheDocument();
      expect(screen.getByText("$800,00")).toBeInTheDocument();
      expect(screen.getByText("$150,00")).toBeInTheDocument();
    });

    it("el autor desconocido se muestra como 'Sin autor (histórico)'", () => {
      render(
        <CajaResumenCompartido
          caja={cajaAbierta()}
          resumenFinanciero={resumenLedger({
            filas: [
              ...filasLedger,
              { usuarioId: null, usuarioNombre: "x", tipoPago: 1, direccion: "SALIDA", monto: "10.00" },
            ] as any,
          })}
          isLoading={false}
        />,
      );
      expect(within(seccion("Por usuario")).getByText("Sin autor (histórico)")).toBeInTheDocument();
    });

    it("la ganancia de ventas se rotula como informativa (no es efectivo)", () => {
      render(
        <CajaResumenCompartido
          caja={cajaAbierta({ GananciaVentas: 4200 })}
          resumenFinanciero={resumenLedger()}
          isLoading={false}
        />,
      );
      expect(
        screen.getByText(/Ganancia de ventas \(informativa, no es efectivo\): \$4\.200,00/),
      ).toBeInTheDocument();
    });

    it("Caja.Ganancia (que se guarda en 0) nunca se presenta como ganancia", () => {
      render(
        <CajaResumenCompartido
          caja={cajaAbierta({ Ganancia: 999 })}
          resumenFinanciero={resumenLedger()}
          isLoading={false}
        />,
      );
      expect(screen.queryByText(/Ganancia/)).toBeNull();
      expect(screen.queryByText(/999/)).toBeNull();
    });

    it("inyecta el contenido hijo (la tabla de movimientos de cada pantalla)", () => {
      render(
        <CajaResumenCompartido caja={cajaAbierta()} resumenFinanciero={resumenLedger()} isLoading={false}>
          <p>contenido propio de la pantalla</p>
        </CajaResumenCompartido>,
      );
      expect(screen.getByText("contenido propio de la pantalla")).toBeInTheDocument();
    });
  });

  describe("caja cerrada", () => {
    it("con snapshot: el principal es el contado y el arqueo muestra los campos guardados", () => {
      render(
        <CajaResumenCompartido caja={cajaCerradaSnapshot()} resumenFinanciero={null} isLoading={false} />,
      );
      expect(screen.getByText("Efectivo contado", { selector: "p, span, div" })).toBeInTheDocument();
      const arqueo = within(seccion("Arqueo"));
      expect(arqueo.getByText("$5.990,00")).toBeInTheDocument();
      expect(arqueo.getByText("$5.890,00")).toBeInTheDocument();
      expect(arqueo.getByText("Faltan $100,00")).toBeInTheDocument();
    });

    it("el snapshot manda sobre acumuladores falsos de la fila de Caja", () => {
      const { container } = render(
        <CajaResumenCompartido
          caja={cajaCerradaSnapshot({ TotalEntradaEfectivo: "77777.00", TotalSalidaTarjeta: "55555.00" })}
          resumenFinanciero={null}
          isLoading={false}
        />,
      );
      expect(container.textContent).not.toContain("77.777");
      expect(container.textContent).not.toContain("55.555");
      expect(sinSeccion("Importes guardados")).toBeNull();
    });

    it("legacy: importes guardados con rótulo, sin esperado, diferencia ni desglose", () => {
      render(
        <CajaResumenCompartido caja={cajaCerradaLegacy()} resumenFinanciero={null} isLoading={false} />,
      );
      expect(screen.getByText("Cierre anterior al resumen (legacy)")).toBeInTheDocument();
      const guardados = within(seccion("Importes guardados"));
      expect(guardados.getByText("$4.321,00")).toBeInTheDocument();
      expect(screen.queryByText("Efectivo esperado")).toBeNull();
      expect(screen.queryByText("Diferencia")).toBeNull();
      expect(sinSeccion("Arqueo")).toBeNull();
      expect(sinSeccion("Por usuario")).toBeNull();
      // Entradas/Salidas totales no se inventan sumando acumuladores
      expect(screen.queryByText("Entradas")).toBeNull();
      expect(screen.queryByText("Salidas")).toBeNull();
    });

    it("legacy: no muestra la ganancia de ventas", () => {
      render(
        <CajaResumenCompartido
          caja={cajaCerradaLegacy({ GananciaVentas: 4200 })}
          resumenFinanciero={null}
          isLoading={false}
        />,
      );
      expect(screen.queryByText(/Ganancia de ventas/)).toBeNull();
    });

    it("versión de resumen que no reconoce: lo avisa y no reconstruye el desglose", () => {
      render(
        <CajaResumenCompartido
          caja={cajaCerradaSnapshot({ VersionResumenCierre: 2 })}
          resumenFinanciero={null}
          isLoading={false}
        />,
      );
      expect(screen.getByText(/versión que este sistema no reconoce/)).toBeInTheDocument();
      expect(sinSeccion("Arqueo")).toBeNull();
      expect(sinSeccion("Por usuario")).toBeNull();
    });

    it("snapshot dañado: lo avisa como incompleto y no inventa importes", () => {
      render(
        <CajaResumenCompartido
          caja={cajaCerradaSnapshot({ ResumenFinancieroCierre: { filas: [{ monto: "abc" }] } })}
          resumenFinanciero={null}
          isLoading={false}
        />,
      );
      expect(screen.getByText(/incompleto o dañado/)).toBeInTheDocument();
      expect(sinSeccion("Arqueo")).toBeNull();
    });
  });
});
