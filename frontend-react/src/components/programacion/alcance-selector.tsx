import { useEffect, useRef, useState } from "react";
import { InfoCircle } from "@untitledui/icons";
import { Buscador } from "@/components/app/buscador";
import { BadgeWithButton } from "@/components/base/badges/badges";
import { Label } from "@/components/base/input/label";
import svc, { type Cliente, type Ruta } from "@/services/categoria-relevamiento.service";
import { cx } from "@/utils/cx";
import { NIVELES, type Nivel, nivelInfo } from "./shared";

interface AlcanceSelectorProps {
    nivel: Nivel;
    items: string[];
    onNivelChange: (nivel: Nivel) => void;
    onItemsChange: (items: string[]) => void;
    ciudades: { code: string; name: string }[];
    rutas: Ruta[];
    isInvalid?: boolean;
}

/** Nivel de alcance de una programación y los elementos elegidos (ciudades, rutas o clientes). */
export const AlcanceSelector = ({ nivel, items, onNivelChange, onItemsChange, ciudades, rutas, isInvalid }: AlcanceSelectorProps) => {
    const [clientes, setClientes] = useState<Cliente[]>([]);
    const [buscandoClientes, setBuscandoClientes] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

    const buscarClientes = (q: string) => {
        clearTimeout(timer.current);
        setBuscandoClientes(true);
        timer.current = setTimeout(async () => {
            try {
                setClientes(await svc.getClientes(q.trim() || undefined));
            } catch {
                setClientes([]);
            } finally {
                setBuscandoClientes(false);
            }
        }, 300);
    };

    useEffect(() => {
        if (nivel === "cliente") buscarClientes("");
        return () => clearTimeout(timer.current);
    }, [nivel]);

    const agregar = (valor: string | null) => {
        if (valor && !items.includes(valor)) onItemsChange([...items, valor]);
    };
    const quitar = (valor: string) => onItemsChange(items.filter((i) => i !== valor));

    const opciones =
        nivel === "ciudad"
            ? ciudades.map((c) => ({ id: c.name, label: c.name, supportingText: c.code }))
            : nivel === "ruta"
              ? rutas.map((r) => ({ id: r.name, label: r.name, supportingText: r.code }))
              : clientes.map((c) => ({ id: c.code, label: c.name, supportingText: [c.code, c.city].filter(Boolean).join(" · ") }));

    const info = nivelInfo(nivel);

    return (
        <div className="flex flex-col gap-3 rounded-xl bg-secondary p-4 ring-1 ring-secondary ring-inset">
            <Label isInvalid={isInvalid}>Alcance de la programación</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Nivel de alcance">
                {NIVELES.map((n) => {
                    const activo = nivel === n.id;
                    return (
                        <button
                            key={n.id}
                            type="button"
                            role="radio"
                            aria-checked={activo}
                            onClick={() => {
                                onNivelChange(n.id);
                                onItemsChange([]);
                            }}
                            className={cx(
                                "flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold shadow-xs ring-1 outline-focus-ring transition duration-100 ease-linear ring-inset focus-visible:outline-2 focus-visible:outline-offset-2",
                                activo ? "bg-primary text-brand-secondary ring-2 ring-brand" : "bg-primary text-secondary ring-primary hover:bg-primary_hover",
                            )}
                        >
                            <n.icon className="size-4 shrink-0" aria-hidden="true" />
                            {n.label}
                        </button>
                    );
                })}
            </div>

            {nivel === "nacional" ? (
                <p className="flex items-center gap-2 text-sm text-tertiary">
                    <InfoCircle className="size-4 shrink-0 text-fg-quaternary" aria-hidden="true" />
                    Aplica a todo el territorio, sin restricción geográfica.
                </p>
            ) : (
                <>
                    <Buscador
                        aria-label={`Agregar ${info.label.toLowerCase()}`}
                        placeholder={
                            nivel === "ciudad" ? "Buscar y agregar ciudad" : nivel === "ruta" ? "Buscar y agregar ruta" : "Buscar cliente por código o nombre"
                        }
                        opciones={opciones.filter((o) => !items.includes(o.id))}
                        agregar
                        value={null}
                        onChange={agregar}
                        onTextoChange={nivel === "cliente" ? buscarClientes : undefined}
                        hint={nivel === "cliente" && buscandoClientes ? "Buscando clientes..." : undefined}
                    />
                    {items.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                            {items.map((item) => (
                                <BadgeWithButton
                                    key={item}
                                    size="md"
                                    type="pill-color"
                                    color={info.color}
                                    buttonLabel={`Quitar ${item}`}
                                    onButtonClick={() => quitar(item)}
                                >
                                    {item}
                                </BadgeWithButton>
                            ))}
                        </div>
                    ) : (
                        <p className={cx("text-sm", isInvalid ? "text-error-primary" : "text-tertiary")}>
                            {nivel === "cliente" ? "Ningún cliente elegido todavía." : `Ninguna ${info.label.toLowerCase()} elegida todavía.`}
                        </p>
                    )}
                </>
            )}
        </div>
    );
};
