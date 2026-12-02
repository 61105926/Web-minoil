import type { FC } from "react";
import { getLocalTimeZone, today } from "@internationalized/date";
import { Globe01, MarkerPin01, Route, User01 } from "@untitledui/icons";
import type { PlayersTask, TradeItem } from "@/services/categoria-relevamiento.service";

export type Nivel = "nacional" | "ciudad" | "ruta" | "cliente";
export type EstadoTarea = "vigente" | "pendiente" | "vencido" | "inactivo";
export type Canal = "ambos" | "moderno" | "tradicional";

export const NIVELES: { id: Nivel; label: string; icon: FC<{ className?: string }>; color: "brand" | "indigo" | "purple" | "success" }[] = [
    { id: "nacional", label: "Nacional", icon: Globe01, color: "brand" },
    { id: "ciudad", label: "Ciudad", icon: MarkerPin01, color: "indigo" },
    { id: "ruta", label: "Ruta", icon: Route, color: "purple" },
    { id: "cliente", label: "Cliente", icon: User01, color: "success" },
];

export const CANALES: { id: Canal; label: string; color: "purple" | "success" | "warning" }[] = [
    { id: "ambos", label: "Ambos", color: "purple" },
    { id: "moderno", label: "Moderno", color: "success" },
    { id: "tradicional", label: "Tradicional", color: "warning" },
];

export const ESTADOS: { id: EstadoTarea; label: string; color: "success" | "warning" | "error" | "gray" }[] = [
    { id: "vigente", label: "Vigente", color: "success" },
    { id: "pendiente", label: "Pendiente", color: "warning" },
    { id: "vencido", label: "Vencido", color: "error" },
    { id: "inactivo", label: "Inactivo", color: "gray" },
];

export const PAGE_SIZE = 12;

/** Fecha de hoy en hora local (no UTC: después de las 20:00 en Bolivia UTC ya es mañana). */
export const hoyIso = () => today(getLocalTimeZone()).toString();

export const nivelInfo = (id?: string | null) => NIVELES.find((n) => n.id === (id ?? "nacional")) ?? NIVELES[0];
export const canalInfo = (id?: string | null) => CANALES.find((c) => c.id === id) ?? CANALES[0];

export function alcanceFromString(s: string | null | undefined): string[] {
    if (!s) return [];
    try {
        const v = JSON.parse(s);
        return Array.isArray(v) ? v.map(String) : [];
    } catch {
        return [];
    }
}

export const alcanceToString = (items: string[]): string | null => (items.length ? JSON.stringify(items) : null);

export function alcanceSummary(t: PlayersTask): string {
    const items = alcanceFromString(t.alcance);
    if (!items.length) return "";
    return items.length <= 3 ? items.join(" · ") : `${items.slice(0, 3).join(" · ")} +${items.length - 3}`;
}

export function estadoKey(t: PlayersTask, hoy = hoyIso()): EstadoTarea {
    if (!t.activo) return "inactivo";
    if (t.fechafin < hoy) return "vencido";
    if (t.fechaini > hoy) return "pendiente";
    return "vigente";
}

export const estadoInfo = (t: PlayersTask) => ESTADOS.find((e) => e.id === estadoKey(t))!;

/** Días que faltan para que termine una programación vigente; null si no está vigente. */
export function diasRestantes(t: PlayersTask): number | null {
    if (estadoKey(t) !== "vigente") return null;
    const [y, m, d] = t.fechafin.slice(0, 10).split("-").map(Number);
    const fin = new Date(y, m - 1, d);
    const ahora = new Date();
    ahora.setHours(0, 0, 0, 0);
    return Math.round((fin.getTime() - ahora.getTime()) / 86_400_000);
}

export const resolverNombreCompetidor = (codigo: string | null | undefined, tradeItems: TradeItem[]): string => {
    if (!codigo) return "";
    const c = String(codigo).trim();
    return tradeItems.find((t) => String(t.codigo).trim() === c)?.nombre ?? c;
};

/** "2026-11-13" → "13/11/2026" */
export const fechaCorta = (iso: string | null | undefined) => {
    const m = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso ?? "");
};

export const paginar = <T>(items: T[], page: number) => items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
export const totalPaginas = (n: number) => Math.max(1, Math.ceil(n / PAGE_SIZE));
