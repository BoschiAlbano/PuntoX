import { describe, it, expect } from "vitest";
import {
  motivoObligatorio,
  puedePedir,
  transicion,
  type AccionVinculo,
  type EstadoVinculo,
  type LadoVinculo,
} from "./estados";

const ESTADOS: EstadoVinculo[] = [
  "PENDIENTE",
  "APROBADO",
  "RECHAZADO",
  "SUSPENDIDO",
  "BLOQUEADO",
  "CANCELADO",
];
const ACCIONES: AccionVinculo[] = [
  "SOLICITAR",
  "ACEPTAR_INVITACION",
  "APROBAR",
  "RECHAZAR",
  "SUSPENDER",
  "BLOQUEAR",
  "REACTIVAR",
  "CANCELAR",
  "CAMBIAR_SUCURSAL",
];
const LADO_DE: Record<AccionVinculo, LadoVinculo> = {
  SOLICITAR: "TIENDA",
  ACEPTAR_INVITACION: "TIENDA",
  APROBAR: "PROVEEDOR",
  RECHAZAR: "PROVEEDOR",
  SUSPENDER: "PROVEEDOR",
  BLOQUEAR: "PROVEEDOR",
  REACTIVAR: "PROVEEDOR",
  CANCELAR: "TIENDA",
  CAMBIAR_SUCURSAL: "TIENDA",
};

/** Transiciones válidas (sin ACEPTAR_INVITACION, que depende del CUIT). */
const VALIDAS: Array<[EstadoVinculo | null, AccionVinculo, EstadoVinculo]> = [
  [null, "SOLICITAR", "PENDIENTE"],
  ["RECHAZADO", "SOLICITAR", "PENDIENTE"],
  ["CANCELADO", "SOLICITAR", "PENDIENTE"],
  ["PENDIENTE", "APROBAR", "APROBADO"],
  ["PENDIENTE", "RECHAZAR", "RECHAZADO"],
  ["APROBADO", "SUSPENDER", "SUSPENDIDO"],
  ["APROBADO", "BLOQUEAR", "BLOQUEADO"],
  ["SUSPENDIDO", "REACTIVAR", "APROBADO"],
  ["BLOQUEADO", "REACTIVAR", "APROBADO"],
  ["PENDIENTE", "CANCELAR", "CANCELADO"],
  ["APROBADO", "CANCELAR", "CANCELADO"],
  ["SUSPENDIDO", "CANCELAR", "CANCELADO"],
  ["PENDIENTE", "CAMBIAR_SUCURSAL", "PENDIENTE"],
  ["APROBADO", "CAMBIAR_SUCURSAL", "APROBADO"],
  ["SUSPENDIDO", "CAMBIAR_SUCURSAL", "SUSPENDIDO"],
];

function claveValida(e: EstadoVinculo | null, a: AccionVinculo) {
  return `${e}|${a}`;
}
const CLAVES_VALIDAS = new Set(VALIDAS.map(([e, a]) => claveValida(e, a)));

describe("transicion: tabla de transiciones válidas", () => {
  it.each(VALIDAS)("%s + %s -> %s", (estado, accion, esperado) => {
    expect(transicion(estado, accion, LADO_DE[accion])).toBe(esperado);
  });
});

describe("transicion: ACEPTAR_INVITACION (D4, D16)", () => {
  it.each([null, "RECHAZADO", "CANCELADO", "PENDIENTE"] as const)(
    "desde %s con CUIT coincidente queda APROBADO",
    (estado) => {
      expect(
        transicion(estado, "ACEPTAR_INVITACION", "TIENDA", { cuitCoincide: true }),
      ).toBe("APROBADO");
    },
  );

  it.each([null, "RECHAZADO", "CANCELADO", "PENDIENTE"] as const)(
    "desde %s sin CUIT coincidente queda PENDIENTE",
    (estado) => {
      expect(
        transicion(estado, "ACEPTAR_INVITACION", "TIENDA", { cuitCoincide: false }),
      ).toBe("PENDIENTE");
    },
  );

  it("sin indicar cuitCoincide se trata como no coincidente", () => {
    expect(transicion(null, "ACEPTAR_INVITACION", "TIENDA")).toBe("PENDIENTE");
  });

  it.each(["APROBADO", "SUSPENDIDO", "BLOQUEADO"] as const)(
    "desde %s responde 409 'Ya estás vinculado con este proveedor'",
    (estado) => {
      for (const cuitCoincide of [true, false]) {
        try {
          transicion(estado, "ACEPTAR_INVITACION", "TIENDA", { cuitCoincide });
          throw new Error("debía fallar");
        } catch (e) {
          expect(e).toMatchObject({
            statusCode: 409,
            message: "Ya estás vinculado con este proveedor",
          });
        }
      }
    },
  );

  it("el proveedor no puede aceptar una invitación", () => {
    expect(() => transicion(null, "ACEPTAR_INVITACION", "PROVEEDOR")).toThrow(
      expect.objectContaining({ statusCode: 409 }),
    );
  });
});

describe("transicion: todo lo demás es 409 con el estado actual", () => {
  const casos: Array<[EstadoVinculo | null, AccionVinculo]> = [];
  for (const estado of [null, ...ESTADOS]) {
    for (const accion of ACCIONES) {
      if (accion === "ACEPTAR_INVITACION") continue;
      if (CLAVES_VALIDAS.has(claveValida(estado, accion))) continue;
      casos.push([estado, accion]);
    }
  }

  it("la tabla de inválidas cubre lo esperado", () => {
    // 7 estados (con null) x 8 acciones = 56, menos las 15 válidas.
    expect(casos).toHaveLength(56 - VALIDAS.length);
  });

  it.each(casos)("%s + %s lanza 409", (estado, accion) => {
    expect(() => transicion(estado, accion, LADO_DE[accion])).toThrow(
      expect.objectContaining({ statusCode: 409 }),
    );
  });

  it("el mensaje incluye el estado actual en lenguaje simple", () => {
    const esperado: Record<EstadoVinculo, string> = {
      PENDIENTE: "pendiente de aprobación",
      APROBADO: "aprobado",
      RECHAZADO: "rechazado",
      SUSPENDIDO: "suspendido",
      BLOQUEADO: "bloqueado",
      CANCELADO: "cancelado",
    };
    for (const estado of ESTADOS) {
      // SOLICITAR falla en PENDIENTE, APROBADO, SUSPENDIDO, BLOQUEADO;
      // APROBAR falla en el resto.
      const accion: AccionVinculo = ["RECHAZADO", "CANCELADO"].includes(estado)
        ? "APROBAR"
        : "SOLICITAR";
      expect(() => transicion(estado, accion, LADO_DE[accion])).toThrow(
        expect.objectContaining({
          message: expect.stringContaining(esperado[estado]),
        }),
      );
    }
  });

  it("sin vínculo, el mensaje lo dice", () => {
    expect(() => transicion(null, "APROBAR", "PROVEEDOR")).toThrow(
      /todavía no hay un vínculo/,
    );
  });

  it("BLOQUEADO no se puede cancelar desde la tienda", () => {
    expect(() => transicion("BLOQUEADO", "CANCELAR", "TIENDA")).toThrow(
      expect.objectContaining({ statusCode: 409 }),
    );
  });

  it("BLOQUEADO no permite cambiar la sucursal", () => {
    expect(() => transicion("BLOQUEADO", "CAMBIAR_SUCURSAL", "TIENDA")).toThrow(
      expect.objectContaining({ statusCode: 409 }),
    );
  });
});

describe("transicion: el lado limita las acciones", () => {
  const cruzadas: Array<[AccionVinculo, LadoVinculo]> = ACCIONES.map((a) => [
    a,
    LADO_DE[a] === "TIENDA" ? "PROVEEDOR" : "TIENDA",
  ]);

  it.each(cruzadas)("%s hecha por %s lanza 409", (accion, lado) => {
    // Con cualquier estado: el lado se revisa antes que el estado.
    for (const estado of [null, ...ESTADOS]) {
      expect(() => transicion(estado, accion, lado)).toThrow(
        expect.objectContaining({ statusCode: 409 }),
      );
    }
  });

  it("la tienda no puede levantar un bloqueo", () => {
    expect(() => transicion("BLOQUEADO", "REACTIVAR", "TIENDA")).toThrow(
      expect.objectContaining({ statusCode: 409 }),
    );
  });

  it("el proveedor no puede solicitar ni cancelar", () => {
    expect(() => transicion(null, "SOLICITAR", "PROVEEDOR")).toThrow();
    expect(() => transicion("APROBADO", "CANCELAR", "PROVEEDOR")).toThrow();
  });
});

describe("motivoObligatorio", () => {
  it("es obligatorio al suspender y al bloquear", () => {
    expect(motivoObligatorio("SUSPENDER")).toBe(true);
    expect(motivoObligatorio("BLOQUEAR")).toBe(true);
  });

  it("es opcional en el resto de las acciones", () => {
    for (const accion of ACCIONES) {
      if (accion === "SUSPENDER" || accion === "BLOQUEAR") continue;
      expect(motivoObligatorio(accion)).toBe(false);
    }
  });
});

describe("puedePedir (R11)", () => {
  it("APROBADO puede pedir", () => {
    expect(puedePedir("APROBADO")).toBe("SI");
  });

  it("SUSPENDIDO va a revisión", () => {
    expect(puedePedir("SUSPENDIDO")).toBe("REVISION");
  });

  it.each(["PENDIENTE", "RECHAZADO", "BLOQUEADO", "CANCELADO", null] as const)(
    "%s no puede pedir",
    (estado) => {
      expect(puedePedir(estado)).toBe("NO");
    },
  );
});
