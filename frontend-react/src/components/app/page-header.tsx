import type { ReactNode } from "react";
import { cx } from "@/utils/cx";

interface PageHeaderProps {
    title: string;
    description?: ReactNode;
    /** Botones o controles alineados a la derecha (abajo en móvil). */
    actions?: ReactNode;
    className?: string;
}

/** Encabezado común de todas las pantallas: título, descripción y acciones. */
export const PageHeader = ({ title, description, actions, className }: PageHeaderProps) => (
    <div className={cx("flex flex-col gap-4 border-b border-secondary pb-5 md:flex-row md:items-end md:justify-between", className)}>
        <div className="min-w-0">
            <h1 className="text-display-xs font-semibold text-primary">{title}</h1>
            {description && <div className="mt-1 text-md text-tertiary">{description}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>}
    </div>
);

/** Contenedor estándar del contenido de una pantalla; `narrow` para flujos de una columna (formularios, conteos). */
export const PageContainer = ({ children, narrow, className }: { children: ReactNode; narrow?: boolean; className?: string }) => (
    <div className={cx("mx-auto w-full px-4 py-6 md:px-8 md:py-8", narrow ? "max-w-3xl" : "max-w-container", className)}>{children}</div>
);
