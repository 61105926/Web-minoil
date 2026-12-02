import type { FC } from "react";
import { Dropdown } from "@/components/base/dropdown/dropdown";

export interface Accion {
    id: string;
    label: string;
    icon: FC<{ className?: string }>;
    onAction: () => void;
}

/** Botón "⋯" con las acciones de una tarjeta o fila (editar, eliminar, ver...). */
export const MenuAcciones = ({ acciones, label = "Más acciones" }: { acciones: Accion[]; label?: string }) => (
    <Dropdown.Root>
        <Dropdown.DotsButton aria-label={label} className="flex size-8 items-center justify-center" />
        <Dropdown.Popover placement="bottom end" className="w-48">
            <Dropdown.Menu aria-label={label} onAction={(key) => acciones.find((a) => a.id === key)?.onAction()}>
                {acciones.map((a) => (
                    <Dropdown.Item key={a.id} id={a.id} icon={a.icon} label={a.label} />
                ))}
            </Dropdown.Menu>
        </Dropdown.Popover>
    </Dropdown.Root>
);
