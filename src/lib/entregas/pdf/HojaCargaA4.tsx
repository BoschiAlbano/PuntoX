/**
 * Hoja de carga en PDF tamaño A4 (SPEC-PROV-008, T10, D4 y PD11).
 *
 * Dibuja los `DatosHojaDeCarga` con `@react-pdf/renderer`, con el estilo de la factura A4
 * (`comprobantes/pdf/FacturaA4.tsx`): blanco y negro y una línea fina de acento arriba.
 * Tiene dos partes: "Para cargar" (total por artículo, para armar el vehículo) y "Paradas"
 * (en el orden de entrega, con lo que hay que cobrar y una línea para anotar el resultado).
 */
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { limpiarTexto } from "@/lib/comprobantes/pdf/FacturaA4";
import type { DatosHojaDeCarga } from "../hoja";
import {
  cantidadAr,
  fechaCorta,
  rubroYUbicacion,
  textoCobro,
  textoComprobante,
  textoCondicionPago,
} from "./textos";

export interface HojaCargaA4Props {
  datos: DatosHojaDeCarga;
}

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
  gris: { color: GRIS_TEXTO },

  titulo: { fontFamily: "Helvetica-Bold", fontSize: 15, marginBottom: 4 },
  cabecera: { borderWidth: 0.8, borderColor: NEGRO, padding: 8, marginBottom: 4 },

  seccion: {
    marginTop: 12,
    marginBottom: 4,
    fontFamily: "Helvetica-Bold",
    fontSize: 11,
    letterSpacing: 0.3,
  },

  // Para cargar
  tablaEncabezado: {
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
    paddingVertical: 3,
    paddingHorizontal: 4,
    borderBottomWidth: 0.5,
    borderColor: GRIS_LINEA,
  },
  colCodigo: { width: 46 },
  colDescripcion: { flex: 1, paddingRight: 6 },
  colRubro: { width: 130, paddingRight: 6 },
  colCantidad: { width: 70, textAlign: "right" },

  // Paradas
  parada: { marginBottom: 6, borderWidth: 0.8, borderColor: NEGRO, padding: 6 },
  paradaLinea: { flexDirection: "row", justifyContent: "space-between", marginBottom: 1.5 },
  paradaNombre: { fontFamily: "Helvetica-Bold", fontSize: 10.5, flex: 1, paddingRight: 8 },
  paradaCobro: { fontFamily: "Helvetica-Bold", fontSize: 11 },
  dato: { marginBottom: 1.5 },
  resultado: {
    marginTop: 5,
    flexDirection: "row",
    alignItems: "flex-end",
  },
  resultadoLinea: { flex: 1, borderBottomWidth: 0.6, borderColor: NEGRO, height: 12, marginLeft: 4 },

  sinParadas: { color: GRIS_TEXTO },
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

/** "Etiqueta: valor" en una línea; no dibuja nada si no hay valor. */
function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null | undefined }) {
  if (!valor) return null;
  return (
    <Text style={s.dato}>
      <Text style={s.negrita}>{limpiarTexto(etiqueta)}: </Text>
      {limpiarTexto(valor)}
    </Text>
  );
}

/** "Hoja de carga N.º 15 · martes 15/12" y el resto de los datos de la carga. */
function Encabezado({ carga }: { carga: DatosHojaDeCarga["carga"] }) {
  const fecha = fechaCorta(carga.fecha);
  return (
    <View>
      <Text style={s.titulo}>{`Hoja de carga N.º ${carga.numero}${fecha ? ` · ${fecha}` : ""}`}</Text>
      <View style={s.cabecera}>
        <Dato etiqueta="Depósito" valor={carga.deposito.nombre} />
        <Dato etiqueta="Zona" valor={carga.zona?.nombre} />
        <Dato etiqueta="Vehículo" valor={carga.vehiculo} />
        <Dato etiqueta="Chofer" valor={carga.chofer} />
        <Dato etiqueta="Observaciones" valor={carga.observaciones} />
      </View>
    </View>
  );
}

function Parada({ parada }: { parada: DatosHojaDeCarga["paradas"][number] }) {
  const comprobante = textoComprobante(parada);
  const lugar = [parada.direccion, parada.localidad].filter(Boolean).join(", ");
  return (
    <View style={s.parada} wrap={false}>
      <View style={s.paradaLinea}>
        <Text style={s.paradaNombre}>{limpiarTexto(`${parada.orden}. ${parada.cliente.nombre}`)}</Text>
        <Text style={s.paradaCobro}>{textoCobro(parada)}</Text>
      </View>
      <Dato etiqueta="Dirección" valor={lugar} />
      <Dato etiqueta="Teléfono" valor={parada.telefono} />
      <Dato etiqueta="Pedido" valor={`N.º ${parada.pedido.numero}`} />
      <Dato etiqueta="Comprobante" valor={comprobante} />
      <Dato etiqueta="Bultos" valor={cantidadAr(parada.bultos)} />
      <Dato etiqueta="Condición de pago" valor={textoCondicionPago(parada.condicionPago)} />
      <Dato etiqueta="Notas" valor={parada.notas} />
      <View style={s.resultado}>
        <Text style={s.negrita}>Resultado:</Text>
        <View style={s.resultadoLinea} />
      </View>
    </View>
  );
}

export function HojaCargaA4({ datos }: HojaCargaA4Props) {
  const { carga, totalPorArticulo, paradas } = datos;
  return (
    <Document
      title={limpiarTexto(`Hoja de carga N.º ${carga.numero}`)}
      author={limpiarTexto(carga.deposito.nombre)}
      creator="PuntoX"
    >
      <Page size="A4" style={s.pagina}>
        <View style={s.lineaAcento} fixed />
        <Text
          style={s.piePagina}
          fixed
          render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`}
        />

        <Encabezado carga={carga} />

        {/* Para cargar: el encabezado de la tabla se repite en cada página */}
        <Text style={s.seccion}>Para cargar</Text>
        <View style={s.tablaEncabezado} fixed>
          <Text style={s.colCodigo}>Código</Text>
          <Text style={s.colDescripcion}>Descripción</Text>
          <Text style={s.colRubro}>Rubro / Ubicación</Text>
          <Text style={s.colCantidad}>Cantidad</Text>
        </View>
        {totalPorArticulo.length === 0 ? (
          <Text style={s.sinParadas}>No hay artículos facturados para cargar.</Text>
        ) : (
          totalPorArticulo.map((a) => (
            <View key={a.articuloId} style={s.fila} wrap={false}>
              <Text style={s.colCodigo}>{a.codigo}</Text>
              <Text style={s.colDescripcion}>{limpiarTexto(a.descripcion)}</Text>
              <Text style={s.colRubro}>{limpiarTexto(rubroYUbicacion(a))}</Text>
              <Text style={s.colCantidad}>{limpiarTexto(`${cantidadAr(a.cantidad)} ${a.unidad}`)}</Text>
            </View>
          ))
        )}

        {/* Paradas: en el orden de entrega */}
        <Text style={s.seccion}>Paradas</Text>
        {paradas.length === 0 ? (
          <Text style={s.sinParadas}>La carga no tiene paradas.</Text>
        ) : (
          paradas.map((p) => <Parada key={p.paradaId} parada={p} />)
        )}
      </Page>
    </Document>
  );
}
