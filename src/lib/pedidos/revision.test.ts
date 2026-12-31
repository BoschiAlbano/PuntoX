import { beforeEach, describe, expect, it, vi } from "vitest";

const { estadoDeClientes } = vi.hoisted(() => ({ estadoDeClientes: vi.fn() }));
vi.mock("@/lib/cuentaCorriente/movimientos", () => ({
  estadoDeClientes,
  hoyArgentina: () => "2026-12-16",
}));

import {
  leerEstadoCuenta,
  leerSituacionCliente,
  motivosRevision,
  pedidosEnCursoCtaCte,
  ORDEN_MOTIVOS,
  type DatosRevision,
  type DbRevision,
} from "./revision";

/** Un cliente de confianza: nada dispara la revisión. */
function datos(cambios: Partial<DatosRevision> = {}): DatosRevision {
  return {
    vinculo: { estado: "APROBADO" },
    cliente: { TieneLimiteCompra: false, MontoMaximoCtaCte: 0 },
    estadoCta: { saldo: 0, vencido: 0, diasAtraso: 0 },
    perfil: { DiasToleranciaDeudaVencida: 0, RevisarTodosLosPedidos: false },
    condicionPago: "CTA_CTE",
    total: 50_000,
    enCursoCtaCte: 0,
    ...cambios,
  };
}

describe("motivosRevision", () => {
  it("un cliente de confianza no necesita revisión", () => {
    expect(motivosRevision(datos())).toEqual({ motivo: null, detalle: null, todos: [] });
  });

  it("VINCULO_SUSPENDIDO", () => {
    const r = motivosRevision(datos({ vinculo: { estado: "SUSPENDIDO" } }));
    expect(r.motivo).toBe("VINCULO_SUSPENDIDO");
    expect(r.todos).toHaveLength(1);
  });

  it("DEUDA_VENCIDA con el detalle de la spec", () => {
    const r = motivosRevision(
      datos({ estadoCta: { saldo: 85_000, vencido: 85_000, diasAtraso: 12 } }),
    );
    expect(r.motivo).toBe("DEUDA_VENCIDA");
    expect(r.detalle).toBe("Debe $85.000 vencidos hace 12 días");
  });

  it("deuda vencida hace un día va en singular (contra entrega sin pagar, CTA-8)", () => {
    const r = motivosRevision(
      datos({
        condicionPago: "CONTRA_ENTREGA",
        estadoCta: { saldo: 40_000, vencido: 40_000, diasAtraso: 1 },
      }),
    );
    expect(r.motivo).toBe("DEUDA_VENCIDA");
    expect(r.detalle).toBe("Debe $40.000 vencidos hace 1 día");
  });

  it("deuda que vence hoy (0 días de atraso) no cuenta: el mismo día no entra en revisión", () => {
    const r = motivosRevision(
      datos({ estadoCta: { saldo: 40_000, vencido: 0, diasAtraso: 0 } }),
    );
    expect(r.motivo).toBeNull();
  });

  it("la tolerancia: solo cuenta lo que supera los días tolerados", () => {
    const cta = { saldo: 1000, vencido: 1000, diasAtraso: 5 };
    const perfil = (dias: number) => ({
      DiasToleranciaDeudaVencida: dias,
      RevisarTodosLosPedidos: false,
    });
    expect(motivosRevision(datos({ estadoCta: cta, perfil: perfil(5) })).motivo).toBeNull();
    expect(motivosRevision(datos({ estadoCta: cta, perfil: perfil(4) })).motivo).toBe(
      "DEUDA_VENCIDA",
    );
  });

  describe("SUPERA_CREDITO", () => {
    const base = {
      cliente: { TieneLimiteCompra: true, MontoMaximoCtaCte: 500_000 },
      estadoCta: { saldo: 420_000, vencido: 0, diasAtraso: 0 },
      enCursoCtaCte: 50_000,
    };

    it("límite 500.000, saldo 420.000 y 50.000 en curso: 60.000 a cuenta corriente supera", () => {
      const r = motivosRevision(datos({ ...base, total: 60_000 }));
      expect(r.motivo).toBe("SUPERA_CREDITO");
      expect(r.detalle).toBe("Supera el crédito disponible de $30.000");
    });

    it("el mismo pedido contra entrega no controla el crédito", () => {
      const r = motivosRevision(datos({ ...base, total: 60_000, condicionPago: "CONTRA_ENTREGA" }));
      expect(r.motivo).toBeNull();
    });

    it("anticipado tampoco controla el crédito", () => {
      expect(
        motivosRevision(datos({ ...base, total: 60_000, condicionPago: "ANTICIPADO" })).motivo,
      ).toBeNull();
    });

    it("justo en el disponible no supera", () => {
      expect(motivosRevision(datos({ ...base, total: 30_000 })).motivo).toBeNull();
    });

    it("sin límite no se controla", () => {
      const r = motivosRevision(
        datos({ ...base, cliente: { TieneLimiteCompra: false, MontoMaximoCtaCte: 500_000 }, total: 900_000 }),
      );
      expect(r.motivo).toBeNull();
    });

    it("con el crédito agotado el disponible que se muestra es 0", () => {
      const r = motivosRevision(
        datos({ ...base, estadoCta: { saldo: 600_000, vencido: 0, diasAtraso: 0 }, total: 1000 }),
      );
      expect(r.detalle).toBe("Supera el crédito disponible de $0");
    });
  });

  it("REVISION_MANUAL", () => {
    const r = motivosRevision(
      datos({ perfil: { DiasToleranciaDeudaVencida: 0, RevisarTodosLosPedidos: true } }),
    );
    expect(r.motivo).toBe("REVISION_MANUAL");
  });

  it("guarda el primero según el orden y un detalle con todos", () => {
    const r = motivosRevision(
      datos({
        vinculo: { estado: "SUSPENDIDO" },
        estadoCta: { saldo: 85_000, vencido: 85_000, diasAtraso: 12 },
        cliente: { TieneLimiteCompra: true, MontoMaximoCtaCte: 100_000 },
        perfil: { DiasToleranciaDeudaVencida: 0, RevisarTodosLosPedidos: true },
        total: 60_000,
      }),
    );
    expect(r.motivo).toBe("VINCULO_SUSPENDIDO");
    expect(r.todos.map((t) => t.motivo)).toEqual([...ORDEN_MOTIVOS]);
    expect(r.detalle).toContain("Debe $85.000 vencidos hace 12 días");
    expect(r.detalle).toContain("Supera el crédito disponible");
    expect(r.detalle).toContain("revisa todos los pedidos");
  });

  it("un cliente sin PuntoX (sin vínculo) no suma el motivo del vínculo", () => {
    expect(motivosRevision(datos({ vinculo: null })).motivo).toBeNull();
  });

  it("recorta el detalle a 500 caracteres", () => {
    const r = motivosRevision(
      datos({
        vinculo: { estado: "SUSPENDIDO" },
        estadoCta: { saldo: 1, vencido: 1, diasAtraso: 3 },
      }),
    );
    expect((r.detalle ?? "").length).toBeLessThanOrEqual(500);
  });
});

describe("lectura de la situación del cliente", () => {
  beforeEach(() => vi.clearAllMocks());

  function armarDb(sumaEnCurso: number | null) {
    const aggregate = vi.fn().mockResolvedValue({ _sum: { Total: sumaEnCurso } });
    return { db: { comprobante: {}, pedidoB2B: { aggregate } } as unknown as DbRevision, aggregate };
  }

  it("lee la cuenta del proveedor y suma los pedidos PENDIENTE a cuenta corriente", async () => {
    estadoDeClientes.mockResolvedValue(
      new Map([["9", { saldo: 420000, vencido: 0, diasAtraso: 0, enEspera: 1500 }]]),
    );
    const { db, aggregate } = armarDb(50_000);

    const s = await leerSituacionCliente(db, 7, 9);

    expect(s).toEqual({
      estadoCta: { saldo: 420000, vencido: 0, diasAtraso: 0, enEspera: 1500 },
      enCursoCtaCte: 50_000,
    });
    expect(estadoDeClientes).toHaveBeenCalledWith(db, 7n, [9n], "2026-12-16");
    expect(aggregate.mock.calls[0][0].where).toEqual({
      ProveedorTenantId: 7n,
      PersonaClienteId: 9n,
      Estado: "PENDIENTE",
      // Lo entregado en la calle se debe aunque sea contado: su cobro ya bajó el saldo
      OR: [{ CondicionPago: "CTA_CTE" }, { EntregadoEnCalle: true }],
    });
  });

  it("sin movimientos ni pedidos todo es 0", async () => {
    estadoDeClientes.mockResolvedValue(new Map());
    const { db } = armarDb(null);
    const s = await leerSituacionCliente(db, 7, 9);
    expect(s.estadoCta).toEqual({ saldo: 0, vencido: 0, diasAtraso: 0, enEspera: 0 });
    expect(s.enCursoCtaCte).toBe(0);
  });

  it("las funciones sueltas leen lo mismo", async () => {
    estadoDeClientes.mockResolvedValue(new Map());
    const { db } = armarDb(10);
    expect((await leerEstadoCuenta(db, 7, 9)).saldo).toBe(0);
    expect(await pedidosEnCursoCtaCte(db, 7, 9)).toBe(10);
  });
});
