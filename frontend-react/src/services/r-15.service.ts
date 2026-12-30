import authService from "./auth.service";

export interface SalaR15 {
    codigo: string;
    nombre: string;
    alias: string;
    cadena: string;
}

export interface ProductoR15 {
    codigo: string;
    nombre: string;
    codigoBarras: string;
}

export interface CensoR15 {
    id: number;
    nombre: string;
}

export interface CatalogoR15 {
    regional: string | null;
    /** AAAA-MM: el mes que muestra la consulta. */
    mes: string;
    /** Vencimientos aceptados (AAAA-MM-DD): de hace un año a dentro de tres. */
    vencimiento: { desde: string; hasta: string };
    salas: SalaR15[];
    productos: ProductoR15[];
    censos: CensoR15[];
}

export interface RegistroR15 {
    sala: string;
    producto: string;
    nombre: string;
    codigoBarras: string;
    censo: number;
    /** AAAA-MM-DD */
    vencimiento: string;
    cantidad: number;
    /** Día en que se cargó, AAAA-MM-DD. */
    cargado: string;
}

export interface NuevoRegistroR15 {
    sala: string;
    producto: string;
    censo: number;
    vencimiento: string;
    cantidad: number;
}

class R15Service {
    async catalogo(): Promise<CatalogoR15> {
        const { data } = await authService.http.get<CatalogoR15>("/r-15/catalogo");
        return data;
    }

    /** Lo cargado este mes en la sala. */
    async registros(sala: string): Promise<{ mes: string; registros: RegistroR15[] }> {
        const { data } = await authService.http.get<{ mes: string; registros: RegistroR15[] }>("/r-15/registros", { params: { sala } });
        return data;
    }

    /** "actualizado" si ya estaba cargado este mes con el mismo censo y vencimiento: se cambió la cantidad. */
    async guardar(registro: NuevoRegistroR15): Promise<{ accion: "creado" | "actualizado"; nombre: string }> {
        const { data } = await authService.http.post<{ accion: "creado" | "actualizado"; nombre: string }>("/r-15/registros", registro);
        return data;
    }

    async eliminar({ sala, producto, censo, vencimiento, cargado, cantidad }: RegistroR15): Promise<void> {
        await authService.http.delete("/r-15/registros", { data: { sala, producto, censo, vencimiento, cargado, cantidad } });
    }
}

export default new R15Service();

/** Mensaje del backend o uno genérico. */
export const mensajeError = (e: any, generico: string): string => {
    const m = e?.response?.data?.message;
    return typeof m === "string" && m ? m : Array.isArray(m) && m.length ? String(m[0]) : generico;
};
