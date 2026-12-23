/**
 * Pantalla "Mis proveedores" de la tienda (SPEC-PROV-003, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import MisProveedoresPage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title, accentTitle }: any) => <h1>{`${title} ${accentTitle}`}</h1>,
}));
vi.mock("@/components/marketplace/MisProveedores", () => ({
  default: () => <div>tabla-de-proveedores</div>,
}));

describe("/compras/marketplace/proveedores", () => {
  it("muestra el título y la tabla de vínculos", () => {
    render(<MisProveedoresPage />);
    expect(
      screen.getByRole("heading", { level: 1, name: /mis proveedores/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("tabla-de-proveedores")).toBeInTheDocument();
  });
});
