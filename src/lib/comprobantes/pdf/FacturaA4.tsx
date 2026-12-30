/**
 * Factura (y notas, presupuestos y remitos) en PDF tamaño A4 (SPEC-COMP-002, §5.4).
 *
 * Dibuja una `RepresentacionComprobante` con `@react-pdf/renderer`: solo usa lo
 * que trae la representación. El QR y el logo ya vienen resueltos como imagen
 * (los arma `generarPdf.ts`); si faltan, el PDF sale sin ellos.
 * Es un documento fiscal: blanco y negro, con una línea fina de acento arriba.
 */
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { RenglonRepresentacion, RepresentacionComprobante } from "../representacion";

/** Imagen ya descargada o generada, en un formato que acepta el PDF. */
export interface ImagenPdf {
  data: Buffer;
  format: "png" | "jpg";
}

export interface FacturaA4Props {
  representacion: RepresentacionComprobante;
  /** QR de ARCA como PNG; sin esto, el bloque de ARCA sale sin QR. */
  qr?: ImagenPdf | null;
  /** Logo del comercio como PNG o JPG; sin esto, el PDF sale sin logo. */
  logo?: ImagenPdf | null;
}

// Sin cortar palabras con guiones: en un comprobante los códigos no se parten
Font.registerHyphenationCallback((palabra) => [palabra]);

// ---------------------------------------------------------------------------
// Formato (es-AR, a mano para no depender del ICU del servidor)
// ---------------------------------------------------------------------------

/** Con separador de miles ("." ) y coma decimal. */
function numeroAr(valor: number, decimales: number): string {
  const [entero, decimal] = Math.abs(valor).toFixed(decimales).split(".");
  const miles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const signo = valor < 0 ? "-" : "";
  return decimal ? `${signo}${miles},${decimal}` : `${signo}${miles}`;
}

/** "$ 1.234,56" */
export function formatearImporte(valor: number): string {
  return `$ ${numeroAr(valor, 2)}`;
}

/** Cantidad con hasta 3 decimales, sin ceros de más ("1", "0,5", "1,25"). */
export function formatearCantidad(valor: number): string {
  const [entero, decimal] = valor.toFixed(3).split(".");
  const recortado = decimal.replace(/0+$/, "");
  return recortado ? `${numeroAr(Number(entero), 0)},${recortado}` : numeroAr(Number(entero), 0);
}

/** Alícuota en porcentaje: 21 → "21", 10.5 → "10,5". */
function formatearAlicuota(valor: number): string {
  return String(valor).replace(".", ",");
}

/** "2026-12-03" → "03/12/2026". */
export function formatearFecha(dia: string | null): string {
  if (!dia) return "";
  const [anio, mes, d] = dia.split("-");
  return anio && mes && d ? `${d}/${mes}/${anio}` : dia;
}

/** CUIT/CUIL de 11 dígitos con guiones; el resto, tal cual. */
function formatearCuit(cuit: string): string {
  const digitos = cuit.replace(/\D/g, "");
  return digitos.length === 11
    ? `${digitos.slice(0, 2)}-${digitos.slice(2, 10)}-${digitos.slice(10)}`
    : cuit;
}

/** DNI con puntos de miles. */
function formatearDni(dni: string): string {
  return dni.replace(/\D/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** "006" a partir del código de ARCA. */
function codigoTresDigitos(codigo: number): string {
  return String(codigo).padStart(3, "0");
}

// Lo que dibuja Helvetica (WinAnsi): Latin-1 más la puntuación de Windows-1252
const PUNTUACION_WINANSI = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";

/**
 * Deja solo caracteres que la fuente estándar sabe dibujar (tildes y ñ sí;
 * emojis y alfabetos raros se cambian por "?"). Evita cuadraditos o errores.
 */
export function limpiarTexto(texto: string): string {
  return Array.from(texto)
    .map((c) => {
      const cp = c.codePointAt(0) ?? 0;
      if (c === "\n") return c;
      if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return " ";
      if (cp <= 0xff || PUNTUACION_WINANSI.includes(c)) return c;
      return "?";
    })
    .join("");
}

// ---------------------------------------------------------------------------
// Estilos
// ---------------------------------------------------------------------------

const NEGRO = "#111111";
const GRIS_TEXTO = "#444444";
const GRIS_LINEA = "#BBBBBB";
const GRIS_FONDO = "#EEEEEE";
/** Acento de DESIGN.md: solo una línea fina arriba. */
const ACENTO = "#0066FF";

const s = StyleSheet.create({
  // Sin `lineHeight` acá: con eso `@react-pdf/renderer` no dibuja el "Página x de y" (texto con `render`)
  pagina: {
    fontFamily: "Helvetica",
    fontSize: 8.5,
    color: NEGRO,
    paddingTop: 26,
    paddingBottom: 46,
    paddingHorizontal: 28,
  },
  lineaAcento: { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: ACENTO },
  dato: { marginBottom: 1.5 },
  negrita: { fontFamily: "Helvetica-Bold" },
  gris: { color: GRIS_TEXTO },

  // Encabezado
  caja: { borderWidth: 0.8, borderColor: NEGRO },
  encabezado: { flexDirection: "row", borderWidth: 0.8, borderColor: NEGRO },
  encLado: { flex: 1, padding: 8 },
  encCentro: {
    width: 74,
    alignItems: "center",
    paddingTop: 6,
    paddingHorizontal: 4,
    borderLeftWidth: 0.8,
    borderRightWidth: 0.8,
    borderColor: NEGRO,
  },
  letraCaja: {
    width: 46,
    height: 44,
    borderWidth: 1.2,
    borderColor: NEGRO,
    alignItems: "center",
    justifyContent: "center",
  },
  letra: { fontFamily: "Helvetica-Bold", fontSize: 30 },
  codigo: { fontSize: 7.5, marginTop: 3, textAlign: "center" },
  logo: { maxWidth: 120, maxHeight: 48, objectFit: "contain", marginBottom: 5, alignSelf: "flex-start" },
  razonSocial: { fontFamily: "Helvetica-Bold", fontSize: 13, marginBottom: 2 },
  tipo: { fontFamily: "Helvetica-Bold", fontSize: 17, marginBottom: 6 },
  numero: { fontFamily: "Helvetica-Bold", fontSize: 10.5, marginBottom: 4 },

  // Aviso de "no válido como factura"
  noValida: {
   
    marginTop: 6,
    borderWidth: 1.5,
    borderColor: NEGRO,
    paddingVertical: 5,
    textAlign: "center",
    fontFamily: "Helvetica-Bold",
    fontSize: 12,
    letterSpacing: 0.4,
  },
  // Devolución: a qué comprobante corrige
  referencia: {
    marginTop: 4,
    textAlign: "center",
    fontFamily: "Helvetica-Bold",
    fontSize: 10,
  },

  // Receptor
  receptor: { flexDirection: "row", marginTop: 6, borderWidth: 0.8, borderColor: NEGRO, padding: 8 },
  receptorIzq: { flex: 1 },
  receptorDer: { width: 150 },

  // Tabla
  tablaEncabezado: {
   
    flexDirection: "row",
    marginTop: 8,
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
  colCodigo: { width: 56 },
  colDescripcion: { flex: 1, paddingRight: 6 },
  colCantidad: { width: 44, textAlign: "right" },
  colPrecio: { width: 66, textAlign: "right" },
  colAlicuota: { width: 44, textAlign: "right" },
  colSubtotal: { width: 70, textAlign: "right" },

  // Pie del documento
  fin: { flexDirection: "row", marginTop: 10 },
  // Lugar reservado para el IVA contenido (Ley 27.743): sin borde hasta que lo confirme el contador
  reservaIvaContenido: { flex: 1, minHeight: 64, marginRight: 14 },
  totales: { width: 235 },
  filaTotal: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  filaTotalFinal: {
   
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 3,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: NEGRO,
    backgroundColor: GRIS_FONDO,
    fontFamily: "Helvetica-Bold",
    fontSize: 11,
  },

  arca: {
    flexDirection: "row",
    marginTop: 12,
    paddingTop: 8,
    borderTopWidth: 0.8,
    borderColor: NEGRO,
    alignItems: "center",
  },
  qr: { width: 86, height: 86, marginRight: 12 },
  leyendaFiscal: { marginTop: 8, borderWidth: 0.8, borderColor: NEGRO, padding: 6, fontSize: 8 },
  piePersonalizado: { marginTop: 8, fontSize: 8, color: GRIS_TEXTO, textAlign: "center" },

  // Pie fijo de cada página
  piePaginaIzq: { position: "absolute", bottom: 20, left: 28, right: 28, fontSize: 7.5, fontFamily: "Helvetica-Bold", color: GRIS_TEXTO },
  piePaginaDer: { position: "absolute", bottom: 20, left: 28, right: 28, textAlign: "right", fontSize: 7.5, color: GRIS_TEXTO },
});

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------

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

function FilaTotal({ etiqueta, valor }: { etiqueta: string; valor: number }) {
  return (
    <View style={s.filaTotal}>
      <Text>{limpiarTexto(etiqueta)}</Text>
      <Text>{formatearImporte(valor)}</Text>
    </View>
  );
}

/** Un renglón de la tabla; no se parte entre dos páginas. */
function FilaRenglon({ renglon, conAlicuota }: { renglon: RenglonRepresentacion; conAlicuota: boolean }) {
  return (
    <View style={s.fila} wrap={false}>
      <Text style={s.colCodigo}>{limpiarTexto(renglon.codigo)}</Text>
      <Text style={s.colDescripcion}>{limpiarTexto(renglon.descripcion)}</Text>
      <Text style={s.colCantidad}>{formatearCantidad(renglon.cantidad)}</Text>
      <Text style={s.colPrecio}>{numeroAr(renglon.precioUnitario, 2)}</Text>
      {conAlicuota ? <Text style={s.colAlicuota}>{formatearAlicuota(renglon.alicuota)}</Text> : null}
      <Text style={s.colSubtotal}>{numeroAr(renglon.subtotal, 2)}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Documento
// ---------------------------------------------------------------------------

export function FacturaA4({ representacion: r, qr, logo }: FacturaA4Props) {
  const { emisor, receptor } = r.datos;
  const esA = r.letra === "A";
  // Los presupuestos y remitos no llevan letra fiscal: la "X" es la marca de documento no fiscal
  const letra = r.letra ?? "X";
  const nombreReceptor = receptor
    ? [receptor.nombre, receptor.apellido].filter(Boolean).join(" ").trim() || "Consumidor Final"
    : "Consumidor Final";
  const documentoReceptor =
    receptor?.documento && receptor.tipoDocumento
      ? receptor.tipoDocumento === "CUIT"
        ? formatearCuit(receptor.documento)
        : formatearDni(receptor.documento)
      : null;
  const condicionIvaReceptor = receptor?.condicionIva ?? (receptor ? null : "Consumidor Final");

  // Todos los renglones menos el último, que viaja con el cierre
  const renglones = r.renglones.slice(0, -1);
  const ultimo = r.renglones.at(-1) ?? null;

  const titulo = `${r.tipo}${r.letra ? ` ${r.letra}` : ""} ${r.numeroCompleto}`;

  return (
    <Document title={limpiarTexto(titulo)} author={limpiarTexto(emisor.razonSocial)} creator="PuntoX">
      <Page size="A4" style={s.pagina}>
        <View style={s.lineaAcento} fixed />

        {/* Pie fijo: aviso de no válido (si corresponde) y número de página */}
        {r.leyendaNoValida ? (
          <Text style={s.piePaginaIzq} fixed>
            {limpiarTexto(r.leyendaNoValida)}
          </Text>
        ) : null}
        <Text
          style={s.piePaginaDer}
          fixed
          render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`}
        />

        {/* Encabezado: emisor a la izquierda, letra al centro, comprobante a la derecha */}
        <View style={s.encabezado}>
          <View style={s.encLado}>
            {logo ? <Image src={logo} style={s.logo} /> : null}
            <Text style={s.razonSocial}>{limpiarTexto(emisor.razonSocial)}</Text>
            {emisor.nombreFantasia && emisor.nombreFantasia !== emisor.razonSocial ? (
              <Text>{limpiarTexto(emisor.nombreFantasia)}</Text>
            ) : null}
            <Dato etiqueta="Domicilio" valor={emisor.domicilio} />
            <Dato etiqueta="Condición frente al IVA" valor={emisor.condicionIva} />
            <Dato etiqueta="Teléfono" valor={emisor.telefono} />
          </View>

          <View style={s.encCentro}>
            <View style={s.letraCaja}>
              <Text style={s.letra}>{letra}</Text>
            </View>
            {r.codigoArca !== null ? (
              <Text style={s.codigo}>Cód. {codigoTresDigitos(r.codigoArca)}</Text>
            ) : null}
          </View>

          <View style={s.encLado}>
            <Text style={s.tipo}>{limpiarTexto(r.tipo)}</Text>
            {r.puntoVenta !== null ? (
              <Text style={s.numero}>
                Pto. de Venta: {String(r.puntoVenta).padStart(4, "0")}   Comp. Nro: {String(r.numero).padStart(8, "0")}
              </Text>
            ) : (
              <Text style={s.numero}>Nº {String(r.numero).padStart(8, "0")}</Text>
            )}
            <Dato etiqueta="Fecha de emisión" valor={formatearFecha(r.fecha)} />
            <Dato etiqueta="CUIT" valor={formatearCuit(emisor.cuit)} />
            <Dato etiqueta="Ingresos Brutos" valor={emisor.ingresosBrutos} />
            <Dato etiqueta="Inicio de actividades" valor={emisor.inicioActividades ? formatearFecha(emisor.inicioActividades) : null} />
          </View>
        </View>

        {r.leyendaNoValida ? <Text style={s.noValida}>{limpiarTexto(r.leyendaNoValida).toUpperCase()}</Text> : null}
        {r.referencia ? <Text style={s.referencia}>{limpiarTexto(r.referencia)}</Text> : null}

        {/* Receptor y condición de venta */}
        <View style={s.receptor}>
          <View style={s.receptorIzq}>
            <Dato etiqueta="Cliente" valor={nombreReceptor} />
            <Dato etiqueta={receptor?.tipoDocumento ?? "Documento"} valor={documentoReceptor} />
            <Dato etiqueta="Condición frente al IVA" valor={condicionIvaReceptor} />
            <Dato etiqueta="Domicilio" valor={receptor?.domicilio} />
          </View>
          {r.medios || !r.condicionVenta ? null : (
            <View style={s.receptorDer}>
              <Dato etiqueta="Condición de venta" valor={r.condicionVenta} />
            </View>
          )}
        </View>

        {/* Renglones: el encabezado se repite en cada página */}
        {r.medios ? (
          <>
            <View style={s.tablaEncabezado}>
              <Text style={s.colDescripcion}>Medio de pago</Text>
              <Text style={s.colSubtotal}>Importe</Text>
            </View>
            {r.medios.map((m, i) => (
              <View key={i} style={s.fila} wrap={false}>
                <Text style={s.colDescripcion}>{limpiarTexto(m.medio)}</Text>
                <Text style={s.colSubtotal}>{numeroAr(m.monto, 2)}</Text>
              </View>
            ))}
          </>
        ) : (
          <View style={s.tablaEncabezado} fixed>
            <Text style={s.colCodigo}>Código</Text>
            <Text style={s.colDescripcion}>Descripción</Text>
            <Text style={s.colCantidad}>Cant.</Text>
            <Text style={s.colPrecio}>{esA ? "Precio unit. (neto)" : "Precio unit."}</Text>
            {esA ? <Text style={s.colAlicuota}>% IVA</Text> : null}
            <Text style={s.colSubtotal}>{esA ? "Subtotal (neto)" : "Subtotal"}</Text>
          </View>
        )}
        {renglones.map((renglon, i) => (
          <FilaRenglon key={i} renglon={renglon} conAlicuota={esA} />
        ))}

        {/* Cierre: el último renglón, los totales, ARCA y las leyendas van juntos,
            así los totales nunca quedan solos en una página ni sin renglones arriba */}
        <View wrap={false}>
          {ultimo ? <FilaRenglon renglon={ultimo} conAlicuota={esA} /> : null}

          {/* Totales y lugar reservado para el IVA contenido */}
          <View style={s.fin}>
            {/* Reservado para el IVA contenido (Ley 27.743): vacío hasta que lo confirme el contador */}
            <View style={s.reservaIvaContenido} />
            <View style={s.totales}>
              {r.medios ? null : (
                <>
                  <FilaTotal etiqueta={esA ? "Subtotal neto" : "Subtotal"} valor={r.totales.subtotal} />
                  <FilaTotal etiqueta="Descuento" valor={r.totales.descuento} />
                </>
              )}
              {esA && r.totales.netoGravado !== null ? (
                <FilaTotal etiqueta="Neto gravado" valor={r.totales.netoGravado} />
              ) : null}
              {esA
                ? (r.totales.iva ?? []).map((iva) => (
                    <FilaTotal key={iva.alicuota} etiqueta={`IVA ${formatearAlicuota(iva.alicuota)}%`} valor={iva.importe} />
                  ))
                : null}
              <View style={s.filaTotalFinal}>
                <Text>Total</Text>
                <Text>{formatearImporte(r.totales.total)}</Text>
              </View>
            </View>
          </View>

          {/* ARCA: QR, CAE y vencimiento */}
          {r.arca ? (
            <View style={s.arca}>
              {qr ? <Image src={qr} style={s.qr} /> : null}
              <View>
                <Dato etiqueta="CAE Nº" valor={r.arca.cae} />
                <Dato etiqueta="Fecha de vencimiento del CAE" valor={r.arca.vencimientoCae ? formatearFecha(r.arca.vencimientoCae) : null} />
              </View>
            </View>
          ) : null}

          {r.leyendaFiscal ? <Text style={s.leyendaFiscal}>{limpiarTexto(r.leyendaFiscal)}</Text> : null}
          {r.pie ? <Text style={s.piePersonalizado}>{limpiarTexto(r.pie)}</Text> : null}
        </View>

      </Page>
    </Document>
  );
}
