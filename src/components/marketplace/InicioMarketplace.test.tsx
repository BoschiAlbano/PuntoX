/**
 * Inicio del Marketplace: accesos y proveedores que reparten en la zona (SPEC-PROV-011, D13).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen } from "@testing-library/react";
import InicioMarketplace from "./InicioMarketplace";
import { renderConQuery, respuestaJson, simularApi } from "./test-utils";

vi.mock("./Catalogo", () => ({ default: () => <div>catalogo-clientes</div> }));

const proveedor = (id: number) => ({
  id,
  nombre: `Proveedor ${id}`,
  logo: null,
  localidad: "Rosario",
  descripcion: null,
  estadoVinculo: null,
  montoMinimo: 0,
  diasEntregaFueraZona: null,
  repartoEnTuZona: true,
  diasReparto: null,
});

const ruta = (cuerpo: unknown) => (url: string) =>
  url.startsWith("/api/marketplace/proveedores") ? respuestaJson(cuerpo) : undefined;

describe("InicioMarketplace", () => {
  beforeEach(() => vi.clearAllMocks());

  it("muestra los accesos, el catálogo y los proveedores de la zona", async () => {
    const fetchMock = simularApi(
      ruta({
        data: [proveedor(1), proveedor(2)],
        pagination: { total: 2, page: 1, limit: 8, totalPages: 1 },
        zonaDisponible: true,
        aviso: null,
      }),
    );
    renderConQuery(<InicioMarketplace />);

    expect(await screen.findByText("Proveedor 1")).toBeInTheDocument();
    expect(screen.getByText("Proveedores que reparten en tu zona")).toBeInTheDocument();
    expect(screen.getByText("catalogo-clientes")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /explorar proveedores/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores?tab=explorar",
    );
    expect(screen.getByRole("button", { name: /mis proveedores/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores",
    );
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("soloMiZona=true");
    expect(url).toContain("limit=8");
  });

  it("sin localidad no muestra la franja de zona", async () => {
    simularApi(
      ruta({
        data: [],
        pagination: { total: 0, page: 1, limit: 8, totalPages: 0 },
        zonaDisponible: false,
        aviso: null,
      }),
    );
    renderConQuery(<InicioMarketplace />);
    expect(await screen.findByText("catalogo-clientes")).toBeInTheDocument();
    expect(screen.queryByText("Proveedores que reparten en tu zona")).not.toBeInTheDocument();
  });
});
