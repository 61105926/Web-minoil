-- Permisos de la web: qué módulos ve cada cargo y excepciones por persona (pantalla "Permisos").
-- Ejecutar una sola vez en SAP HANA. Solo crea tablas nuevas en MINOILDES; no toca tablas existentes.
-- En DBeaver: ejecutar cada sentencia por separado (cursor dentro y Ctrl+Enter) o todo como script (Alt+X).
--
-- Mientras estas tablas estén vacías (o no existan), la web usa los permisos por defecto:
-- chofer -> Control de vehículo; jefe de distribución -> Distribuidores y Control de vehículo;
-- el resto -> todos los módulos menos Control de vehículo.

CREATE COLUMN TABLE "MINOILDES"."WEB_PERMISO_CARGO" (
  "CARGO"      NVARCHAR(100) NOT NULL,   -- cargo normalizado: minúsculas, sin tildes ni espacios dobles (p. ej. "jefe reg. de distrib")
  "MODULO"     NVARCHAR(50)  NOT NULL,   -- id del módulo: relevamiento-impostor, reemplazo-cerveza, programacion-relevamiento,
                                         -- materiales, distribuidores, control-vehiculo, permisos
  "NIVEL"      NVARCHAR(20)  NOT NULL,   -- "ver"; en control-vehiculo "registrar" (solo lo suyo) o "todos"
  "UPDATED_BY" NVARCHAR(100),            -- usuario que hizo el último cambio
  "UPDATED_AT" TIMESTAMP     NOT NULL DEFAULT CURRENT_UTCTIMESTAMP,  -- en UTC
  PRIMARY KEY ("CARGO", "MODULO")
);

CREATE COLUMN TABLE "MINOILDES"."WEB_PERMISO_USUARIO" (
  "USUARIO"    NVARCHAR(100) NOT NULL,   -- usuario de Keycloak en minúsculas (AD o CI)
  "MODULO"     NVARCHAR(50)  NOT NULL,
  "NIVEL"      NVARCHAR(20)  NOT NULL,
  "NOMBRE"     NVARCHAR(200),            -- nombre de la persona, para mostrarlo en la pantalla
  "UPDATED_BY" NVARCHAR(100),
  "UPDATED_AT" TIMESTAMP     NOT NULL DEFAULT CURRENT_UTCTIMESTAMP,
  PRIMARY KEY ("USUARIO", "MODULO")
);
