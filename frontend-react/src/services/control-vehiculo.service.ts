import authService from "./auth.service";

export interface RegistroVehiculo {
    id: number;
    /** ISO en UTC. */
    fecha: string;
    usuario: string;
    nombre: string | null;
    placa: string;
    kilometraje: number;
    /** 1 (vacío) a 5 (lleno). */
    nivelCombustible: number;
    fotoBytes: number;
}

export interface NuevoRegistroVehiculo {
    placa: string;
    kilometraje: number;
    nivelCombustible: number;
    foto: Blob;
}

class ControlVehiculoService {
    private placasPendientes: Promise<string[]> | null = null;

    /** Placas habilitadas (la lista vive en el backend). Se piden una vez por sesión; si falla, se reintenta en la próxima llamada. */
    placas(): Promise<string[]> {
        this.placasPendientes ??= authService.http
            .get<string[]>("/control-vehiculo/placas")
            .then(({ data }) => data)
            .catch((e) => {
                this.placasPendientes = null;
                throw e;
            });
        return this.placasPendientes;
    }

    /** Chofer: sus últimos registros. Jefe de distribución: todos los del rango (AAAA-MM-DD, días de Bolivia). */
    async listar(rango?: { desde: string; hasta: string }): Promise<RegistroVehiculo[]> {
        const { data } = await authService.http.get<RegistroVehiculo[]>("/control-vehiculo/registros", { params: rango });
        return data;
    }

    async crear(registro: NuevoRegistroVehiculo): Promise<void> {
        const fd = new FormData();
        fd.append("placa", registro.placa);
        fd.append("kilometraje", String(registro.kilometraje));
        fd.append("nivelCombustible", String(registro.nivelCombustible));
        fd.append("foto", registro.foto, "foto.jpg");
        await authService.http.post("/control-vehiculo/registros", fd);
    }

    /** Foto del registro como object URL (revocar con URL.revokeObjectURL al dejar de mostrarla). */
    async foto(id: number): Promise<string> {
        const { data } = await authService.http.get<Blob>(`/control-vehiculo/registros/${id}/foto`, { responseType: "blob" });
        return URL.createObjectURL(data);
    }
}

export default new ControlVehiculoService();

/** Mensaje del backend o uno genérico. */
export const mensajeError = (e: any, generico: string): string => {
    if (e?.response?.status === 413) return "La foto pesa más de 2 MB.";
    const m = e?.response?.data?.message;
    return typeof m === "string" && m ? m : Array.isArray(m) && m.length ? String(m[0]) : generico;
};
