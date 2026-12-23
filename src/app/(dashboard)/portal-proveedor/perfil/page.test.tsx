/**
 * Pantalla del perfil comercial del proveedor (SPEC-PROV-002, D9).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import PerfilComercialPage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/portal-proveedor/PerfilComercialForm", () => ({
  PerfilComercialForm: () => <div>formulario-del-perfil</div>,
}));

describe("/portal-proveedor/perfil", () => {
  it("muestra el título y el formulario del perfil", () => {
    render(<PerfilComercialPage />);
    expect(
      screen.getByRole("heading", { level: 1, name: /perfil comercial/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("formulario-del-perfil")).toBeInTheDocument();
  });
});
