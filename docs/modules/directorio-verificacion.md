# Módulo: verificación, directorio y catálogo público

Spec [SPEC-PROV-011](../../Specs/portal-proveedores/directorio-verificacion/spec.md) · [plan](../../Specs/portal-proveedores/directorio-verificacion/plan.md) · [tareas](../../Specs/portal-proveedores/directorio-verificacion/task.md).

> **Estado (26/12/2026):** implementado y en `master`; validado en un entorno local aislado y con los E2E contra la base de prueba, donde la migración `20261223120000_directorio_verificacion` ya está aplicada. Procedimiento para otra base en [tareas](../../Specs/portal-proveedores/directorio-verificacion/task.md#cierre-26122026).

## 1. Reglas de negocio

- **Verificación:** el proveedor completa su perfil (descripción, logo, teléfono, entrega y al menos una publicación) y la pide. El SuperAdmin verifica, rechaza o quita, con motivo en los dos últimos. Abrir la constancia de ARCA no verifica.
- **Insignia "Proveedor verificado":** en Explorar, la ficha y Mis proveedores, solo con `EstadoVerificacion` en `VERIFICADO`. No es una garantía comercial ni financiera de PuntoX.
- **Menú de la tienda:** sección `Marketplace` (Explorar marketplace, Mis proveedores, Mis pedidos).
- **Aparecer en el directorio:** un proveedor se muestra solo si está verificado, lo eligió, tiene la suscripción al día y no bloqueó a la tienda.
- **Publicación pública (`PUBLICA`):** exige que el rubro del artículo tenga una categoría habilitada. El cliente la puede pedir como cualquier otra.
- **Quien no es cliente:** ve disponibilidad sin cantidades. Con precios ocultos ve "Pedí ser cliente para ver precios"; si el proveedor publica su lista por defecto ve el "Precio de referencia", o "Precio no disponible" si el producto no lo tiene cargado. El cliente vinculado ve siempre el precio de su lista. No puede agregar al carrito: pide ser cliente.
- **Categorías:** lista común del SuperAdmin. Cada proveedor asigna la categoría de sus rubros.
- **Baja de rubro (proveedor):** con productos activos, hay que moverlos o darlos de baja en el mismo paso; todo o nada.
- **Baja de productos:** no se permite con stock reservado, con pedidos sin facturar ni con una transferencia en camino. Vale para el `DELETE` y para el `PATCH` que usan la fila, la acción masiva y el formulario de Productos.

## 2. Datos (Prisma)

- `PerfilProveedor`: `EstadoVerificacion`, fechas y actor de la verificación, observación, `MostrarEnDirectorio`, `PreciosPublicos`.
- `VisibilidadPublicacion`: suma `PUBLICA`.
- `CategoriaMarketplace` (13 de base) y `RubroCategoriaMarketplace`.

## 3. API

Ver [API.md](../API.md): `/api/portal-proveedor/{categorias,perfil/verificacion,rubros/baja}`, `/api/marketplace/{proveedores,productos,categorias}` y `/api/admin/{categorias-marketplace,tenants/[id]/verificacion}`.

## 4. Pantallas

| Quién | Pantalla |
|---|---|
| Proveedor | Perfil comercial (sección "Directorio y verificación"), Categorías, Publicaciones, Rubros (diálogo de baja) |
| Tienda | Marketplace (inicio), Mis proveedores (pestaña "Explorar proveedores"), catálogo general (`/compras/marketplace/productos`), página del proveedor (para quien no es cliente: condiciones, solicitud y productos públicos paginados) |
| SuperAdmin | Ficha del comercio (verificación), Categorías Marketplace |

## 5. Código

- Dominio: `src/lib/marketplace/{directorio,categorias,categoriasLocks,catalogo,verificacion}.ts`, `src/lib/proveedor/bajaRubro.ts`, `src/lib/productos/bajaArticulos.ts`.
- Componentes: `src/components/marketplace/`, `src/components/portal-proveedor/`, `src/components/rubros/BajaRubroModal.tsx`.

## 6. Tests

- Unitarios junto al código.
- Concurrencia real (con su variable de activación): `categorias.concurrent.test.ts`, `bajaArticulos.concurrent.test.ts`, `transferencias.concurrent.test.ts`.
- E2E: `e2e/journey/14-directorio-verificacion.spec.ts` (14.41 a 14.46), después de la fase del portal de proveedores.

## 7. Limitaciones

- Sin promociones en el inicio (spec 16). Las novedades están en su propia pantalla ([comunicados.md](comunicados.md)).
- El link a la constancia de ARCA no se validó contra ARCA.
