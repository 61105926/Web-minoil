# Frontend Minoil (React + Untitled UI)

Frontend del sistema web de Minoil. Reemplaza al frontend Vue (`../frontend`).

- **React 19** + **TypeScript** + **Vite 8**
- **Untitled UI React** (componentes de código abierto, MIT) sobre **React Aria** y **Tailwind CSS v4**
- **React Router** para la navegación, **sonner** para los avisos
- Inicio de sesión con **Keycloak** (PKCE), igual que la versión anterior

## Comandos

```bash
npm install
npm run dev     # http://localhost:5174 (la API por defecto en http://localhost:8005)
npm run build   # compila a ../backend/public, que es lo que sirve el backend NestJS
```

## Variables de entorno

| Variable | Uso |
|---|---|
| `VITE_API_URL` | URL de la API. En desarrollo por defecto `http://localhost:8005`; en producción, el mismo origen. |
| `VITE_MAPBOX_TOKEN` | Token público de Mapbox para el mapa de Distribuidores. En Docker se pasa como *build arg*. Sin token, la pantalla muestra un aviso y la lista sigue funcionando. |

## Estructura

```
src/
├── pages/                 Una pantalla por ruta (carga diferida)
├── components/
│   ├── app/               Piezas propias de la app: layout (menú minimizable y menú de cuenta),
│   │                      encabezado de página, avisos, confirmación, buscador, paginación,
│   │                      campo de fecha, importación Excel, menú "⋯", esqueletos de carga,
│   │                      barra segmentada
│   ├── impostor/          Conteo de relevamiento de impostor
│   ├── programacion/      Pestañas de Programación de relevamiento
│   ├── distribuidores/    Clase que maneja el mapa de Mapbox
│   ├── control-vehiculo/  Formulario del chofer (placa, km, combustible, foto) y visor de fotos
│   ├── base/              Componentes de Untitled UI (botón, campos, select, badge...)
│   ├── application/       Componentes de Untitled UI (tabla, modal, pestañas, calendario...)
│   └── foundations/       Íconos destacados, logos y otros de Untitled UI
├── services/              Llamadas a la API (axios con token y renovación automática)
├── utils/                 Informes PDF (jsPDF) y utilidades
├── providers/             Tema claro/oscuro y enlace de React Router con React Aria
└── styles/                Tema de Untitled UI (color de marca: azul) y estilos globales
```

## Convenciones

- Los componentes de Untitled UI se copian al proyecto y se pueden modificar (ya se tradujeron
  al español los textos visibles de calendario y botón cerrar). Para agregar más:
  `npx untitledui@latest add <componente>`.
- Usar los componentes de `components/app` para que todas las pantallas se vean igual:
  `PageHeader`/`PageContainer`, `toast`, `ConfirmDialog` (nunca `window.confirm`/`alert`),
  `Buscador`, `CampoFecha`, `Paginacion`, `ImportarExcel`, `MenuAcciones` (acciones de tarjetas y filas),
  `EsqueletoTarjetas`/`EsqueletoLista` (mientras carga) y `SlideoutMenu` para formularios largos.
- Fechas (`components/app/campo-fecha-calendario.tsx`): `CampoFechaCalendario` (un día), `CampoFecha` (lo mismo
  con "AAAA-MM-DD") y `CampoRangoFechas` (desde y hasta, con atajos como "Últimos 7 días"). No se escriben: abren
  un calendario con el mes y el año en listas (en el celular, la lista del teléfono) y se cierran al tocar el día, o
  el último día del rango. No usar el `DatePicker`/`DateRangePicker` de Untitled: avanzan mes por mes y piden
  "Aplicar".
- Colores de gráficos: variables `--viz-*` en `styles/globals.css`, validadas para daltonismo en
  claro y oscuro; si se agregan o reordenan, volver a validarlas.
- Fechas en hora local (`today(getLocalTimeZone())`), nunca `toISOString()` para "hoy".
- Archivos en kebab-case e imports de `react-aria-components` con prefijo `Aria*` (ver `CLAUDE.md`).
- Modo oscuro: clase `dark-mode` en `<html>`, manejada por `ThemeProvider`.

## Menú lateral

- **Áreas:** los módulos van agrupados en `NAV_GRUPOS` (`src/components/app/app-shell.tsx`): Relevamiento,
  Marketing, Logística y, al pie junto a la cuenta, Administración. Un área sin módulos para esa persona no se
  muestra; con el menú minimizado, una línea separa las áreas. Un módulo nuevo se agrega en su área con el mismo
  nombre que el título de su pantalla (y el mismo `nombre` en `backend/src/permisos/modulos.ts`).
- **Cuenta:** nombre, iniciales y cargo salen del token de Keycloak (`given_name`, `family_name` y `cargo`, los
  mismos que lee el backend). Un nombre que SAP guarda en mayúsculas se muestra como nombre propio. El menú de cuenta
  muestra además el usuario (AD o CI), que es el que se usa en las excepciones de Permisos.
- **Versión:** al pie del menú de cuenta, commit y fecha de compilación. En Docker no hay `.git`: el commit llega
  por el build arg `SOURCE_COMMIT`, que Coolify pasa si está activado "Include Source Commit in Build"; sin eso
  se ve solo la fecha. En `npm run dev` dice "Versión de desarrollo".

## Permisos (qué módulos ve cada cargo)

La pantalla **Permisos** (`/permisos`) es una tabla de cargos × módulos: se marca qué módulos ve cada cargo y,
aparte, se pueden dar módulos extra a una persona (excepciones). Los cargos salen de SAP (procedimiento
`R030EncuestadetrabajoDev`, la misma fuente que la sincronización con Keycloak) y se comparan sin mayúsculas ni tildes.
El backend arma los módulos de cada usuario (`GET /permisos/mios`, `backend/src/permisos/`) y la web usa eso
para el menú, las rutas y la pantalla de inicio. Un módulo que no tiene no le aparece en el menú y, si abre su
dirección, ve "No tienes acceso"; un cargo sin módulos ve "Aún no tienes módulos asignados".

- **Modo inicial:** mientras las tablas estén vacías (o no existan) rigen los permisos de siempre: el chofer solo
  Control de vehículo, el jefe de distribución Distribuidores y Control de vehículo, y el resto todo menos Control
  de vehículo. La pantalla los muestra así; al guardar por primera vez empiezan a regir las tablas.
- **Quién administra:** quien tenga el módulo Permisos y los usuarios de `PERMISOS_ADMINS` en el `.env` del backend
  (varios separados por coma: `PERMISOS_ADMINS=jperez,mrojas`). Cambiar esa lista requiere reiniciar el backend;
  dar el módulo Permisos a un cargo o una excepción desde la pantalla, no.
- **Admins del servidor:** los de `PERMISOS_ADMINS` ven todos los módulos con el nivel más alto (Control de vehículo
  en Ver todos), aunque su cargo no tenga ninguno, y un módulo nuevo les aparece sin marcarlo en la matriz. Entran a
  la pantalla del primer módulo de su cargo. Quien administra por tener el módulo Permisos (por su cargo o por una
  excepción) ve solo lo que tiene marcado.
- **Los cambios llegan solos:** la web vuelve a pedir los permisos cada 30 s mientras la pestaña está a la vista,
  al volver a la pestaña y cuando una API responde 403. Si a alguien le quitan un módulo que tiene abierto, pasa a
  ver "No tienes acceso" sin recargar.
- **Ver como:** en la pantalla de Permisos muestra el menú y la pantalla de inicio que tendría un cargo o una
  persona (con sus excepciones), incluidos los cambios todavía sin guardar.
- **APIs protegidas:** las de la web de cada módulo (`ModuloGuard` + `@Modulo(...)`): Impostor (`/impostor`),
  Reemplazo (`/reemplazo-cerveza`), `/salas` y `/productos` (Impostor o Reemplazo), Programación
  (`/api/v1/categoria-relevamiento`), R-15 (`/r-15`), Distribuidores (lista, alta, trayectoria y clientes del día),
  Control de vehículo y Permisos. No se tocan las de la app móvil: `/api/v1/mobile/productos`,
  `/api/v1/mobile/categoria-relevamiento`, `PUT /api/v1/mobile/distribuidores/ubicacion` y las demás con
  `MobileJwtGuard`. Un rechazo queda en el log como `[PERMISOS] usuario (cargo) no tiene acceso a ...`.
- **Una sola vez:** crear las tablas con `backend/sql/permisos.sql`.

## R-15

Vencimientos por sala. Junta en una pantalla el Inventario y la Consulta del R-15 de Laravel (la ficha de ajuste y
el PDF R-341 no se pasaron). Se elige cadena y sala de la regional del usuario (`Territory` de OCRD, que sale del
claim `code_regional` del token; sin él, 2), el producto (OITM sin congelados; se busca por nombre, código o código
de barras; son los mismos para todas las salas, así que se puede elegir antes que la sala), el tipo de censo
(`MINOILDES.TRADE_TipoCenso`), la fecha de vencimiento y la cantidad. Al lado se ve lo cargado este mes en esa sala,
por día de carga, con aviso de vencido o de que vence en 30 días o menos, y se puede borrar un registro.

- **Dónde guarda:** `MINOILDES.TRADE_StockLotes`, como Laravel: si la sala ya tiene este mes el mismo producto con el
  mismo censo y vencimiento, se reemplaza la cantidad; si no, se crea el registro. El vencimiento va de un año atrás
  a tres adelante y la cantidad de 1 a 99.999. La tabla no guarda quién cargó; el log del backend sí
  (`[R-15] usuario creado|actualizado|borró: producto en sala, ...`).
- **Fecha de vencimiento:** se elige en el calendario de la app (ver Convenciones) y solo deja elegir días dentro de
  ese rango. Después de guardar, abre en el mes del último vencimiento guardado, porque el siguiente lote del producto
  suele estar cerca.
- **API** (`backend/src/r-15/`, módulo `r-15`): `GET /r-15/catalogo`, `GET /r-15/registros?sala=`,
  `POST /r-15/registros` y `DELETE /r-15/registros`. Solo acepta salas de la regional del usuario y solo borra
  registros de este mes.
- **Al desplegar:** darle el módulo R-15 en Permisos a los cargos que lo usan (por ejemplo Mercaderista); no está
  entre los del modo inicial. No hay tablas nuevas.
- **Pruebas sin HANA:** en `backend`, `npm run build` y `node --test scripts/test-r-15.cjs`.

## Control de vehículo

Lo ven quienes tengan el módulo en la pantalla de Permisos, con dos niveles: **Registrar** (chofer: registra y ve
sus últimos 10 registros) y **Ver todos** (jefe de distribución: ve los de todos por rango de fechas y también puede
registrar). El chofer elige la placa de una lista y registra kilometraje, nivel de combustible (1 a 5) y una foto.
La foto se comprime en el navegador
(lado mayor 1600 px, menos de ~900 KB) y el servidor acepta hasta 2 MB. La foto se guarda en MinIO
(bucket `webminoil`, carpeta `control-vehiculo/AAAA/MM/DD/`) y HANA solo guarda su ruta; el navegador
la pide al backend, que revisa el permiso y la lee del bucket. Las placas habilitadas están en
`backend/src/control-vehiculo/placas.ts`: para sumar o quitar un vehículo se edita esa lista y se despliega el backend.

Para que funcione hace falta, una sola vez:

1. Crear la tabla en HANA con `backend/sql/control-vehiculo.sql`.
2. En Keycloak, cliente `minoil-client`: agregar un mapper **User Attribute** con atributo `cargo`,
   nombre del claim `cargo` y "Add to access token" activado. Sin él, el token no trae el cargo y los permisos por cargo no funcionan.
3. En el `.env` del backend: `MINIO_URL=https://s3.minoil.com.bo` (la API S3, no la consola),
   `MINIO_BUCKET=webminoil` y una access key con su secret (`MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`)
   con permiso de leer, escribir y borrar en ese bucket. Ver `backend/.env.example`.
