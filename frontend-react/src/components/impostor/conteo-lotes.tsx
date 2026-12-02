import { useEffect, useRef } from "react";
import { Minus, Plus } from "@untitledui/icons";
import { Badge } from "@/components/base/badges/badges";
import { cx } from "@/utils/cx";
import { fechaCorta } from "@/utils/informe-reposicion-pdf";
import { type ProductoReposicion, diasParaVencer, estadoVencimiento } from "./types";

interface ConteoLotesProps {
    producto: ProductoReposicion;
    cantidades: Record<number, number | undefined>;
    modo: "sala" | "bodega";
    /** Valores a mostrar como referencia bajo cada lote (p. ej. lo contado en sala al contar bodega). */
    referencia?: { label: string; valores: Record<number, number | undefined> };
    onChange: (loteIdx: number, value: number | undefined) => void;
    /** Enter en el último lote: el padre decide si avanza. */
    onSubmit: () => void;
}

const VenceBadge = ({ fecha }: { fecha: string }) => {
    const estado = estadoVencimiento(fecha);
    const texto = fechaCorta(fecha);
    if (estado === "vencido") return <Badge size="sm" color="error" type="pill-color">{`${texto} · vencido`}</Badge>;
    if (estado === "pronto") return <Badge size="sm" color="warning" type="pill-color">{`${texto} · ${diasParaVencer(fecha)} d`}</Badge>;
    return (
        <Badge size="sm" color="gray" type="pill-color">
            {texto}
        </Badge>
    );
};

const stepper =
    "flex size-14 shrink-0 items-center justify-center rounded-lg bg-primary text-fg-secondary shadow-xs ring-1 ring-primary ring-inset outline-focus-ring transition duration-100 ease-linear hover:bg-primary_hover focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

/** Una tarjeta por lote con campo numérico grande, − / +, foco automático y Enter para avanzar. */
export const ConteoLotes = ({ producto, cantidades, modo, referencia, onChange, onSubmit }: ConteoLotesProps) => {
    const inputs = useRef<(HTMLInputElement | null)[]>([]);

    const cambiar = (idx: number, value: number | undefined) => onChange(idx, value === undefined ? undefined : Math.max(0, Math.floor(value)));

    // Al cambiar de producto o de modo, enfocar el primer lote vacío.
    useEffect(() => {
        const vacio = producto.lotes.findIndex((_, i) => cantidades[i] === undefined);
        inputs.current[vacio >= 0 ? vacio : 0]?.focus();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [producto.id, modo]);

    const siguiente = (idx: number) => {
        const next = inputs.current[idx + 1];
        if (next) next.focus();
        else onSubmit();
    };

    /** Más de 3 veces lo facturado (y al menos 10 unidades de diferencia): probable error de tipeo. */
    const sospechoso = (idx: number) => {
        const v = cantidades[idx];
        const facturado = producto.lotes[idx]?.facturado ?? 0;
        return modo === "sala" && v !== undefined && facturado > 0 && v > facturado * 3 && v - facturado >= 10;
    };

    return (
        <div className="flex flex-col gap-3">
            {producto.lotes.map((lote, idx) => {
                const valor = cantidades[idx];
                return (
                    <div
                        key={`${producto.id}-${idx}`}
                        className={cx(
                            "rounded-xl bg-primary p-4 shadow-xs ring-1 transition duration-100",
                            valor === undefined ? "ring-secondary" : "ring-utility-green-500",
                        )}
                    >
                        <div className="mb-3 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="text-xs font-medium text-tertiary">Lote</p>
                                <p className="truncate font-mono text-sm font-semibold text-primary">{lote.lote}</p>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1">
                                <p className="text-xs font-medium text-tertiary">Vence</p>
                                <VenceBadge fecha={lote.fechaVencimiento} />
                            </div>
                        </div>

                        <div className="flex items-stretch gap-2">
                            <button
                                type="button"
                                className={stepper}
                                disabled={!valor}
                                aria-label={`Restar uno al lote ${lote.lote}`}
                                onClick={() => cambiar(idx, (valor ?? 0) - 1)}
                            >
                                <Minus className="size-5" />
                            </button>
                            <input
                                ref={(el) => {
                                    inputs.current[idx] = el;
                                }}
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                autoComplete="off"
                                enterKeyHint="next"
                                value={valor ?? ""}
                                aria-label={`Cantidad en ${modo} del lote ${lote.lote}`}
                                placeholder="0"
                                className="h-14 min-w-0 flex-1 rounded-lg bg-primary text-center text-display-xs font-semibold text-primary shadow-xs ring-1 ring-primary outline-hidden ring-inset placeholder:text-placeholder focus:ring-2 focus:ring-brand"
                                onChange={(e) => {
                                    const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                                    cambiar(idx, digits === "" ? undefined : Number(digits));
                                }}
                                onFocus={(e) => e.target.select()}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        e.preventDefault();
                                        siguiente(idx);
                                    }
                                }}
                            />
                            <button
                                type="button"
                                className={stepper}
                                aria-label={`Sumar uno al lote ${lote.lote}`}
                                onClick={() => cambiar(idx, (valor ?? 0) + 1)}
                            >
                                <Plus className="size-5" />
                            </button>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                            {referencia ? (
                                <span className="text-tertiary">
                                    {referencia.label}: <strong className="font-semibold text-secondary">{referencia.valores[idx] ?? "-"}</strong>
                                </span>
                            ) : lote.facturado > 0 ? (
                                <span className="text-tertiary">
                                    Último facturado: <strong className="font-semibold text-secondary">{lote.facturado}</strong>
                                </span>
                            ) : (
                                <span />
                            )}
                            {sospechoso(idx) && <span className="font-medium text-warning-primary">Verifica: es mucho más de lo facturado</span>}
                        </div>
                    </div>
                );
            })}
        </div>
    );
};
