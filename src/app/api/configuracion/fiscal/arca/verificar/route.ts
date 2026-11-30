import { NextRequest, NextResponse } from "next/server";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { getArcaConfig, verificarConexionArca } from "@/lib/services/arca.service";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({ req, permission: GET_PERMISSIONS.CONFIGURACION });
    if (!tenantId) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    await assertDentroDelLimite(LIMITES_API.arcaComercio, String(tenantId), "Demasiados pedidos a ARCA");

    // Pasamos 'false' para que permita probar la conexión incluso si el switch de facturación está apagado
    const arcaConfig = await getArcaConfig(BigInt(tenantId), false);
    
    if (!arcaConfig) {
      return NextResponse.json(
        { ok: false, error: "La facturación electrónica no está configurada o habilitada." },
        { status: 400 }
      );
    }

    const resultado = await verificarConexionArca(arcaConfig);

    if (resultado.ok) {
      return NextResponse.json({ 
        ok: true, 
        message: "Conexión exitosa con ARCA",
        puntosDeVenta: resultado.puntosDeVenta
      }, { status: 200 });
    } else {
      return NextResponse.json({ 
        ok: false, 
        error: "Error al conectar con ARCA", 
        details: resultado.error 
      }, { status: 400 });
    }
  } catch (error) {
    return handleError(error);
  }
}
