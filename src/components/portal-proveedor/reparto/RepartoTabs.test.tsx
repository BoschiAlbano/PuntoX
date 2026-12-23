/**
 * Pestañas de la pantalla de reparto del proveedor (SPEC-PROV-007, D9, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RepartoTabs } from "./RepartoTabs";

vi.mock("./ZonasCRUD", () => ({ ZonasCRUD: () => <div>tabla-de-zonas</div> }));
vi.mock("./ConfiguracionReparto", () => ({ ConfiguracionRepartoTab: () => <div>configuracion-de-reparto</div> }));

describe("RepartoTabs", () => {
  beforeEach(() => {
    // HeroUI Tabs mide el cursor con ResizeObserver, que jsdom no trae
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  it("abre en 'Zonas' y cambia a 'Configuración'", async () => {
    const user = userEvent.setup();
    render(<RepartoTabs />);

    expect(screen.getByRole("tab", { name: /zonas/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Zonas de reparto" })).toBeInTheDocument();
    expect(screen.getByText("tabla-de-zonas")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /configuración/i }));

    expect(screen.getByRole("heading", { name: "Configuración del reparto" })).toBeInTheDocument();
    expect(screen.getByText("configuracion-de-reparto")).toBeInTheDocument();
  });
});
