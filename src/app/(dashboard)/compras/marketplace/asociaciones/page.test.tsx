/**
 * Pantalla "Artículos asociados" de la tienda (SPEC-PROV-009, D13).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ArticulosAsociadosPage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title, accentTitle }: any) => <h1>{`${title} ${accentTitle}`}</h1>,
}));
vi.mock("@/components/marketplace/asociaciones/ArticulosAsociados", () => ({
  default: () => <div>articulos-asociados</div>,
}));

describe("/compras/marketplace/asociaciones", () => {
  it("muestra el título y la tabla de artículos asociados", () => {
    render(<ArticulosAsociadosPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Artículos Asociados" })).toBeInTheDocument();
    expect(screen.getByText("articulos-asociados")).toBeInTheDocument();
  });
});
