# ⚖️ Especificación Técnica (SDD): Cantidad o peso en el POS y lectura de la balanza

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-VENT-002` |
| **Versión** | `1.3.1` |
| **Estado** | 🟢 **Etapa A implementada** y cerrada (22/12/2026) · 🟡 Etapa B **implementada, pendiente de prueba con una balanza real** (B7), 23/12/2026 |
| **Fecha de actualización** | 2026-12-23 |
| **Módulos relacionados** | Ventas (POS), Configuración › Ventas |
| **Plan y tareas** | Etapa A: [plan.md](plan.md) · [task.md](task.md). Etapa B: [plan-etapa-b.md](plan-etapa-b.md) · [task-etapa-b.md](task-etapa-b.md) |
| **Depende de** | Nada. Independiente del Portal de Proveedores |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-22 | Borrador: relevamiento, flujo pedido por Albano (D1 a D3), decisiones propuestas D4 a D14 y preguntas Q1 a Q4. |
| 1.1.0 | 2026-12-22 | Q4 resuelta por Albano: la balanza se lee desde el navegador con **Web Serial**, sin programa aparte ni WebSocket (D3, D12, D14, §7). Lectura genérica con formato configurable y prueba de peso obligatoria (D13, §7.3 y §7.4). |
| 1.2.0 | 2026-12-22 | Albano aprueba la Etapa A (D4 a D8, Q2) y pasar el stock a 3 decimales en otra spec (Q3). La Systel Cuora Max es la balanza prioritaria, sin equipo para probar (Q1). Las etiquetas quedan protegidas con R10 y A14 a A16. Con el manual de Systel, el lector suma protocolos a pedido con verificación (D13, §7.3). Las reglas de la Etapa B pasan a ser R12 a R17. |
| 1.2.1 | 2026-12-22 | Etapa A implementada, sin cambios de alcance ([tareas](task.md)). Probada por Albano con un lector y una cámara reales el 23/12/2026. |
| 1.3.0 | 2026-12-23 | Albano decide construir la Etapa B **sin esperar una balanza** (D15): la prueba con el equipo real pasa a hacerse desde la pantalla de configuración (§7.6) y la etapa no se cierra hasta B7. Se suman D16, R18 a R20 y B10 a B12. Correcciones a §7.3 tras releer las fuentes: el proyecto de terceros probó una "Cuora", sin aclarar si era Max; la dirección de la balanza puede cambiar; y el protocolo A de Systel puede traer coma. |
| 1.3.1 | 2026-12-23 | Albano aprueba D9 a D14 y D16. Se suma R21 durante la implementación, por seguridad: con tara en la Cuora, el peso se escribe a mano hasta confirmar si es neto o bruto. |

---

## 1. Problema y objetivo

Hoy el POS agrega cada artículo con cantidad 1 y hay que corregirla después en la grilla. En un artículo por peso, eso significa agregar 1 kg y escribir encima el peso que muestra la balanza.

**Objetivo:** cargar un artículo sin soltar el teclado y con el peso tomado de la balanza:

1. El cajero busca el artículo y presiona **Enter**.
2. El foco pasa a **Cantidad / Peso**. Escribe la cantidad o, si el artículo es por peso, toma el de la balanza. Presiona **Enter**.
3. El artículo entra a la grilla, los campos se limpian y el foco vuelve al buscador.

Se entrega en dos etapas. La **A** sirve sola: sin balanza, el peso se escribe a mano.

| Etapa | Qué es | Dónde |
|---|---|---|
| **A** | Campo Cantidad / Peso y el flujo nuevo | `PuntoX/` |
| **B** | Lectura de la balanza por el puerto serie desde el navegador (Web Serial), su configuración y el peso en vivo en el POS | `PuntoX/` |

---

## 2. Cómo funciona hoy

| # | Hecho | Referencia |
|---|---|---|
| E1 | El buscador agrega el artículo apenas lo encuentra, con cantidad 1. Si hay varios resultados, los muestra en un panel y se eligen con flechas y Enter o con un clic. | `ProductSearch.tsx`, `VentasScreen.tsx` |
| E2 | El artículo ya tiene `TipoVenta`: `UNIDAD` o `PESO`. El POS lo recibe. | `schema.prisma`, `/api/ventas/productos` |
| E3 | Ya se leen las **etiquetas** que imprimen las balanzas (EAN-13 con prefijo, código y peso o precio). No hay conexión directa con una balanza. | `barcode.ts`, `ConfiguracionBascula.tsx` |
| E4 | `código*precio` (ej. `2*350`) agrega una unidad con un precio especial. | `ProductSearch.tsx` |
| E5 | El stock, el límite y el horario de venta se controlan al agregar. Si algo falla, sale un aviso y el buscador ya quedó vacío. | `handleAddItem` en `VentasScreen.tsx` |
| E6 | El renglón de venta guarda la cantidad con **3 decimales**, pero el stock tiene **2**. Al vender 0,355 kg con 10 kg en stock quedan 9,65 y no 9,645. | `DetalleComprobante.Cantidad`, `ArticuloStock.Stock` |
| E7 | Al sumar cantidades en un mismo renglón no se redondea (0,1 + 0,2 da 0,30000000000000004), y el subtotal tampoco se redondea a centavos. | `ventaStore.ts` |
| E8 | Los atajos del POS (`F2`, `F6`, `F10`, `Esc`) no actúan dentro de un campo de texto, salvo el buscador. | `VentasScreen.tsx`, `VentaFooter.tsx` |
| E9 | Las fases E2E de caja, ventas, viaje completo y portal agregan artículos con un solo Enter: hay que adaptarlas. | `e2e/journey/` |
| E10 | La lectura del código de la etiqueta tiene tests, pero no hay ninguno de lo que pasa al escanearla en el POS (cantidad por peso, por precio, báscula desactivada). | `barcode.test.ts`, `ProductSearch.test.tsx` |
| E11 | En una etiqueta **con precio**, la cantidad se calcula (precio ÷ precio por kilo, a 3 decimales) y el total se vuelve a multiplicar. Puede diferir de la etiqueta: con $8.500/kg, una de $3.017 da 0,355 kg y se cobra $3.017,50. Ya pasa hoy; esta spec no lo cambia. | `ProductSearch.tsx` |

---

## 3. Alcance

**Incluye**

- Etapa A: el campo Cantidad / Peso, el artículo en espera y el flujo con teclado, clic, lector y cámara.
- Etapa B: conectar la balanza desde el navegador, configurarla y probarla en cada computadora, y el peso en vivo en el POS.
- El redondeo de E7 en el carrito.

**No incluye**

- Compras, recepción e inventario: siguen como están.
- Mandar datos a la balanza (precios, artículos, tara) o imprimir etiquetas desde PuntoX.
- Cambiar la lectura de etiquetas (E3).
- Balanzas por red o Bluetooth. Una balanza USB funciona si Windows la muestra como puerto COM.
- Navegadores sin Web Serial, tablets y celulares para la Etapa B. Ahí el peso se escribe a mano.
- Un programa local con WebSocket: queda como alternativa a futuro (§7.7).
- El stock con 3 decimales (E6): aprobado, va en una spec aparte (Q3).
- La diferencia de centavos o pesos de las etiquetas con precio (E11).

---

## 4. Supuestos

- S1. El precio de un artículo `PESO` es **por kilo**.
- S2. La tara se hace en la balanza; PuntoX recibe el peso neto. En la Cuora falta confirmarlo (R21).
- S3. Hay una sola balanza por computadora de caja.
- S4. Las cajas que leen la balanza usan Windows con Chrome o Edge.

---

## 5. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Flujo | Buscar → Enter → Cantidad / Peso → Enter → grilla, con los campos limpios para el siguiente artículo. | ✅ Pedida por Albano (22/12/2026) |
| D2 | Cantidad o peso | Lo define `TipoVenta` del artículo. | ✅ Pedida por Albano (22/12/2026) |
| D3 | Balanza | PuntoX lee el puerto serie en tiempo real **desde el navegador, con Web Serial**. Sin programa aparte. | ✅ Confirmada por Albano (22/12/2026); reemplaza al servidor WebSocket |
| D4 | Artículo en espera | Al encontrarlo **no** entra al carrito: queda en espera, con nombre, precio y total a la vista. | ✅ Confirmada (22/12/2026) |
| D5 | Valor inicial | `UNIDAD`: **1**, seleccionado (Enter agrega uno; escribir lo reemplaza). `PESO`: vacío, o el peso en vivo si hay balanza. | ✅ Confirmada (22/12/2026) |
| D6 | Lector de códigos | Escanear otro artículo en el campo de cantidad agrega el que estaba en espera y busca el nuevo. Así se puede escanear en cadena sin Enter de más (§6.3). | ✅ Confirmada (22/12/2026) |
| D7 | Etiquetas de balanza | Entran **directo** a la grilla: ya traen la cantidad. | ✅ Confirmada (22/12/2026) |
| D8 | Cámara | `UNIDAD` entra directo con 1, para seguir escaneando. `PESO` cierra la cámara y pasa al campo de peso. | ✅ Confirmada (22/12/2026) |
| D9 | Peso en vivo | El campo sigue a la balanza. Si el cajero escribe, manda lo escrito; un botón vuelve a la balanza. | ✅ Aprobada (23/12/2026) |
| D10 | Peso inestable | Enter solo acepta un peso **estable, mayor a cero y recibido hace menos de 1 segundo**. Si no, avisa y no agrega. | ✅ Aprobada (23/12/2026) |
| D11 | Dónde se configura | Configuración › Ventas › Báscula, "Balanza de esta computadora". Se guarda en el navegador, porque la balanza es de esa PC y no del comercio. **Sin migración.** | ✅ Aprobada (23/12/2026) |
| D12 | Permiso | El cajero toca "Conectar balanza" y elige el puerto en la ventana del navegador. Las veces siguientes, PuntoX se reconecta solo si el navegador recuerda el permiso. | ✅ Aprobada (23/12/2026) |
| D13 | Modelos de balanza | **Perfiles ya armados** para los protocolos conocidos y un **lector de texto configurable** para el resto (§7.3). El primero que se prueba es el de la Systel Cuora Max. Hay una balanza simulada para desarrollar. | ✅ Aprobada (23/12/2026) |
| D14 | Prueba obligatoria | La balanza no se puede usar en ventas hasta pasar la prueba de peso (§7.4). | ✅ Aprobada (23/12/2026) |
| D15 | Construir sin equipo | La Etapa B se construye ahora, con una balanza simulada, y queda **pendiente de prueba con una balanza real**. | ✅ Decidida por Albano (23/12/2026) |
| D16 | Mismo peso dos veces | Después de cargar un peso de la balanza, no se acepta otro hasta que la balanza pase por cero. Evita cobrarle a un artículo el peso del anterior, si quedó apoyado. | ✅ Aprobada (23/12/2026) |

---

## 6. Etapa A: campo Cantidad / Peso

### 6.1 Pantalla

- El campo va a la derecha del buscador, en la misma línea. En el celular, debajo y dentro de la pestaña Productos.
- La etiqueta es "Cantidad", o "Peso (kg)" si el artículo en espera es por peso. Sin artículo en espera ni búsqueda en curso, no se puede escribir.
- Con un artículo en espera se ve, por ejemplo: **Queso cremoso · $8.500,00 / kg · Total $3.017,50**, y una cruz para descartarlo. El total usa el mismo cálculo que la grilla, con lista de precios y promociones.

### 6.2 Teclado

| Tecla en el campo | Qué hace |
|---|---|
| `Enter` | Controla las reglas, agrega el artículo y vuelve al buscador |
| `Esc` | Descarta el artículo en espera y vuelve al buscador. No abre "Cancelar venta" |
| `F2` | Igual que `Esc` |
| `F10` | No cobra mientras haya un artículo en espera; avisa que falta confirmarlo |

### 6.3 Reglas

- **R1.** Todos los caminos pasan por el campo: código, código de barras, resultado elegido con flechas o clic, y `código*precio` (conserva el precio especial). Las excepciones son D7 y D8.
- **R2.** `UNIDAD` acepta enteros desde 1. `PESO` acepta más de 0 y hasta 3 decimales. En los dos casos, el máximo es 99999 (noventa y nueve mil novecientos noventa y nueve). En `UNIDAD`, cualquier coma o punto es un error, también `2,0`.
- **R3.** Coma y punto son separadores decimales: `1,5` y `1.5` son un kilo y medio. No hay separador de miles, así que `1.500` es **1,5 kg**.
- **R4.** En el campo de cantidad, un número entero de 8, 12 o 13 dígitos seguido de Enter es un código de barras:
  - con un `UNIDAD` en espera, lo agrega con la cantidad 1 y busca el código nuevo;
  - con un `PESO` en espera, no agrega ni reemplaza nada: avisa que falta el peso;
  - si se escanea mientras otra búsqueda está en curso, espera su turno y sigue estas mismas reglas.
- **R5.** El stock, el límite y el horario se controlan al confirmar. Si algo falla, el artículo **sigue en espera**, con la cantidad seleccionada para corregirla.
- **R6.** Lo que se escribe mientras la búsqueda está en curso no se pierde: `123` Enter `3` Enter agrega 3 unidades aunque la respuesta tarde. Si la búsqueda da varios resultados o ninguno, esa cantidad se descarta y el foco vuelve al buscador.
- **R7.** El carrito redondea la cantidad a 3 decimales y el subtotal del renglón a centavos.
- **R8.** El artículo en espera no se guarda al recargar la página. Se descarta al limpiar la venta, cobrar o cambiar de sucursal.
- **R9.** "Unificar renglones", las promociones por cantidad y el modo pedido siguen igual.
- **R10.** Las **etiquetas de balanza** se leen igual que hoy, con peso o con precio según la configuración del comercio: entran directo a la grilla, con la misma cantidad y el mismo aviso si la báscula está desactivada. Vale también si se escanean con el foco en el campo de cantidad, con las reglas de R4 para el artículo en espera.
- **R11.** Buscar otro artículo desde el buscador con uno en espera lo reemplaza y avisa cuál se descartó.

---

## 7. Etapa B: lectura de la balanza y peso en vivo

### 7.1 Recorrido

```mermaid
flowchart LR
    B[Balanza] -- "cable RS-232 o USB (puerto COM)" --> N[Navegador<br/>Web Serial]
    N --> L[Perfil o lector de texto] --> P[Campo Peso del POS]
```

El peso se lee en la PC de la caja y no pasa por los servidores de PuntoX. Tampoco se guarda. La **conexión** y el **lector** van separados: el lector recibe bytes y devuelve un peso, sin saber de dónde vienen.

### 7.2 Conexión

- Web Serial necesita HTTPS (o `localhost`) y que el usuario toque un botón para elegir el puerto por primera vez.
- Una sola pestaña puede tener el puerto abierto, y ningún otro programa a la vez. Si está ocupado, el aviso lo dice.
- PuntoX abre el puerto al entrar a la venta y lo cierra al salir. Si se desconecta el cable, avisa y se reconecta cuando vuelve.

### 7.3 Perfiles y lector configurable

No hay un formato único. El [manual de comunicación de Systel](https://soporte.systel-global.com/downloads/Instructivos/Comunicacion-RS232/Protocolo%20de%20comunicaci%C3%B3n%20RS232%20Systel.pdf) (Rev 10) describe cuatro protocolos y pide probar a cuál responde cada equipo, porque depende del modelo y de la fecha de fabricación. En todos, la PC **pide** el peso:

| Perfil | Pedido (hexadecimal o letra) | Respuesta |
|---|---|---|
| Systel A | `05` | `02`, peso en texto, `03` y verificación XOR. Inestable: solo `11` |
| Systel B | `07` o `07 07` | Peso en texto (5 o 6 caracteres, más `-`), `e` estable o `i` inestable, y verificación XOR |
| Systel C (Torrey) | `P` | `CR` y el peso en texto, sin marca de final |
| Systel D (CAS) | `W` | `STX`, 5 dígitos y `CR` |
| **Systel Cuora** (sin confirmar) | `00 01 01` (dirección, función 1 y XOR) | Dirección, función, peso en gramos (6), `e` o `i`, tara (6) y verificación XOR |
| Otra, por texto | Ninguno, o el que se cargue | El peso, en la posición que se indique |

Los protocolos A a D usan 9600 baudios, 8-N-1, según la captura de prueba del manual; en algunos modelos se puede cambiar.

**El perfil Cuora no sale de Systel.** El manual no nombra a la Cuora. Lo describe un [proyecto de terceros](https://github.com/matiaspautasso/drsystel-balanza-conexion), que lo probó con una **Cuora** real por USB (puerto COM con driver FTDI, 115200 baudios, 8-N-1). Dice que la Cuora Max usa el mismo protocolo, pero no que la haya probado, y **tampoco probó Web Serial**. No tiene licencia: sirve de referencia y no se copia su código. Hasta confirmarlo (B7), la pantalla lo muestra como "sin confirmar".

- **Datos de cada perfil:** velocidad, bits, paridad, parada, pedido, unidad y decimales. Vienen cargados y se pueden cambiar. En la Cuora se suma la **dirección** (0 a 3): la que probaron respondía a la 0, y con otra el puerto abre pero no llega nada.
- **"Detectar"** prueba los perfiles y propone el que responde bien. Solo envía los pedidos de peso de la tabla, empieza por la Cuora y para en el primero que responde bien. La Cuora tiene otras funciones que borran artículos o cierran las ventas: **PuntoX nunca las envía**.
- **"Ver lo que manda la balanza"** muestra los mensajes en texto y en bytes, con un botón para copiarlos.
- Si el peso trae coma o punto, está en kilos. Si no, se aplican los decimales del perfil (3: gramos). El manual muestra los dos casos para el protocolo A: `000,075` y `000205`. La prueba de peso lo confirma.
- Si el mensaje no dice si está estable, lo está cuando se repite durante 500 ms.
- Un mensaje cortado, con la verificación mal, negativo o de sobrecarga no da un peso: **nunca se adivina**. Un negativo cuenta como balanza vacía para D16.

### 7.4 Prueba de peso

Un decimal mal ubicado cobra 10 veces más o menos. Por eso, antes de habilitar la balanza:

1. Con la balanza vacía, PuntoX tiene que leer 0.
2. Se apoyan dos productos distintos, de a uno. Cada vez, el usuario escribe el peso que ve en la balanza.
3. Si los dos coinciden con lo leído, queda habilitada. Si no, muestra la diferencia y no la habilita.

Cambiar cualquier dato de §7.3 obliga a repetir la prueba.

### 7.5 En el POS

- **R12.** Se conecta solo si la balanza está habilitada en esa computadora y la pantalla de venta está abierta.
- **R13.** El campo de un artículo `PESO` muestra el estado: "Pesando…", "Estable" o "Balanza sin conexión". Sin conexión se escribe a mano; **la balanza nunca frena la venta**.
- **R14.** En un artículo `UNIDAD`, la balanza no cambia la cantidad.
- **R15.** Si el peso salió de la balanza, el renglón lleva la marca `ingresadoPorBalanza` que ya existe. El texto pasa a "Ingresado desde la balanza".
- **R16.** El lector entrega el peso en **gramos enteros**, para no arrastrar errores de decimales.
- **R17.** Si el navegador no tiene Web Serial, la configuración lo explica y el POS funciona con carga manual.
- **R18.** Después de agregar un artículo con el peso de la balanza, Enter no toma otro peso hasta que la balanza pase por cero. El aviso dice qué hacer: vaciar la balanza o escribir el peso (D16).
- **R19.** Un Enter presionado **antes** de que aparezca el artículo no toma el peso de la balanza: el cajero todavía no lo vio. El artículo queda en espera.
- **R20.** Si se escanea un código con un `PESO` en espera, además del aviso de R4 el campo vuelve a seguir a la balanza.
- **R21.** Si la Cuora informa una **tara**, PuntoX no toma ese peso y pide escribirlo. El proyecto de referencia trata ese peso como bruto (con el envase), y Systel no lo aclara. Se revisa con el equipo real (§7.6).

### 7.6 Prueba con una balanza real

La etapa se construye con una balanza simulada (D15). Cuando haya acceso a una **Cuora Max**, por ejemplo la de un cliente, la prueba se hace desde la pantalla de configuración, en Chrome y en Edge. Tiene que confirmar:

1. que Windows muestra la balanza como puerto COM, y con qué driver;
2. qué perfil responde, con qué velocidad y dirección ("Detectar");
3. que el peso coincide con el visor, estable e inestable;
4. si el peso que manda con tara es neto o bruto (R21);
5. que el permiso se recuerda al cerrar el navegador y la conexión vuelve al desenchufar y enchufar el cable;
6. si Qendra, el programa de Systel, usa el mismo puerto en esa PC: no pueden usarlo los dos a la vez.

Si ningún perfil responde, se copia lo que muestra "Ver lo que manda la balanza" y se corrige solo el perfil. Hasta pasar esta prueba, la Etapa B figura como **"implementada, pendiente de prueba con una balanza real"** y no se ofrece a los comercios como función terminada.

### 7.7 Alternativa a futuro

Un programa local con WebSocket se justifica si hay que usar otro navegador, compartir la balanza con otro sistema, o sumar funciones locales como imprimir sin diálogo o abrir el cajón. El lector de §7.3 se reutiliza.

---

## 8. Criterios de aceptación

**Etapa A**

- [ ] A1. Buscar un `UNIDAD`, Enter, Enter: entra 1 unidad, los campos quedan limpios y el foco vuelve al buscador.
- [ ] A2. Buscar un `UNIDAD`, Enter, `3`, Enter: entran 3 unidades.
- [ ] A3. Buscar un `PESO`, Enter, `0,355`, Enter: entran 0,355 kg con el subtotal en centavos. Con `0.355` da lo mismo.
- [ ] A4. `1,5` en un `UNIDAD`, o `0`, vacío o más de 3 decimales en un `PESO`: no se agrega y dice por qué.
- [ ] A5. Elegir un resultado con flechas o clic pasa por el campo de cantidad.
- [ ] A6. `2*350`, Enter, `4`, Enter: entran 4 unidades a $350.
- [ ] A7. Escanear tres artículos `UNIDAD` seguidos y presionar Enter: quedan los tres, con 1 unidad cada uno.
- [ ] A8. Escanear con un `PESO` en espera: avisa que falta el peso y el artículo sigue en espera.
- [ ] A9. Una etiqueta **con peso** entra directo con ese peso, sin pasar por el campo.
- [ ] A10. Con stock insuficiente, el artículo sigue en espera y se puede corregir la cantidad.
- [ ] A11. `Esc` descarta el artículo en espera sin abrir "Cancelar venta"; `F10` no cobra.
- [ ] A12. Con la búsqueda demorada, `código` Enter `3` Enter agrega 3 unidades.
- [ ] A13. Sumar 0,1 kg y 0,2 kg del mismo artículo da 0,3 kg.
- [ ] A14. Una etiqueta **con precio** entra directo con la misma cantidad que hoy. En un `UNIDAD`, la etiqueta sigue dando las unidades.
- [ ] A15. Con la báscula desactivada, una etiqueta da el mismo aviso que hoy y no agrega nada.
- [ ] A16. Escanear una etiqueta con un `UNIDAD` en espera agrega los dos: el que esperaba, con 1, y el de la etiqueta, con su peso.

**Etapa B**

- [x] B1. Con la balanza simulada, el peso cambia en vivo en el campo y Enter agrega el peso estable.
- [x] B2. Con el peso inestable, en cero o de hace más de 1 segundo, Enter no agrega y avisa.
- [x] B3. Escribir un peso detiene la lectura en vivo; el botón la retoma.
- [x] B4. Al desconectar la balanza, el POS avisa y permite escribir el peso. Al volver a conectarla, se reconecta sola.
- [x] B5. Sin pasar la prueba de peso, o después de cambiar un dato, la balanza no se puede usar en ventas.
- [x] B6. Con la balanza sin configurar, o en un navegador sin Web Serial, el POS funciona con carga manual y sin errores.
- [ ] B7. En una PC con Windows, una **Systel Cuora Max real** se configura desde la pantalla, sin tocar código, y pesa en Chrome y en Edge.
- [x] B8. Se leen los perfiles de §7.3 y un formato de texto configurado a mano; un mensaje con la verificación mal se descarta.
- [x] B9. Si el puerto está ocupado, el aviso lo explica.
- [x] B10. Con el producto anterior todavía apoyado, Enter no carga su peso al artículo siguiente. Al vaciar la balanza y pesar, sí.
- [x] B11. Un Enter presionado antes de que aparezca el artículo no agrega el peso de la balanza.
- [x] B12. "Detectar" encuentra una Cuora en cualquier dirección de 0 a 3 y solo envía pedidos de peso.

B7 es el único que necesita el equipo. Los demás se verifican con la balanza simulada.

---

## 9. Tests

- **Unitarios:** lectura de la cantidad (R2 a R4), redondeo del carrito, artículo en espera, y los perfiles y el lector de texto con mensajes completos, cortados y con basura.
- **Componentes:** foco, teclas, estados de la balanza, prueba de peso y avisos, con un puerto simulado.
- **E2E:** adaptar las fases 7 (caja), 8 (ventas), 13 (viaje completo) y la del portal; sumar a la 8 una venta por peso. Suite completa al cerrar.
- **E2E de la Etapa B:** en la fase 8, con la balanza simulada: configurar, pasar la prueba, vender por peso y perder la conexión.
- **Manual:** la balanza real (§7.6 y B7), pendiente de un equipo.

---

## 10. Riesgos

| Riesgo | Cómo se reduce |
|---|---|
| El protocolo de la Cuora Max no es el que describe el proyecto de terceros | Pedírselo a Systel. El perfil es una pieza aparte: corregirlo no toca el POS. Queda "sin confirmar" hasta B7 |
| Una balanza no tiene salida de datos o usa otro protocolo | Consultar el manual antes de instalar; perfil nuevo, etiquetas o carga manual |
| El navegador no recuerda el permiso del puerto con algún adaptador | Se confirma en §7.6; en el peor caso, se toca "Conectar balanza" al abrir la caja |
| Un peso mal interpretado cobra de más o de menos | Prueba obligatoria (§7.4) y descarte de mensajes dudosos |
| Se cobra un artículo con el peso del anterior, que quedó apoyado | D16 y R19 |
| La Etapa B se da por buena sin haber visto una balanza | Apagada en cada PC hasta pasar la prueba de peso; no se cierra hasta B7 |
| Un Enter más por artículo hace más lenta la caja con lector | D6 y Q2 |

---

## 11. Preguntas abiertas

| # | Pregunta | Propuesta | Frena |
|---|---|---|---|
| Q1 | ¿Con qué balanza hacemos la prueba real? | 🟡 La prioritaria es la **Systel Cuora Max** (22/12/2026). Falta acceso a un equipo | El cierre de la Etapa B (B7), no su construcción (D15) |
| Q2 | ~~Con lector, ¿un artículo por unidad también espera la cantidad?~~ | ✅ Resuelta (22/12/2026): sí, con el escaneo en cadena de D6 | — |
| Q3 | ~~¿Pasamos el stock a 3 decimales (E6)?~~ | ✅ Resuelta (22/12/2026): sí, en una **spec aparte** (con migración; toca compras, reservas, bajas y combos). Mientras tanto, el stock puede desviarse hasta 5 g por venta | — |
| Q4 | ~~¿Programa con WebSocket o Web Serial?~~ | ✅ Resuelta (22/12/2026): Web Serial (D3) | — |

---

## 12. Límites

- **Siempre:** mantener la carga manual, los controles de stock y la lectura de etiquetas.
- **Preguntar antes:** sumar dependencias a `PuntoX/`, migrar la base o escribir un adaptador para una balanza puntual.
- **Nunca:** enviarle a la balanza algo que no sea un pedido de peso, adivinar un peso dudoso, usar una balanza sin la prueba de peso o frenar el cobro por una falla de la balanza.
