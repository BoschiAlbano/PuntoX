/**
 * Pantalla de reparto del proveedor (SPEC-PROV-007, T08).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import RepartoPage from "./page";

vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/portal-proveedor/reparto/RepartoTabs", () => ({
  RepartoTabs: () => <div>pestanas-de-reparto</div>,
}));

describe("/portal-proveedor/reparto", () => {
  it("muestra las pestañas de reparto", () => {
    render(<RepartoPage />);
    expect(screen.getByText("pestanas-de-reparto")).toBeInTheDocument();
  });
});
