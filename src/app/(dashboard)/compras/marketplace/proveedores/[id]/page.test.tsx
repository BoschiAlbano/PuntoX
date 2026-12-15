/**
 * Página de un proveedor en el Marketplace (SPEC-PROV-004, D10).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ProveedorMarketplacePage from "./page";

vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title, accentTitle }: any) => <h1>{`${title} ${accentTitle}`}</h1>,
}));
vi.mock("@/components/marketplace/PaginaProveedor", () => ({
  default: ({ id }: { id: number }) => <div>{`pagina-proveedor-${id}`}</div>,
}));

describe("/compras/marketplace/proveedores/[id]", () => {
  it("le pasa el id numérico de la URL a la página del proveedor", async () => {
    const pagina = await ProveedorMarketplacePage({ params: Promise.resolve({ id: "100" }) });
    render(pagina);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/proveedor/i);
    expect(screen.getByText("pagina-proveedor-100")).toBeInTheDocument();
  });
});
