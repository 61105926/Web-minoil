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
│   ├── impostor/          Conteo de Relevamiento de Impostor
│   ├── programacion/      Pestañas de Programación de relevamiento
│   ├── distribuidores/    Clase que maneja el mapa de Mapbox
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
- Colores de gráficos: variables `--viz-*` en `styles/globals.css`, validadas para daltonismo en
  claro y oscuro; si se agregan o reordenan, volver a validarlas.
- Fechas en hora local (`today(getLocalTimeZone())`), nunca `toISOString()` para "hoy".
- Archivos en kebab-case e imports de `react-aria-components` con prefijo `Aria*` (ver `CLAUDE.md`).
- Modo oscuro: clase `dark-mode` en `<html>`, manejada por `ThemeProvider`.
