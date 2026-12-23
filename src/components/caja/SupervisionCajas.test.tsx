/**
 * SupervisionCajas (SPEC-CAJA-002 T13): pestañas "Cajas abiertas" y "Consolidados".
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SupervisionCajas from "./SupervisionCajas";

vi.mock("@/components/caja/MonitorCajas", () => ({
  default: () => <div data-testid="monitor">Monitor</div>,
}));
vi.mock("@/components/caja/ConsolidadoCajas", () => ({
  default: () => <div data-testid="consolidado">Consolidado</div>,
}));

// HeroUI Tabs mide el cursor con ResizeObserver, que jsdom no trae.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

describe("SupervisionCajas", () => {
  it("abre en 'Cajas abiertas' y aclara que es una consulta", () => {
    render(<SupervisionCajas />);

    expect(screen.getByRole("heading", { name: "Supervisión de caja" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Cajas abiertas/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /Consolidados/ })).toHaveAttribute("aria-selected", "false");
    expect(screen.getByTestId("monitor")).toBeInTheDocument();
    expect(screen.queryByTestId("consolidado")).toBeNull();
    expect(screen.getByText(/desde acá no se puede vender, cobrar ni gastar/)).toBeInTheDocument();
  });

  it("cambia a 'Consolidados' y vuelve", async () => {
    const user = userEvent.setup();
    render(<SupervisionCajas />);

    await user.click(screen.getByRole("tab", { name: /Consolidados/ }));
    expect(await screen.findByTestId("consolidado")).toBeInTheDocument();
    expect(screen.queryByTestId("monitor")).toBeNull();

    await user.click(screen.getByRole("tab", { name: /Cajas abiertas/ }));
    expect(await screen.findByTestId("monitor")).toBeInTheDocument();
  });
});
