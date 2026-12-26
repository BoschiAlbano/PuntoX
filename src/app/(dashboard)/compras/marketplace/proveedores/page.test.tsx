/**
 * Pantalla "Mis proveedores" de la tienda con sus pestañas (SPEC-PROV-003, §5.4; SPEC-PROV-011, A5).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import MisProveedoresPage from "./page";

const { replace, parametros } = vi.hoisted(() => ({
  replace: vi.fn(),
  parametros: { tab: null as string | null },
}));

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/compras/marketplace/proveedores",
  useSearchParams: () => ({ get: (k: string) => (k === "tab" ? parametros.tab : null) }),
}));
vi.mock("framer-motion", () => ({
  motion: { div: ({ children }: any) => <div>{children}</div> },
}));
vi.mock("@/components/dashboard/PageHeader", () => ({
  PageHeader: ({ title, accentTitle }: any) => <h1>{`${title} ${accentTitle}`}</h1>,
}));
vi.mock("@/components/marketplace/MisProveedores", () => ({
  default: () => <div>tabla-de-proveedores</div>,
}));
vi.mock("@/components/marketplace/ExplorarProveedores", () => ({
  default: () => <div>directorio-de-proveedores</div>,
}));

describe("/compras/marketplace/proveedores", () => {
  beforeEach(() => {
    replace.mockReset();
    parametros.tab = null;
  });

  it("muestra el título y, por defecto, la tabla de vínculos", () => {
    render(<MisProveedoresPage />);
    expect(
      screen.getByRole("heading", { level: 1, name: /proveedores del marketplace/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Mis proveedores" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Explorar proveedores" })).toBeInTheDocument();
    expect(screen.getByText("tabla-de-proveedores")).toBeInTheDocument();
    expect(screen.queryByText("directorio-de-proveedores")).toBeNull();
  });

  it("con ?tab=explorar abre el directorio", () => {
    parametros.tab = "explorar";
    render(<MisProveedoresPage />);
    expect(screen.getByRole("tab", { name: "Explorar proveedores" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("directorio-de-proveedores")).toBeInTheDocument();
    expect(screen.queryByText("tabla-de-proveedores")).toBeNull();
  });

  it("al elegir la pestaña Explorar deja ?tab=explorar en la URL", () => {
    render(<MisProveedoresPage />);
    fireEvent.click(screen.getByRole("tab", { name: "Explorar proveedores" }));
    expect(replace).toHaveBeenCalledWith("/compras/marketplace/proveedores?tab=explorar");
  });

  it("al volver a Mis proveedores limpia el parámetro", () => {
    parametros.tab = "explorar";
    render(<MisProveedoresPage />);
    fireEvent.click(screen.getByRole("tab", { name: "Mis proveedores" }));
    expect(replace).toHaveBeenCalledWith("/compras/marketplace/proveedores");
  });
});
