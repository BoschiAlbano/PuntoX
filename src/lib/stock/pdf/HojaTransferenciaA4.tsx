/**
 * Hoja de transferencia en PDF A4 (SPEC-STOCK-001, D12), con el estilo de la hoja de carga
 * (`entregas/pdf/HojaCargaA4.tsx`): blanco y negro y una línea fina de acento arriba. La lleva
 * quien traslada la mercadería, con una columna en blanco para anotar lo recibido.
 */
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { limpiarTexto } from "@/lib/comprobantes/pdf/FacturaA4";
import { cantidadAr } from "@/lib/entregas/pdf/textos";
import type { DetalleTransferencia } from "@/lib/stock/transferenciasConsultas";

const NEGRO = "#111111";
const GRIS_TEXTO = "#444444";
const GRIS_LINEA = "#BBBBBB";
const GRIS_FONDO = "#EEEEEE";
/** Acento de DESIGN.md: solo una línea fina arriba. */
const ACENTO = "#0066FF";

// Sin `lineHeight` en la página: con eso no se dibuja el "Página x de y"
const s = StyleSheet.create({
  pagina: {
    fontFamily: "Helvetica",
    fontSize: 9,
    color: NEGRO,
    paddingTop: 26,
    paddingBottom: 46,
    paddingHorizontal: 28,
  },
  lineaAcento: { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: ACENTO },
  negrita: { fontFamily: "Helvetica-Bold" },
  titulo: { fontFamily: "Helvetica-Bold", fontSize: 15, marginBottom: 4 },
  cabecera: { borderWidth: 0.8, borderColor: NEGRO, padding: 8, marginBottom: 10 },
  dato: { marginBottom: 1.5 },
  encabezado: {
    flexDirection: "row",
    backgroundColor: GRIS_FONDO,
    borderWidth: 0.8,
    borderColor: NEGRO,
    paddingVertical: 4,
    paddingHorizontal: 4,
    fontFamily: "Helvetica-Bold",
  },
  fila: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderBottomWidth: 0.5,
    borderColor: GRIS_LINEA,
  },
  colCodigo: { width: 60 },
  colDescripcion: { flex: 1, paddingRight: 6 },
  colEnviada: { width: 70, textAlign: "right" },
  colRecibida: { width: 90, marginLeft: 14 },
  recibidaEnBlanco: { width: 90, marginLeft: 14, borderBottomWidth: 0.6, borderColor: NEGRO, height: 11 },
  firmas: { flexDirection: "row", justifyContent: "space-between", marginTop: 48 },
  firma: { width: 150, borderTopWidth: 0.8, borderColor: NEGRO, paddingTop: 3, textAlign: "center" },
  piePagina: {
    position: "absolute",
    bottom: 20,
    left: 28,
    right: 28,
    textAlign: "right",
    fontSize: 7.5,
    color: GRIS_TEXTO,
  },
});

const fechaAr = (fecha: Date): string =>
  new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(fecha);

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null | undefined }) {
  if (!valor) return null;
  return (
    <Text style={s.dato}>
      <Text style={s.negrita}>{limpiarTexto(etiqueta)}: </Text>
      {limpiarTexto(valor)}
    </Text>
  );
}

const lugar = (x: { nombre: string; direccion: string | null }) =>
  [x.nombre, x.direccion].filter(Boolean).join(" · ");

const ESTADO: Record<DetalleTransferencia["estado"], string> = {
  BORRADOR: "Borrador, sin enviar",
  ENVIADA: "En camino",
  RECIBIDA: "Recibida",
  ANULADA: "Anulada",
};

export function HojaTransferenciaA4({ datos }: { datos: DetalleTransferencia }) {
  return (
    <Document
      title={limpiarTexto(`Transferencia N.º ${datos.numero}`)}
      author={limpiarTexto(datos.origen.nombre)}
      creator="PuntoX"
    >
      <Page size="A4" style={s.pagina}>
        <View style={s.lineaAcento} fixed />
        <Text
          style={s.piePagina}
          fixed
          render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`}
        />
        <Text style={s.titulo}>{`Transferencia N.º ${datos.numero}`}</Text>
        <View style={s.cabecera}>
          <Dato etiqueta="Origen" valor={lugar(datos.origen)} />
          <Dato etiqueta="Destino" valor={lugar(datos.destino)} />
          <Dato etiqueta="Fecha" valor={fechaAr(datos.envio?.fecha ?? datos.creacion.fecha)} />
          <Dato etiqueta="Estado" valor={ESTADO[datos.estado]} />
          <Dato etiqueta="Preparó" valor={datos.envio?.usuario ?? datos.creacion.usuario} />
          <Dato etiqueta="Observaciones" valor={datos.observacion} />
        </View>

        {/* El encabezado se repite en cada página */}
        <View style={s.encabezado} fixed>
          <Text style={s.colCodigo}>Código</Text>
          <Text style={s.colDescripcion}>Descripción</Text>
          <Text style={s.colEnviada}>Enviado</Text>
          <Text style={s.colRecibida}>Recibido</Text>
        </View>
        {datos.renglones.map((r) => (
          <View key={r.articuloId} style={s.fila} wrap={false}>
            <Text style={s.colCodigo}>{r.codigo}</Text>
            <Text style={s.colDescripcion}>{limpiarTexto(r.descripcion)}</Text>
            <Text style={s.colEnviada}>{`${cantidadAr(r.enviada)}${r.tipoVenta === "PESO" ? " kg" : ""}`}</Text>
            <View style={s.recibidaEnBlanco} />
          </View>
        ))}

        <View style={s.firmas} wrap={false}>
          <Text style={s.firma}>Entregó</Text>
          <Text style={s.firma}>Trasladó</Text>
          <Text style={s.firma}>Recibió</Text>
        </View>
      </Page>
    </Document>
  );
}
