import { ArrowLeft, ArrowRight } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { cx } from "@/utils/cx";

interface PaginacionProps {
    page: number;
    total: number;
    /** Cantidad de elementos y tamaño de página, para mostrar "1–12 de 40". */
    items?: number;
    pageSize?: number;
    onChange: (page: number) => void;
    className?: string;
}

/** Paginación en español con el estilo de Untitled UI (Anterior · Página X de Y · Siguiente). */
export const Paginacion = ({ page, total, items, pageSize, onChange, className }: PaginacionProps) => {
    if (total <= 1) return null;
    const desde = items && pageSize ? (page - 1) * pageSize + 1 : null;
    const hasta = items && pageSize ? Math.min(page * pageSize, items) : null;

    return (
        <nav aria-label="Paginación" className={cx("flex items-center justify-between gap-3", className)}>
            <Button color="secondary" size="sm" iconLeading={ArrowLeft} isDisabled={page <= 1} onPress={() => onChange(page - 1)}>
                <span className="max-sm:hidden">Anterior</span>
            </Button>
            <span className="text-sm font-medium text-secondary">
                Página {page} de {total}
                {desde !== null && (
                    <span className="text-tertiary max-sm:hidden">
                        {" "}
                        · {desde}–{hasta} de {items}
                    </span>
                )}
            </span>
            <Button color="secondary" size="sm" iconTrailing={ArrowRight} isDisabled={page >= total} onPress={() => onChange(page + 1)}>
                <span className="max-sm:hidden">Siguiente</span>
            </Button>
        </nav>
    );
};
