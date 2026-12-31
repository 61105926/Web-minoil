import authService from "./auth.service";

export type ModuloId =
    "relevamiento-impostor" | "reemplazo-cerveza" | "programacion-relevamiento" | "r-15" | "materiales" | "distribuidores" | "control-vehiculo" | "permisos";

/** Módulo → nivel ("ver"; en control-vehiculo "registrar" o "todos"). Un módulo que no aparece no se ve. */
export type Permisos = Partial<Record<ModuloId, string>>;

export interface MisPermisos {
    permisos: Permisos;
    /** Primera pantalla que puede ver; null si su cargo no tiene módulos. */
    inicio: string | null;
}

export interface ModuloInfo {
    id: ModuloId;
    nombre: string;
    niveles: string[];
}

export interface FilaCargo {
    /** Cargo normalizado (es la clave que se guarda). */
    cargo: string;
    /** Cómo está escrito en SAP. */
    etiqueta: string;
    personas: number;
    permisos: Permisos;
}

export interface Excepcion {
    usuario: string;
    nombre: string | null;
    modulo: ModuloId;
    nivel: string;
}

export interface Matriz {
    modulos: ModuloInfo[];
    /** Nunca se guardó: los permisos que se muestran son los por defecto. */
    modoInicial: boolean;
    /** Faltan las tablas en HANA (backend/sql/permisos.sql). */
    tablaFalta: boolean;
    cargos: FilaCargo[];
    excepciones: Excepcion[];
    /** Usuarios de PERMISOS_ADMINS en el .env del servidor: ven todos los módulos con el nivel más alto. */
    admins: string[];
}

export interface Empleado {
    usuario: string;
    nombre: string;
    cargo: string;
}

/** El cargo como lo compara el backend: minúsculas, sin tildes y sin espacios de más. */
export const normalizarCargo = (cargo: string) =>
    cargo
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();

/** Tiempo máximo para guardar la matriz. */
export const GUARDAR_MAX_MS = 60_000;

class PermisosService {
    private empleadosCache: Promise<Empleado[]> | null = null;

    async mios(): Promise<MisPermisos> {
        const { data } = await authService.http.get<MisPermisos>("/permisos/mios");
        return data;
    }

    async matriz(): Promise<Matriz> {
        const { data } = await authService.http.get<Matriz>("/permisos/matriz");
        return data;
    }

    /** Con tiempo máximo: si el servidor no contesta, la pantalla avisa en vez de quedarse en "Guardando". */
    async guardarMatriz(cargos: { cargo: string; permisos: Permisos }[]): Promise<number> {
        const { data } = await authService.http.put<{ cambios: number }>("/permisos/matriz", { cargos }, { timeout: GUARDAR_MAX_MS });
        return data.cambios;
    }

    /** La lista se pide una vez por visita (la usan "Agregar excepción" y "Ver como"); si falla, se vuelve a pedir. */
    empleados(): Promise<Empleado[]> {
        this.empleadosCache ??= authService.http.get<Empleado[]>("/permisos/empleados").then(
            ({ data }) => data,
            (error) => {
                this.empleadosCache = null;
                throw error;
            },
        );
        return this.empleadosCache;
    }

    async agregarExcepcion(excepcion: { usuario: string; modulo: ModuloId; nivel: string }): Promise<void> {
        await authService.http.put("/permisos/excepciones", excepcion);
    }

    async quitarExcepcion(usuario: string, modulo: ModuloId): Promise<void> {
        await authService.http.delete(`/permisos/excepciones/${encodeURIComponent(usuario)}/${modulo}`);
    }
}

export default new PermisosService();
