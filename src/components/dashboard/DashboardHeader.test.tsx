// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import DashboardHeader from "./DashboardHeader";

const ruta = vi.hoisted(() => ({ actual: "/dashboard" }));
vi.mock("next/navigation", () => ({
  usePathname: () => ruta.actual,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: () => ({ user: null, isInitialized: false }),
}));
vi.mock("@/components/shared/GlobalSearchModal", () => ({ default: () => null }));
vi.mock("./NotificacionesDropdown", () => ({ NotificacionesDropdown: () => null }));
vi.mock("./UserDropdown", () => ({ UserDropdown: () => null }));

const miga = (pathname: string): string[] => {
  ruta.actual = pathname;
  render(<DashboardHeader isShow={vi.fn()} show={false} isCollapsed={false} onToggle={vi.fn()} />);
  const nav = screen.getByRole("navigation", { name: /navegación de ruta/i });
  return within(nav)
    .getAllByRole("listitem")
    .map((li) => li.textContent?.trim() || "Inicio");
};

describe("ruta superior del Marketplace (SPEC-PROV-011)", () => {
  it.each([
    ["/compras/marketplace", ["Inicio", "Marketplace"]],
    ["/compras/marketplace/proveedores", ["Inicio", "Marketplace", "Proveedores"]],
    ["/compras/marketplace/proveedores/12", ["Inicio", "Marketplace", "Proveedores", "Ficha"]],
    ["/compras/marketplace/productos", ["Inicio", "Marketplace", "Todos los productos"]],
    ["/compras/marketplace/pedidos", ["Inicio", "Marketplace", "Mis pedidos"]],
    ["/compras/marketplace/pedidos/5", ["Inicio", "Marketplace", "Mis pedidos", "Detalle"]],
    ["/compras/marketplace/promociones", ["Inicio", "Marketplace", "Promociones"]],
    ["/compras/marketplace/asociaciones", ["Inicio", "Marketplace", "Artículos asociados"]],
  ])("%s no pasa por Compras", (pathname, esperado) => {
    expect(miga(pathname)).toEqual(esperado);
  });

  it("Compras conserva su propia ruta", () => {
    expect(miga("/compras")).toEqual(["Inicio", "Compras"]);
  });
});
