/**
 * Tests de ReporteCajaImprimible (SPEC-CAJA-001 T17).
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import React from "react";
import { ReporteCajaImprimible } from "./ReporteCajaImprimible";

const filas = [
  { usuarioId: "1", usuarioNombre: "Juan Pérez", tipoPago: 1, direccion: "ENTRADA", monto: "5500.00" },
  { usuarioId: "1", usuarioNombre: "Juan Pérez", tipoPago: 1, direccion: "SALIDA", monto: "500.00" },
  { usuarioId: "1", usuarioNombre: "Juan Pérez", tipoPago: 2, direccion: "ENTRADA", monto: "3000.00" },
  { usuarioId: "2", usuarioNombre: "Ana López", tipoPago: 5, direccion: "ENTRADA", monto: "2000.00" },
  { usuarioId: null, usuarioNombre: "Sin autor (histórico)", tipoPago: 1, direccion: "SALIDA", monto: "10.00" },
];

const baseCaja: any = {
  Id: 7,
  UsuarioAperturaId: 1,
  MontoInicial: "1000.00",
  FechaApertura: "2026-11-26T11:00:00.000Z",
  UsuarioCierreId: 2,
  FechaCierre: "2026-11-26T23:30:00.000Z",
  MontoCierre: "5890.00",
  // Proyecciones legacy que no deben sumarse ni mostrarse como resumen
  TotalEntradaEfectivo: "77777.00",
  TotalSalidaEfectivo: "0.00",
  TotalEntradaTarjeta: 0,
  TotalSalidaTarjeta: 0,
  TotalEntradaCheque: 0,
  TotalSalidaCheque: 0,
  TotalEntradaCtaCte: 0,
  TotalSalidaCtaCte: 0,
  TotalEntradaTransf: 0,
  TotalSalidaTransf: 0,
  Ganancia: "0.00",
  EstaEliminado: false,
  UsuarioApertura: { Id: 1, Nombre: "juan", NombreCompleto: "Juan Pérez" },
  UsuarioCierre: { Id: 2, Nombre: "ana", NombreCompleto: "Ana López" },
  Movimiento: [],
  Gasto: [],
  EfectivoEsperadoCierre: "5990.00",
  DiferenciaCierre: "-100.00",
  MotivoDiferencia: "Vuelto mal dado",
  TipoCierre: "EXCEPCIONAL",
  MotivoCierreExcepcional: "Responsable ausente",
  ResumenFinancieroCierre: { filas },
  VersionResumenCierre: 1,
};

describe("ReporteCajaImprimible", () => {
  it("renderiza el snapshot: arqueo, medios y usuarios, sin sumar acumuladores", () => {
    const { container } = render(<ReporteCajaImprimible cajaActual={baseCaja} nombreEmpresa="Kiosco" />);
    const arqueo = within(screen.getByTestId("arqueo"));
    expect(arqueo.getByText(/5\.990,00/)).toBeInTheDocument(); // esperado
    expect(arqueo.getByText(/5\.890,00/)).toBeInTheDocument(); // contado
    expect(arqueo.getByText("Faltan $100,00")).toBeInTheDocument();
    expect(arqueo.getByText("Excepcional")).toBeInTheDocument();
    expect(arqueo.getByText("Vuelto mal dado")).toBeInTheDocument();
    expect(arqueo.getByText("Responsable ausente")).toBeInTheDocument();

    const usuarios = within(screen.getByTestId("por-usuario"));
    expect(usuarios.getByText(/Juan Pérez/)).toBeInTheDocument();
    expect(usuarios.getByText(/Ana López/)).toBeInTheDocument();
    expect(usuarios.getByText(/Sin autor \(histórico\)/)).toBeInTheDocument();

    expect(screen.queryByTestId("aviso-cierre")).toBeNull();
    expect(container.textContent).not.toContain("77.777"); // acumulador legacy
    expect(container.textContent).toContain("10.500,00"); // total entradas del snapshot
    expect(container.textContent).toContain("510,00"); // total salidas
    expect(container.textContent).toContain("Transferencia");
    expect(container.textContent).not.toMatch(/Ganancia/);
  });

  it("caja legacy: la marca y no muestra arqueo ni desglose por usuario", () => {
    const legacy = {
      ...baseCaja,
      ResumenFinancieroCierre: null,
      VersionResumenCierre: null,
      EfectivoEsperadoCierre: null,
      DiferenciaCierre: null,
      MotivoDiferencia: null,
      TipoCierre: null,
      MotivoCierreExcepcional: null,
      TotalEntradaEfectivo: "300.00",
    };
    const { container } = render(<ReporteCajaImprimible cajaActual={legacy} />);
    expect(screen.getByTestId("aviso-cierre").textContent).toMatch(/antes del resumen versionado/);
    expect(screen.queryByTestId("arqueo")).toBeNull();
    expect(screen.queryByTestId("por-usuario")).toBeNull();
    expect(screen.getByTestId("acumuladores")).toBeInTheDocument();
    expect(container.textContent).toContain("Efectivo Contado (Cierre)");
    expect(container.textContent).not.toContain("Efectivo Esperado");
  });

  it("usa el DTO resumenFinanciero de la API cuando viene", () => {
    const abierta = { ...baseCaja, FechaCierre: null, MontoCierre: null, UsuarioCierre: null };
    render(
      <ReporteCajaImprimible
        cajaActual={abierta}
        resumenFinanciero={{
          origen: "LEDGER",
          montoInicial: "1000.00",
          filas: filas as any,
          efectivoEsperado: "5990.00",
          cuentaCorriente: { creditoOtorgado: "250.00", creditoRecibido: "0.00", cantidad: 1 },
        }}
      />,
    );
    const arqueo = within(screen.getByTestId("arqueo"));
    expect(arqueo.getByText(/5\.990,00/)).toBeInTheDocument();
    expect(arqueo.queryByText("Efectivo Contado:")).toBeNull();
    expect(screen.getByText(/Cuenta Corriente \(crédito, no es dinero\)/)).toBeInTheDocument();
  });

  it("caja abierta sin DTO: sólo acumulados de referencia y aviso", () => {
    const abierta = {
      ...baseCaja,
      FechaCierre: null,
      ResumenFinancieroCierre: null,
      VersionResumenCierre: null,
    };
    render(<ReporteCajaImprimible cajaActual={abierta} />);
    expect(screen.getByTestId("aviso-cierre").textContent).toMatch(/no disponible/);
    expect(screen.queryByTestId("arqueo")).toBeNull();
  });

  it("no presenta Caja.Ganancia=0; la ganancia comercial sólo si viene y se rotula", () => {
    const { rerender, container } = render(
      <ReporteCajaImprimible cajaActual={{ ...baseCaja, Ganancia: "0.00" }} />,
    );
    expect(container.textContent).not.toMatch(/Ganancia/);
    rerender(<ReporteCajaImprimible cajaActual={{ ...baseCaja, GananciaVentas: 1500 }} />);
    expect(container.textContent).toMatch(/Ganancia comercial de ventas \(informativa, no es efectivo\)/);
  });

  it("avisa cuando el listado de movimientos está acotado", () => {
    const { container } = render(
      <ReporteCajaImprimible
        cajaActual={baseCaja}
        listaMovimientos={{ total: 120, mostrados: 50, truncada: true }}
      />,
    );
    expect(container.textContent).toContain("últimos 50 de 120 movimientos");
  });
});
