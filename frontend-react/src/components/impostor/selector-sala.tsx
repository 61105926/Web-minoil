import { useMemo, useState } from "react";
import { ChevronRight, SearchLg } from "@untitledui/icons";
import { Badge } from "@/components/base/badges/badges";
import { Input } from "@/components/base/input/input";
import type { Sala } from "@/services/salas.service";

const normalizar = (texto: string) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Lista de salas con buscador (nombre, alias o código). */
export const SelectorSala = ({ salas, onSelect }: { salas: Sala[]; onSelect: (sala: Sala) => void }) => {
    const [busqueda, setBusqueda] = useState("");

    const filtradas = useMemo(() => {
        const term = normalizar(busqueda.trim());
        if (!term) return salas;
        return salas.filter((s) => [s.nombre, s.alias, s.codigo].some((campo) => campo && normalizar(campo).includes(term)));
    }, [busqueda, salas]);

    return (
        <div className="overflow-hidden rounded-xl bg-primary shadow-xs ring-1 ring-secondary">
            <div className="border-b border-secondary p-4">
                <Input
                    size="md"
                    icon={SearchLg}
                    aria-label="Buscar sala"
                    placeholder="Buscar por nombre, alias o código"
                    value={busqueda}
                    onChange={setBusqueda}
                />
                <p className="mt-2 text-sm text-tertiary">
                    {filtradas.length} de {salas.length} salas
                </p>
            </div>

            <ul className="max-h-[60vh] divide-y divide-secondary overflow-y-auto">
                {filtradas.map((sala) => (
                    <li key={sala.codigo}>
                        <button
                            type="button"
                            onClick={() => onSelect(sala)}
                            className="flex w-full items-center gap-3 px-4 py-3 text-left outline-focus-ring transition duration-100 ease-linear hover:bg-primary_hover focus-visible:outline-2 focus-visible:-outline-offset-2"
                        >
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="truncate text-sm font-semibold text-primary">{sala.nombre || sala.codigo}</span>
                                    {sala.alias && (
                                        <Badge size="sm" color="brand" type="pill-color">
                                            {sala.alias}
                                        </Badge>
                                    )}
                                </div>
                                <p className="mt-0.5 text-sm text-tertiary">
                                    {sala.codigo}
                                    {sala.glblLocNum ? ` · ${sala.glblLocNum}` : ""}
                                </p>
                            </div>
                            <ChevronRight className="size-5 shrink-0 text-fg-quaternary" aria-hidden="true" />
                        </button>
                    </li>
                ))}
                {filtradas.length === 0 && <li className="px-4 py-10 text-center text-sm text-tertiary">No se encontraron salas con "{busqueda}"</li>}
            </ul>
        </div>
    );
};
