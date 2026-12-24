/**
 * Contadores fiscales del Dashboard (SPEC-FISC-004 T9).
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SLUGS_ESTADO_FISCAL } from "@/lib/validations/listadoComprobantes.schema";
import ContadoresFiscales from "./ContadoresFiscales";

const porEstado = {
  Sí: 9, No: 14, Pendiente: 1, Procesando: 0, Rechazada: 2, "Por verificar": 3, Inconsistente: 0, "No aplica": 5,
};

describe("ContadoresFiscales", () => {
  it("cada contador lleva al listado filtrado por su estado y la sucursal activa", () => {
    render(<ContadoresFiscales porEstado={porEstado} sucursalId="4" conEnlaces />);
    const enlaces = screen.getAllByRole("link");
    expect(enlaces).toHaveLength(6);
    expect(screen.getByRole("link", { name: /^Rechazadas: 2/ })).toHaveAttribute(
      "href", "/comprobantes?estado=rechazada&sucursalId=4",
    );
    for (const a of enlaces) {
      const slug = new URL(a.getAttribute("href")!, "http://x").searchParams.get("estado");
      expect(SLUGS_ESTADO_FISCAL).toContain(slug);
    }
  });

  it("sin acceso al listado muestra los números sin enlaces", () => {
    render(<ContadoresFiscales porEstado={porEstado} sucursalId="4" conEnlaces={false} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByTestId("contador-fiscal-no")).toHaveTextContent("14");
  });

  it("`No` es neutral aunque haya muchos; se destaca lo que pide actuar, solo si hay", () => {
    render(<ContadoresFiscales porEstado={porEstado} conEnlaces />);
    const clases = (slug: string) => screen.getByTestId(`contador-fiscal-${slug}`).firstElementChild!.className;
    expect(clases("no")).toContain("bg-slate-50");
    expect(clases("pendiente")).toContain("bg-slate-50");
    expect(clases("rechazada")).toContain("#FEF2F2");
    expect(clases("por-verificar")).toContain("#FFFBEB");
    expect(clases("inconsistente")).toContain("bg-slate-50");
  });
});
