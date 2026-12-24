/**
 * Pantalla de categorías del proveedor (SPEC-PROV-011, T14).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import CategoriasPage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/portal-proveedor/categorias/CategoriasRubros", () => ({
  CategoriasRubros: () => <div>categorias-de-rubros</div>,
}));

describe("/portal-proveedor/categorias", () => {
  it("muestra las categorías por rubro", () => {
    render(<CategoriasPage />);
    expect(screen.getByText("categorias-de-rubros")).toBeInTheDocument();
  });
});
