/**
 * Tests de RolForm: la matriz de permisos incluye el módulo "Supervisión de caja"
 * con sus tres niveles diferenciados.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import RolForm from "./RolForm";
import { PERMISSION_DEFINITIONS as DEFINICIONES_REALES } from "@/lib/constants/permissions";

// Estado del comercio de la sesión que lee RolForm del store.
const sesion = vi.hoisted(() => ({ tenant: null as { Tipo?: string } | null }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({ tenant: sesion.tenant }),
}));

// Suma un módulo ficticio solo para proveedores a las definiciones reales.
vi.mock("@/lib/constants/permissions", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/constants/permissions")>();
  const definiciones = {
    ...real.PERMISSION_DEFINITIONS,
    FICTICIO: {
      module: "ficticio",
      label: "Módulo ficticio",
      page: "ficticio:page",
      get: "ficticio:get",
      set: "ficticio:set",
      tipos: ["PROVEEDOR"],
    },
  };
  return {
    ...real,
    PERMISSION_DEFINITIONS: definiciones,
    modulosDePermisos: (tipo: never, d: never = definiciones as never) =>
      real.modulosDePermisos(tipo, d),
    clavesDeTipo: (tipo: never, d: never = definiciones as never) =>
      real.clavesDeTipo(tipo, d),
    moduloDeClave: (clave: string, d: never = definiciones as never) =>
      real.moduloDeClave(clave, d),
  };
});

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

describe("RolForm — módulos por tipo de comercio (R5)", () => {
  afterEach(() => {
    sesion.tenant = null;
  });

  /** Etiquetas de módulo en el orden en que aparecen en la matriz. */
  const modulosMostrados = () =>
    screen
      .getAllByRole("checkbox")
      .map((c) => c.closest("label")?.textContent ?? "");

  it("una tienda ve los módulos de siempre y los suyos, en el mismo orden, sin los de otro tipo", () => {
    sesion.tenant = { Tipo: "TIENDA" };
    montar();
    const esperados = Object.values(DEFINICIONES_REALES)
      .filter(
        (d) =>
          d.module !== "ficticio" &&
          d.module !== "vinculos" &&
          d.module !== "publicaciones" &&
          d.module !== "pedidos_b2b" &&
          d.module !== "entregas" &&
          d.module !== "reparto" &&
          d.module !== "comunicados" &&
          !("requiere" in d),
      )
      .map((d) => d.label);
    expect(modulosMostrados()).toEqual(esperados);
    expect(esperados).toHaveLength(18); // SPEC-STOCK-001 suma Transferencias
    expect(esperados).toContain("Marketplace");
    expect(screen.queryByText("Módulo ficticio")).not.toBeInTheDocument();
    expect(screen.queryByText("Vínculos comerciales")).not.toBeInTheDocument();
    expect(screen.queryByText("Publicaciones")).not.toBeInTheDocument();
    expect(screen.queryByText("Pedidos")).not.toBeInTheDocument();
    expect(screen.queryByText("Entregas")).not.toBeInTheDocument();
    expect(screen.queryByText("Reparto")).not.toBeInTheDocument();
    expect(screen.queryByText("Comunicados")).not.toBeInTheDocument();
  });

  it("sin tipo en la sesión (o desconocido) se comporta como una tienda", () => {
    sesion.tenant = null;
    montar();
    expect(screen.queryByText("Módulo ficticio")).not.toBeInTheDocument();
    cleanup();
    sesion.tenant = { Tipo: "RARO" };
    montar();
    expect(screen.queryByText("Módulo ficticio")).not.toBeInTheDocument();
  });

  it("un proveedor ve los módulos comunes y además el ficticio, que se guarda con sus claves", () => {
    sesion.tenant = { Tipo: "PROVEEDOR" };
    const { onSubmit } = montar();
    expect(screen.getByText("Módulo ficticio")).toBeInTheDocument();
    expect(screen.getByText("Supervisión de caja")).toBeInTheDocument();
    expect(screen.getByText("Vínculos comerciales")).toBeInTheDocument();
    expect(screen.getByText("Publicaciones")).toBeInTheDocument();
    expect(screen.getByText("Pedidos")).toBeInTheDocument();
    expect(screen.getByText("Entregas")).toBeInTheDocument();
    expect(screen.getByText("Reparto")).toBeInTheDocument();
    expect(screen.getByText("Comunicados")).toBeInTheDocument();
    expect(screen.queryByText("Marketplace")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Módulo ficticio: Escribir" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(onSubmit.mock.calls[0][0].permisos).toContain("ficticio:set");
  });
});
