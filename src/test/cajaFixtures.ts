/**
 * Fixtures compartidos por los tests de la UI de caja (SPEC-CAJA-001 T16).
 * Imitan lo que devuelve GET /api/caja: la caja, la sesión con capacidades del
 * backend y el `resumenFinanciero` ya clasificado (ledger, snapshot o legacy).
 */
import type {
  Caja,
  CapacidadesSesionCaja,
  ResumenFinancieroCaja,
  SesionCajaDto,
} from "@/hooks/useCaja";

export const filasLedger = [
  { usuarioId: "1", usuarioNombre: "Juan Pérez", tipoPago: 1, direccion: "ENTRADA", monto: "5500.00" },
  { usuarioId: "1", usuarioNombre: "Juan Pérez", tipoPago: 1, direccion: "SALIDA", monto: "500.00" },
  { usuarioId: "1", usuarioNombre: "Juan Pérez", tipoPago: 2, direccion: "ENTRADA", monto: "3000.00" },
  { usuarioId: "2", usuarioNombre: "Ana López", tipoPago: 5, direccion: "ENTRADA", monto: "2000.00" },
] as const;

/** Apertura 1000 + 5500 - 500 de efectivo = 6000 esperado. */
export function resumenLedger(
  extra: Partial<ResumenFinancieroCaja> = {},
): ResumenFinancieroCaja {
  return {
    origen: "LEDGER",
    version: null,
    montoInicial: "1000.00",
    filas: filasLedger as any,
    efectivoEsperado: "6000.00",
    cuentaCorriente: null,
    integro: true,
    ...extra,
  };
}

export function capacidades(
  extra: Partial<CapacidadesSesionCaja> = {},
): CapacidadesSesionCaja {
  return {
    consultar: true,
    operar: true,
    cerrarOrdinariamente: false,
    cerrarExcepcionalmente: false,
    ...extra,
  };
}

export function sesion(extra: Partial<SesionCajaDto> = {}): SesionCajaDto {
  return {
    modalidad: "COMPARTIDA",
    responsable: { id: 1, nombre: "Juan Pérez" },
    esResponsable: false,
    suspendida: false,
    capacidades: capacidades(),
    ...extra,
  };
}

export function cajaAbierta(extra: Partial<Caja> = {}): Caja {
  return {
    Id: 7,
    UsuarioAperturaId: 1,
    MontoInicial: 1000,
    FechaApertura: "2026-12-10T11:00:00.000Z",
    UsuarioCierreId: null,
    FechaCierre: null,
    MontoCierre: null,
    TotalEntradaEfectivo: 0,
    TotalSalidaEfectivo: 0,
    TotalEntradaTarjeta: 0,
    TotalSalidaTarjeta: 0,
    TotalEntradaCheque: 0,
    TotalSalidaCheque: 0,
    TotalEntradaCtaCte: 0,
    TotalSalidaCtaCte: 0,
    TotalEntradaTransf: 0,
    TotalSalidaTransf: 0,
    Ganancia: 0,
    EstaEliminado: false,
    UsuarioApertura: { Id: 1, Nombre: "juan", NombreCompleto: "Juan Pérez" },
    UsuarioCierre: null,
    Movimiento: [],
    Gasto: [],
    ...extra,
  };
}

/** Caja cerrada con snapshot v1 (arqueo guardado). Contado 5890, esperado 5990. */
export function cajaCerradaSnapshot(extra: Record<string, unknown> = {}): Caja {
  return {
    ...cajaAbierta(),
    UsuarioCierreId: 2,
    FechaCierre: "2026-12-10T23:30:00.000Z",
    MontoCierre: "5890.00",
    UsuarioCierre: { Id: 2, Nombre: "ana", NombreCompleto: "Ana López" },
    EfectivoEsperadoCierre: "5990.00",
    DiferenciaCierre: "-100.00",
    MotivoDiferencia: "Vuelto mal dado",
    TipoCierre: "ORDINARIO",
    MotivoCierreExcepcional: null,
    ResumenFinancieroCierre: { filas: filasLedger },
    VersionResumenCierre: 1,
    ...extra,
  } as Caja;
}

/** Caja cerrada anterior al snapshot: sólo importes guardados. */
export function cajaCerradaLegacy(extra: Record<string, unknown> = {}): Caja {
  return {
    ...cajaAbierta(),
    UsuarioCierreId: 2,
    FechaCierre: "2026-01-10T23:30:00.000Z",
    MontoCierre: "4321.00",
    UsuarioCierre: { Id: 2, Nombre: "ana", NombreCompleto: "Ana López" },
    TotalEntradaEfectivo: "1111.00",
    TotalSalidaEfectivo: "222.00",
    ResumenFinancieroCierre: null,
    VersionResumenCierre: null,
    EfectivoEsperadoCierre: null,
    DiferenciaCierre: null,
    TipoCierre: null,
    ...extra,
  } as Caja;
}
