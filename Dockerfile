# Multi-stage build para optimizar el tamaño de la imagen

# Stage 1: Build del frontend (React + Untitled UI; Vite 8 requiere Node >= 20.19)
FROM node:22-alpine AS frontend-builder

WORKDIR /app

# Crear estructura de directorios para que el frontend pueda compilar a ../backend/public
RUN mkdir -p backend/public

# Token público de Mapbox para el mapa de Distribuidores (se pasa como build arg en Coolify).
ARG VITE_MAPBOX_TOKEN=""
ENV VITE_MAPBOX_TOKEN=$VITE_MAPBOX_TOKEN

# Copiar archivos de dependencias del frontend
COPY frontend-react/package.json frontend-react/package-lock.json ./frontend-react/
WORKDIR /app/frontend-react
RUN npm ci

# Copiar código del frontend y compilar
COPY frontend-react/ .
# Commit que se muestra como versión en el menú de cuenta. .git no entra en la imagen
# (.dockerignore); Coolify lo pasa si está activado "Include Source Commit in Build".
# Vacío, el menú muestra solo la fecha de compilación.
ARG SOURCE_COMMIT=""
# El frontend compila a ../backend/public según vite.config.ts
RUN npm run build

# Stage 2: Build del backend
FROM node:20-alpine AS backend-builder

WORKDIR /app

# Copiar archivos de dependencias del backend
COPY backend/package*.json ./backend/
WORKDIR /app/backend
# El backend usa pnpm pero en Docker usamos npm, así que instalamos sin lock file
RUN npm install

# Copiar código del backend
COPY backend/ .

# Copiar el frontend compilado desde el stage anterior
COPY --from=frontend-builder /app/backend/public ./public

# Compilar el backend
RUN npm run build

# Stage 3: Imagen de producción
FROM node:20-alpine

WORKDIR /app

# Instalar solo dependencias de producción
COPY backend/package*.json ./
RUN npm install --omit=dev && npm cache clean --force

# Copiar el backend compilado y el frontend
COPY --from=backend-builder /app/backend/dist ./dist
COPY --from=backend-builder /app/backend/public ./public
COPY --from=backend-builder /app/backend/assets ./assets

# Crear usuario no-root para seguridad
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001 && \
    mkdir -p /app/logs && \
    chown -R nodejs:nodejs /app

USER nodejs

# Exponer el puerto 8005
EXPOSE 8005

# Variables de entorno por defecto
ENV PORT=8005
ENV NODE_ENV=production

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD node -e "require('http').get('http://localhost:8005/', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# Comando para iniciar la aplicación
CMD ["node", "dist/main.js"]

