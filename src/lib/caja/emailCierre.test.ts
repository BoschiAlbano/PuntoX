import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { sendEmail } from "@/lib/email/send";
import { destinatariosAdministradores } from "@/lib/email/destinatarios";
import {
  type CajaParaEmail,
  emailCierreCaja,
  enviarEmailCierreCaja,
} from "./emailCierre";

vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn() },
  },
}));
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/email/destinatarios", () => ({
  destinatariosAdministradores: vi.fn(),
}));

const usuario = (nombre: string, apellido: string) => ({
  Nombre: nombre.toLowerCase(),
  Persona_Empleado: { Persona: { Nombre: nombre, Apellido: apellido } },
});

/** Snapshot v1: Juan (Efectivo 5.500 entra, 500 sale; Tarjeta 3.000) y Ana (Transferencia 2.000). */
const SNAPSHOT = {
  filas: [
    { usuarioId: "1", usuarioNombre: "Juan Pérez", tipoPago: 1, direccion: "ENTRADA", monto: "5500.00" },
    { usuarioId: "1", usuarioNombre: "Juan Pérez", tipoPago: 1, direccion: "SALIDA", monto: "500.00" },
    { usuarioId: "1", usuarioNombre: "Juan Pérez", tipoPago: 2, direccion: "ENTRADA", monto: "3000.00" },
    { usuarioId: "2", usuarioNombre: "Ana López", tipoPago: 5, direccion: "ENTRADA", monto: "2000.00" },
    { usuarioId: null, usuarioNombre: "Sin autor (histórico)", tipoPago: 1, direccion: "SALIDA", monto: "0.50" },
  ],
};

const caja = (over: Partial<CajaParaEmail> = {}): CajaParaEmail => ({
  MontoInicial: "1000.00",
  MontoCierre: "5899.50",
  FechaApertura: new Date("2026-11-26T11:00:00Z"), // 08:00 ART
  FechaCierre: new Date("2026-11-26T23:30:00Z"), // 20:30 ART
  EfectivoEsperadoCierre: "5999.50", // 1000 + 5500 - 500 - 0,50
  DiferenciaCierre: "-100.00",
  MotivoDiferencia: "Vuelto mal dado",
  TipoCierre: "ORDINARIO",
  MotivoCierreExcepcional: null,
  ResumenFinancieroCierre: SNAPSHOT,
  VersionResumenCierre: 1,
  // Proyecciones legacy con valores que NO coinciden a propósito: no deben mostrarse.
  TotalEntradaEfectivo: "9999.00",
  TotalSalidaEfectivo: "9999.00",
  Sucursal: { Nombre: "Centro" },
  Tenant: { Nombre: "Kiosco <Ana>" },
  Usuario_Caja_UsuarioAperturaIdToUsuario: usuario("Juan", "Pérez"),
  Usuario_Caja_UsuarioCierreIdToUsuario: usuario("Ana", "López"),
  ...over,
});

describe("emailCierreCaja", () => {
  it("destaca la diferencia en el asunto y en el cuerpo", () => {
    const { asunto, html, text } = emailCierreCaja(caja());
    expect(asunto).toBe("Caja cerrada con diferencia · Centro · Faltan $100,00");
    expect(html).toContain("Faltan $100,00");
    expect(html).toContain("#ba1a1a"); // tono de alerta
    expect(html).toContain("Kiosco &lt;Ana&gt;"); // escapado
    expect(html).toContain("Juan Pérez");
    expect(html).toContain("Ana López");
    expect(text).toContain("Efectivo esperado: $5.999,50");
    expect(text).toContain("Efectivo contado: $5.899,50");
    expect(text).toContain("Motivo de la diferencia: Vuelto mal dado");
    expect(text).toContain("Tipo de cierre: Ordinario");
  });

  it("presenta el snapshot por medio y por usuario, con entradas y salidas", () => {
    const { text } = emailCierreCaja(caja());
    // Totales del snapshot: entradas 10.500,00; salidas 500,50
    expect(text).toContain("Total entradas: $10.500,00");
    expect(text).toContain("Total salidas: $500,50");
    // Por medio (efectivo: 5.500 entran y 500,50 salen)
    expect(text).toContain("Efectivo · entradas: $5.500,00");
    expect(text).toContain("Efectivo · salidas: $500,50");
    expect(text).toContain("Tarjeta · entradas: $3.000,00");
    expect(text).toContain("Transferencia · entradas: $2.000,00");
    expect(text).not.toContain("Cheque");
    // Por usuario: aparece cada actor y el histórico desconocido como tal
    expect(text).toContain("JUAN PÉREZ");
    expect(text).toContain("ANA LÓPEZ");
    expect(text).toContain("SIN AUTOR (HISTÓRICO)");
  });

  it("no suma los acumuladores de la caja ni muestra la ganancia", () => {
    const { text, html } = emailCierreCaja(caja({ Ganancia: "4200.00" } as Partial<CajaParaEmail>));
    expect(text).not.toContain("9.999");
    expect(html).not.toContain("9.999");
    expect(text).not.toMatch(/ganancia/i);
    expect(html).not.toMatch(/ganancia/i);
  });

  it("sin diferencia, el asunto muestra el total de entradas y no hay motivo", () => {
    const { asunto, html, text } = emailCierreCaja(
      caja({ MontoCierre: "5999.50", DiferenciaCierre: "0.00", MotivoDiferencia: null }),
    );
    expect(asunto).toBe("Caja cerrada · Centro · $10.500,00");
    expect(html).toContain("Sin diferencia");
    expect(text).not.toContain("Motivo de la diferencia");
  });

  it("cierre excepcional: muestra el tipo y su motivo", () => {
    const { text } = emailCierreCaja(
      caja({ TipoCierre: "EXCEPCIONAL", MotivoCierreExcepcional: "Responsable ausente" }),
    );
    expect(text).toContain("Tipo de cierre: Excepcional");
    expect(text).toContain("Motivo del cierre excepcional: Responsable ausente");
  });

  it("caja legacy (sin snapshot): lo marca y no reconstruye arqueo", () => {
    const { asunto, text } = emailCierreCaja(
      caja({
        ResumenFinancieroCierre: null,
        VersionResumenCierre: null,
        EfectivoEsperadoCierre: null,
        DiferenciaCierre: null,
        MotivoDiferencia: null,
        TipoCierre: null,
        MontoCierre: "5900.00",
        TotalEntradaEfectivo: "5500.00",
        TotalSalidaEfectivo: "500.00",
      }),
    );
    expect(asunto).toBe("Caja cerrada · Centro");
    expect(text).toContain("antes del resumen versionado");
    expect(text).not.toContain("Efectivo esperado");
    expect(text).not.toContain("Diferencia");
    expect(text).toContain("Efectivo contado: $5.900,00");
  });

  it("snapshot dañado o de otra versión: avisa y no inventa importes", () => {
    const noSoportado = emailCierreCaja(caja({ VersionResumenCierre: 7 }));
    expect(noSoportado.text).toContain("versión que este sistema no reconoce");
    const danado = emailCierreCaja(caja({ ResumenFinancieroCierre: { filas: [{ monto: "x" }] } }));
    expect(danado.text).toContain("incompleto o dañado");
    expect(danado.text).not.toContain("Total entradas");
  });
});

describe("enviarEmailCierreCaja", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      NotificacionesCierreCaja: true,
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(caja() as any);
    vi.mocked(destinatariosAdministradores).mockResolvedValue({
      adminIds: [10n],
      emails: ["duenio@kiosco.com"],
    });
    vi.mocked(sendEmail).mockResolvedValue({ ok: true, id: "em_1" });
  });

  it("envía a los administradores cuando está activado", async () => {
    expect(await enviarEmailCierreCaja(3n, 5n)).toBe("enviado");
    expect(prisma.caja.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 3n, TenantId: 5n } }),
    );
    expect(vi.mocked(sendEmail).mock.calls[0][0].to).toEqual(["duenio@kiosco.com"]);
  });

  it("lee el snapshot y el arqueo guardados, no los acumuladores", async () => {
    await enviarEmailCierreCaja(3n, 5n);
    const select = vi.mocked(prisma.caja.findFirst).mock.calls[0][0]?.select as Record<string, unknown>;
    expect(select.ResumenFinancieroCierre).toBe(true);
    expect(select.VersionResumenCierre).toBe(true);
    expect(select.EfectivoEsperadoCierre).toBe(true);
    expect(select.DiferenciaCierre).toBe(true);
    expect(select.Ganancia).toBeUndefined();
    const { subject, text } = vi.mocked(sendEmail).mock.calls[0][0];
    expect(subject).toBe("Caja cerrada con diferencia · Centro · Faltan $100,00");
    expect(text).toContain("Total entradas: $10.500,00");
  });

  it("no hace nada si la opción está desactivada", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      NotificacionesCierreCaja: false,
    } as any);
    expect(await enviarEmailCierreCaja(3n, 5n)).toBe("desactivado");
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("si no hay administradores con email, no envía", async () => {
    vi.mocked(destinatariosAdministradores).mockResolvedValue({ adminIds: [], emails: [] });
    expect(await enviarEmailCierreCaja(3n, 5n)).toBe("sin_destinatarios");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("si el envío falla devuelve 'error' sin lanzar", async () => {
    vi.mocked(sendEmail).mockResolvedValue({ ok: false, error: "smtp" } as any);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(enviarEmailCierreCaja(3n, 5n)).resolves.toBe("error");
    errorSpy.mockRestore();
  });

  it("nunca lanza: si algo falla devuelve 'error'", async () => {
    vi.mocked(prisma.caja.findFirst).mockRejectedValue(new Error("db caída"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(enviarEmailCierreCaja(3n, 5n)).resolves.toBe("error");
    errorSpy.mockRestore();
  });
});
