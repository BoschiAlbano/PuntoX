/**
 * Tests de RolForm: la matriz de permisos incluye el módulo "Supervisión de caja"
 * con sus tres niveles diferenciados.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import RolForm from "./RolForm";

function montar(permisos: string[] = []) {
  const onSubmit = vi.fn();
  render(
    <RolForm
      initialData={{
        Id: 5,
        nombre: "Supervisor de turno",
        tipo: "EMPLEADO" as any,
        descripcion: null,
        usuarios: 0,
        permisos,
      }}
      onSubmit={onSubmit}
      isSaving={false}
      onCancel={vi.fn()}
    />,
  );
  return { onSubmit };
}

describe("RolForm — Supervisión de caja", () => {
  it("muestra el módulo con page, get y set y una ayuda corta", () => {
    montar();
    expect(screen.getByText("Supervisión de caja")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Supervisión de caja: Página" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Supervisión de caja: Leer" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Supervisión de caja: Escribir" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/cierre excepcional de una caja ajena/)).toBeInTheDocument();
    expect(screen.getByText(/No permite operar la caja/)).toBeInTheDocument();
  });

  it("cada nivel se activa por separado y se envía con su clave", () => {
    const { onSubmit } = montar(["caja:page"]);
    fireEvent.click(screen.getByRole("button", { name: "Supervisión de caja: Leer" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    const enviado = onSubmit.mock.calls[0][0];
    expect(enviado.permisos).toContain("caja_supervision:get");
    expect(enviado.permisos).not.toContain("caja_supervision:page");
    expect(enviado.permisos).not.toContain("caja_supervision:set");
    // Los permisos de la caja operativa no se mezclan.
    expect(enviado.permisos).toContain("caja:page");
  });

  it("un rol sin supervisión la muestra apagada (no se da por defecto)", () => {
    montar(["caja:page", "caja:get", "caja:set"]);
    for (const nivel of ["Página", "Leer", "Escribir"]) {
      expect(
        screen.getByRole("button", { name: `Supervisión de caja: ${nivel}` }),
      ).toHaveAttribute("aria-pressed", "false");
    }
  });
});

describe("RolForm — módulos fiscales", () => {
  const modulos = ["Comprobantes", "Facturación", "Supervisión fiscal"];

  it("muestra los tres módulos con page, get y set apagados por defecto", () => {
    montar(["caja:page"]);
    for (const modulo of modulos) {
      for (const nivel of ["Página", "Leer", "Escribir"]) {
        expect(
          screen.getByRole("button", { name: `${modulo}: ${nivel}` }),
        ).toHaveAttribute("aria-pressed", "false");
      }
    }
  });

  it("explica que facturacion:set no resuelve inconsistencias y qué hace comprobantes:set", () => {
    montar();
    expect(screen.getByText(/reprocesar rechazados, autorizar pendientes y recuperar/)).toBeInTheDocument();
    expect(screen.getByText(/No da resolución de inconsistencias/)).toBeInTheDocument();
    expect(screen.getByText(/resolver inconsistencias fiscales con motivo obligatorio/)).toBeInTheDocument();
  });

  it("cada nivel se envía con su clave, sin mezclar módulos", () => {
    const { onSubmit } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Comprobantes: Escribir" }));
    fireEvent.click(screen.getByRole("button", { name: "Facturación: Leer" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    const enviado = onSubmit.mock.calls[0][0];
    expect(enviado.permisos).toEqual(
      expect.arrayContaining(["comprobantes:set", "facturacion:get"]),
    );
    expect(enviado.permisos).not.toContain("facturacion:set");
    expect(enviado.permisos).not.toContain("facturacion_supervision:set");
  });
});
