/**
 * Pantalla de tiendas vinculadas del proveedor (SPEC-PROV-003, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import VinculosPage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/portal-proveedor/vinculos/VinculosTabs", () => ({
  VinculosTabs: () => <div>pestañas-de-vinculos</div>,
}));

describe("/portal-proveedor/vinculos", () => {
  it("muestra las pestañas de vínculos", () => {
    render(<VinculosPage />);
    expect(screen.getByText("pestañas-de-vinculos")).toBeInTheDocument();
  });
});
