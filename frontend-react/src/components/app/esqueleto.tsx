import { cx } from "@/utils/cx";

/** Bloque gris animado que ocupa el lugar del contenido mientras carga. */
export const Esqueleto = ({ className }: { className?: string }) => (
    <div aria-hidden="true" className={cx("animate-pulse rounded-md bg-quaternary", className)} />
);

/** Tarjetas de carga con la forma de las tarjetas de la app (código + título + líneas). */
export const EsqueletoTarjetas = ({ cantidad = 6 }: { cantidad?: number }) => (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-label="Cargando">
        {Array.from({ length: cantidad }, (_, i) => (
            <div key={i} className="flex flex-col gap-3 rounded-xl bg-primary p-4 shadow-xs ring-1 ring-secondary">
                <div className="flex gap-2">
                    <Esqueleto className="h-5 w-16" />
                    <Esqueleto className="h-5 w-14 rounded-full" />
                </div>
                <Esqueleto className="h-4 w-3/4" />
                <div className="mt-1 flex flex-col gap-2 border-t border-secondary pt-3">
                    <Esqueleto className="h-4 w-full" />
                    <Esqueleto className="h-4 w-5/6" />
                    <Esqueleto className="h-4 w-2/3" />
                </div>
            </div>
        ))}
    </div>
);

/** Filas de carga para listas (salas, registros, distribuidores). */
export const EsqueletoLista = ({ filas = 5, className }: { filas?: number; className?: string }) => (
    <ul className={cx("divide-y divide-secondary", className)} role="status" aria-label="Cargando">
        {Array.from({ length: filas }, (_, i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-3">
                <Esqueleto className="size-9 shrink-0 rounded-lg" />
                <div className="flex flex-1 flex-col gap-2">
                    <Esqueleto className={cx("h-4", i % 2 ? "w-1/2" : "w-2/3")} />
                    <Esqueleto className="h-3 w-1/3" />
                </div>
            </li>
        ))}
    </ul>
);
