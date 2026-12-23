/**
 * Pantalla de publicaciones del proveedor (SPEC-PROV-004, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import PublicacionesPage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title, accentTitle }: any) => <h1>{`${title} ${accentTitle}`}</h1>,
}));
vi.mock("@/components/portal-proveedor/publicaciones/PublicacionesCRUD", () => ({
  default: () => <div>tabla-de-publicaciones</div>,
}));

describe("/portal-proveedor/publicaciones", () => {
  it("muestra el título y la tabla de publicaciones", () => {
    render(<PublicacionesPage />);
    expect(
      screen.getByRole("heading", { level: 1, name: /publicaciones para clientes/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("tabla-de-publicaciones")).toBeInTheDocument();
  });
});
