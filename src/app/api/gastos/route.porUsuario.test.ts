/**
 * Gastos en modalidad POR_USUARIO (SPEC-CAJA-002 T06, escenarios 9 y 13).
 *
 * Alta, edición y baja de un gasto se imputan SOLO a la caja propia de quien opera, y el
 * gasto lleva `Gasto.UsuarioId` del autor (sale de la sesión, nunca del body). La sesión
 * de caja corre de verdad (sin mockear `sesionCaja` ni los locks); solo Prisma es simulado.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST, PUT, DELETE } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import {
  CAJA_LAURA,
  CAJA_SOFIA,
  LAURA,
  MENSAJE_SIN_CAJA_PROPIA,
  PEDRO,
  SOFIA,
  SUCURSAL_ID,
  cajaAbiertaPorUsuario,
  cajasDeDetalles,
  cajasReclamadas,
  cajero,
  crearTxCajasPorUsuario,
  incrementosDeCaja,
  lockSucursalCompartido,
  type EscenarioCajas,
} from "@/test/cajaPorUsuario";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/sucursal/verifyUserBranch", () => ({ verifyUserBranchAccess: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    gasto: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const escenario = (over: Partial<EscenarioCajas> = {}): EscenarioCajas => ({
  usuarios: [cajero(LAURA), cajero(SOFIA), cajero(PEDRO)],
  cajas: [
    cajaAbiertaPorUsuario(CAJA_LAURA, LAURA),
    cajaAbiertaPorUsuario(CAJA_SOFIA, SOFIA),
  ],
  ...over,
});

/** Gasto de $2.500 en efectivo. */
const cuerpoGasto = {
  conceptoGastoId: 1,
  descripcion: "Bolsas y limpieza",
  pagos: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 2500 }],
};

function conSesion(usuarioId: bigint, esc: EscenarioCajas) {
  const t = crearTxCajasPorUsuario(esc);
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 1,
    usuarioId: Number(usuarioId),
    sucursalId: Number(SUCURSAL_ID),
    user: { id: `auth-${usuarioId}` },
  } as never);
  vi.mocked(prisma.$transaction).mockImplementationOnce((async (cb: (x: unknown) => unknown) =>
    cb(t.tx)) as never);
  return t;
}

const pedido = (url: string, method: string, body?: unknown) =>
  new NextRequest(`http://localhost:3000/api/gastos${url}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });

async function altaGasto(usuarioId: bigint, esc: EscenarioCajas, body: unknown = cuerpoGasto) {
  const t = conSesion(usuarioId, esc);
  // La base devuelve la fila creada; `SucursalId` va como número porque el
  // serializador de `src/DB/prisma.ts` (BigInt -> número) no corre en el test.
  t.tx.gasto.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...data,
    Id: 10n,
    SucursalId: Number(data.SucursalId),
  }));
  const res = await POST(pedido("", "POST", body));
  return { ...t, res };
}

/** Un gasto vigente de la caja de Laura, para editar o dar de baja. */
function hayGastoDeLaura() {
  vi.mocked(prisma.gasto.findFirst).mockResolvedValue({
    Id: 5n,
    CajaId: CAJA_LAURA,
    Caja: { SucursalId: SUCURSAL_ID },
  } as never);
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("POST /api/gastos POR_USUARIO — gasto con autoría correcta (escenario 13)", () => {
  it("Sofía registra $2.500 en efectivo: queda en su caja con Gasto.UsuarioId = Sofía", async () => {
    const { tx, res } = await altaGasto(SOFIA, escenario());
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(tx.gasto.create).toHaveBeenCalledTimes(1);
    expect(tx.gasto.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_SOFIA,
      UsuarioId: SOFIA,
      SucursalId: SUCURSAL_ID,
      Monto: 2500,
    });
    // la respuesta expone la caja y el autor del gasto
    expect(data.gasto).toMatchObject({ CajaId: Number(CAJA_SOFIA), UsuarioId: Number(SOFIA) });
    // la salida suma sólo a la caja de Sofía
    expect(cajasReclamadas(tx)).toEqual([CAJA_SOFIA]);
    expect(incrementosDeCaja(tx)).toEqual([{ TotalSalidaEfectivo: { increment: 2500 } }]);
    expect(cajasDeDetalles(tx)).toEqual([CAJA_SOFIA]);
    expect(tx.detalleCaja.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_SOFIA,
      TipoPago: TIPO_PAGO.EFECTIVO,
      Monto: -2500,
    });
  });

  it("el autor y la caja salen de la sesión: un UsuarioId o CajaId ajeno en el body se ignora", async () => {
    const { tx } = await altaGasto(SOFIA, escenario(), {
      ...cuerpoGasto,
      usuarioId: Number(LAURA),
      UsuarioId: Number(LAURA),
      cajaId: Number(CAJA_LAURA),
      CajaId: Number(CAJA_LAURA),
    });

    const data = tx.gasto.create.mock.calls[0][0].data;
    expect(data.UsuarioId).toBe(SOFIA);
    expect(data.CajaId).toBe(CAJA_SOFIA);
    expect(cajasReclamadas(tx)).toEqual([CAJA_SOFIA]);
  });

  it("dos cajeros registran gastos en la misma sucursal: cada gasto en su caja y a nombre de su autor", async () => {
    const deLaura = await altaGasto(LAURA, escenario());
    const deSofia = await altaGasto(SOFIA, escenario());

    expect(deLaura.tx.gasto.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_LAURA,
      UsuarioId: LAURA,
    });
    expect(deSofia.tx.gasto.create.mock.calls[0][0].data).toMatchObject({
      CajaId: CAJA_SOFIA,
      UsuarioId: SOFIA,
    });
    expect(cajasReclamadas(deLaura.tx)).not.toContain(CAJA_SOFIA);
    expect(cajasReclamadas(deSofia.tx)).not.toContain(CAJA_LAURA);
  });

  it("toma el lock de la sucursal COMPARTIDO", async () => {
    const { locks } = await altaGasto(SOFIA, escenario());

    expect(lockSucursalCompartido(locks)).toBe(true);
  });

  it("Pedro sin caja propia: 409 'Abrí tu caja' y el gasto no se crea (escenario 9)", async () => {
    const { tx, res } = await altaGasto(PEDRO, escenario());
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.message).toBe(MENSAJE_SIN_CAJA_PROPIA);
    expect(tx.gasto.create).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
  });
});

describe("PUT /api/gastos POR_USUARIO — edición", () => {
  const edicion = {
    conceptoGastoId: 1,
    descripcion: "Bolsas (corregido)",
    pagos: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 3000 }],
  };

  async function editar(usuarioId: bigint, esc: EscenarioCajas) {
    hayGastoDeLaura();
    const t = conSesion(usuarioId, esc);
    t.tx.formaPago.findMany.mockResolvedValue([{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 2500 }]);
    t.tx.gasto.findFirstOrThrow.mockResolvedValue({
      Id: 5n,
      CajaId: CAJA_LAURA,
      ConceptoGastoId: 1n,
      TenantId: 1n,
      UsuarioId: LAURA,
    });
    const res = await PUT(pedido("?id=5", "PUT", edicion));
    return { ...t, res };
  }

  it("Laura edita su gasto: revierte y reaplica los importes sólo sobre su caja, y no cambia el autor", async () => {
    const { tx, res } = await editar(LAURA, escenario());

    expect(res.status).toBe(200);
    expect(cajasReclamadas(tx)).toEqual([CAJA_LAURA]);
    expect(incrementosDeCaja(tx)).toEqual([
      { TotalSalidaEfectivo: { decrement: 2500 } },
      { TotalSalidaEfectivo: { increment: 3000 } },
    ]);
    // el reclamo del gasto es de su caja y no pisa al autor
    const reclamo = tx.gasto.updateMany.mock.calls[0][0];
    expect(reclamo.where).toMatchObject({ Id: 5n, CajaId: CAJA_LAURA });
    expect(reclamo.data).not.toHaveProperty("UsuarioId");
    expect(reclamo.data).not.toHaveProperty("CajaId");
  });

  it("Sofía no puede editar el gasto de Laura: 409, sin tocar el gasto ni ninguna caja", async () => {
    const { tx, res } = await editar(SOFIA, escenario());

    expect(res.status).toBe(409);
    expect(tx.gasto.updateMany).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.formaPago.createMany).not.toHaveBeenCalled();
  });

  it("un usuario sin caja propia (Pedro) tampoco puede editarlo: 409 'Abrí tu caja'", async () => {
    const { tx, res } = await editar(PEDRO, escenario());
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.message).toBe(MENSAJE_SIN_CAJA_PROPIA);
    expect(tx.gasto.updateMany).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/gastos POR_USUARIO — baja", () => {
  async function eliminar(usuarioId: bigint, esc: EscenarioCajas) {
    hayGastoDeLaura();
    const t = conSesion(usuarioId, esc);
    t.tx.formaPago.findMany.mockResolvedValue([{ TipoPago: TIPO_PAGO.EFECTIVO, Monto: 2500 }]);
    const res = await DELETE(pedido("?id=5", "DELETE"));
    return { ...t, res };
  }

  it("Laura da de baja su gasto: revierte el importe sólo en su caja", async () => {
    const { tx, res } = await eliminar(LAURA, escenario());

    expect(res.status).toBe(200);
    expect(cajasReclamadas(tx)).toEqual([CAJA_LAURA]);
    expect(incrementosDeCaja(tx)).toEqual([{ TotalSalidaEfectivo: { decrement: 2500 } }]);
    expect(tx.gasto.updateMany.mock.calls[0][0].where).toMatchObject({
      Id: 5n,
      CajaId: CAJA_LAURA,
    });
  });

  it("Sofía no puede dar de baja el gasto de Laura: 409 y la caja de Laura queda intacta", async () => {
    const { tx, res } = await eliminar(SOFIA, escenario());

    expect(res.status).toBe(409);
    expect(tx.gasto.updateMany).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.formaPago.updateMany).not.toHaveBeenCalled();
  });
});
