import { Tooltip, TooltipTrigger } from "@/components/base/tooltip/tooltip";

export interface Segmento {
    id: string;
    label: string;
    valor: number;
    /**
     * Nombre de la variable de color definida en globals.css (sin "--viz-"); también debe existir
     * su par "-ink" para el texto dentro del bloque. Los colores están validados para daltonismo
     * en el orden en que se muestran, así que no reordenar sin volver a validarlos.
     */
    color: string;
}

interface BarraSegmentadaProps {
    titulo: string;
    segmentos: Segmento[];
    /** Unidad para la leyenda y el tooltip, p. ej. "u." */
    unidad: string;
}

/** Porcentaje entero; muestra "<1" en vez de 0 para partes muy chicas. */
const porcentaje = (valor: number, total: number) => {
    const p = Math.round((valor / total) * 100);
    return p === 0 && valor > 0 ? "<1" : String(p);
};

/**
 * Barra segmentada: cómo se reparte un total entre pocas partes (hasta 6).
 * Cada bloque muestra su porcentaje si cabe; el tooltip (hover o teclado) da nombre, cantidad y porcentaje,
 * y la leyenda nombra las partes en el mismo orden.
 */
export const BarraSegmentada = ({ titulo, segmentos, unidad }: BarraSegmentadaProps) => {
    const visibles = segmentos.filter((s) => s.valor > 0);
    const total = visibles.reduce((acc, s) => acc + s.valor, 0);
    if (!total) return null;

    const resumen = visibles.map((s) => `${s.label}: ${s.valor} ${unidad} (${porcentaje(s.valor, total)}%)`).join(", ");

    return (
        <figure className="flex flex-col gap-3">
            <figcaption className="text-sm font-medium text-secondary">{titulo}</figcaption>

            <div role="group" aria-label={`${titulo}. ${resumen}`} className="flex h-7 w-full gap-0.5">
                {visibles.map((s) => {
                    const p = porcentaje(s.valor, total);
                    const ancho = (s.valor / total) * 100;
                    return (
                        <Tooltip key={s.id} title={s.label} description={`${s.valor} ${unidad} · ${p}%`} placement="top" delay={150}>
                            <TooltipTrigger
                                aria-label={`${s.label}: ${s.valor} ${unidad}, ${p}%`}
                                style={{
                                    flexGrow: s.valor,
                                    flexBasis: 0,
                                    backgroundColor: `var(--viz-${s.color})`,
                                    color: `var(--viz-${s.color}-ink)`,
                                }}
                                className="flex h-full w-auto min-w-1 cursor-default items-center overflow-hidden rounded-[4px] px-2 text-xs font-semibold whitespace-nowrap tabular-nums outline-focus-ring focus-visible:outline-2 focus-visible:outline-offset-2"
                            >
                                {/* Solo se imprime si el bloque tiene ancho para el número. */}
                                {ancho >= 10 && `${p}%`}
                            </TooltipTrigger>
                        </Tooltip>
                    );
                })}
            </div>

            <ul className="flex flex-wrap gap-x-5 gap-y-1.5" aria-hidden="true">
                {visibles.map((s) => (
                    <li key={s.id} className="flex items-center gap-2 text-sm text-tertiary">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: `var(--viz-${s.color})` }} />
                        <span className="font-medium text-secondary">{s.label}</span>
                        <span className="tabular-nums">
                            {s.valor} {unidad}
                        </span>
                    </li>
                ))}
            </ul>
        </figure>
    );
};
