/**
 * Página de un proveedor para la tienda (SPEC-PROV-004, §5.4, Q4, Q6).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import PaginaProveedor from "./PaginaProveedor";
import { renderConQuery, respuestaError, respuestaJson, simularApi } from "./test-utils";

vi.mock("./Catalogo", () => ({
  default: ({ proveedorFijo }: { proveedorFijo?: number }) => (
    <div>{`catalogo-del-proveedor-${proveedorFijo}`}</div>
  ),
}));

const proveedor = (extra: Record<string, unknown> = {}) => ({
  id: 100,
  nombre: "Distribuidora Norte",
  perfil: {
    logo: null,
    razonSocial: "Norte S.R.L.",
    nombreFantasia: "Distribuidora Norte",
    localidad: "Córdoba",
    descripcion: "Bebidas y almacén al por mayor",
  },
  estadoVinculo: "APROBADO",
  motivoEstado: null,
  disponible: true,
  ...extra,
});

const ruta = (respuesta: () => Promise<unknown>) => (url: string) =>
  url.startsWith("/api/marketplace/proveedores/100") ? respuesta() : undefined;

describe("PaginaProveedor", () => {
  it("muestra el perfil, el estado 'Vinculado' y el catálogo del proveedor", async () => {
    simularApi(ruta(() => respuestaJson(proveedor())));
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByText("Distribuidora Norte")).toBeInTheDocument();
    expect(screen.getByText("Vinculado")).toBeInTheDocument();
    expect(screen.getByText("Córdoba")).toBeInTheDocument();
    expect(screen.getByText("Bebidas y almacén al por mayor")).toBeInTheDocument();
    expect(screen.getByText("catalogo-del-proveedor-100")).toBeInTheDocument();
    expect(screen.queryByText(/van a revisión del proveedor/i)).toBeNull();
    expect(screen.getByRole("button", { name: /volver a mis proveedores/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores",
    );
  });

  it("muestra 'Reparte en tu zona' cuando el servidor lo manda (SPEC-PROV-007, D14)", async () => {
    simularApi(
      ruta(() =>
        respuestaJson(proveedor({ repartoEnTuZona: "Reparte en tu zona: martes y viernes · Corte 18 h" })),
      ),
    );
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByTestId("reparto-en-tu-zona")).toHaveTextContent(
      "Reparte en tu zona: martes y viernes · Corte 18 h",
    );
  });

  it("muestra el aviso de localidad fuera de las zonas de reparto", async () => {
    simularApi(
      ruta(() =>
        respuestaJson(proveedor({ repartoEnTuZona: "Tu localidad está fuera de sus zonas de reparto" })),
      ),
    );
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByTestId("reparto-en-tu-zona")).toHaveTextContent(
      "Tu localidad está fuera de sus zonas de reparto",
    );
  });

  it("sin zonas (null) o sin el campo no muestra la línea de reparto", async () => {
    simularApi(ruta(() => respuestaJson(proveedor({ repartoEnTuZona: null }))));
    const { unmount } = renderConQuery(<PaginaProveedor id={100} />);
    await screen.findByText("Distribuidora Norte");
    expect(screen.queryByTestId("reparto-en-tu-zona")).toBeNull();
    unmount();

    simularApi(ruta(() => respuestaJson(proveedor())));
    renderConQuery(<PaginaProveedor id={100} />);
    await screen.findByText("Distribuidora Norte");
    expect(screen.queryByTestId("reparto-en-tu-zona")).toBeNull();
  });

  it("suspendido: muestra el motivo y el aviso, y deja ver el catálogo", async () => {
    simularApi(
      ruta(() =>
        respuestaJson(proveedor({ estadoVinculo: "SUSPENDIDO", motivoEstado: "Deuda vencida" })),
      ),
    );
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByText("Suspendido: Deuda vencida")).toBeInTheDocument();
    expect(screen.getByText(/podés ver el catálogo y pedir: tus pedidos van a revisión del proveedor/i)).toBeInTheDocument();
    expect(screen.getByText("catalogo-del-proveedor-100")).toBeInTheDocument();
  });

  it("no disponible: solo el mensaje, sin catálogo", async () => {
    simularApi(ruta(() => respuestaJson(proveedor({ disponible: false }))));
    renderConQuery(<PaginaProveedor id={100} />);
    expect(
      await screen.findByText("El proveedor no está disponible por ahora"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/catalogo-del-proveedor/)).toBeNull();
  });

  it("404: 'No encontramos a este proveedor' con el link a Mis proveedores", async () => {
    simularApi(ruta(() => respuestaError(404, "No encontrado", undefined, "NOT_FOUND")));
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByText(/no encontramos a este proveedor/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mis proveedores" })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores",
    );
    expect(screen.queryByText(/catalogo-del-proveedor/)).toBeNull();
  });

  it("un id inválido se trata como no encontrado, sin pedir nada", () => {
    const fetchMock = simularApi();
    renderConQuery(<PaginaProveedor id={Number.NaN} />);
    expect(screen.getByText(/no encontramos a este proveedor/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("otro error muestra el mensaje de la API", async () => {
    simularApi(ruta(() => respuestaError(500, "Falló el servidor", undefined, "INTERNAL")));
    renderConQuery(<PaginaProveedor id={100} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Falló el servidor");
  });
});
