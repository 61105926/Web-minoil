import { useEffect, useMemo, useState } from "react";
import { Select } from "@/components/base/select/select";

export interface OpcionBuscador {
    id: string;
    label: string;
    supportingText?: string;
}

interface BuscadorProps {
    label?: string;
    placeholder?: string;
    opciones: OpcionBuscador[];
    value: string | null;
    onChange: (id: string | null) => void;
    isDisabled?: boolean;
    isInvalid?: boolean;
    hint?: string;
    /** Máximo de resultados que se muestran a la vez (listas grandes como productos SAP). */
    limite?: number;
    /** Avisa cada cambio de texto (p. ej. para buscar en el servidor). */
    onTextoChange?: (texto: string) => void;
    /** Para listas de "agregar elementos": no queda nada seleccionado y el texto se limpia al elegir. */
    agregar?: boolean;
    "aria-label"?: string;
}

const normalizar = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * ComboBox de Untitled UI para listas grandes: filtra por texto (nombre o código, sin acentos)
 * y solo muestra los primeros `limite` resultados para que el desplegable no se vuelva lento.
 */
export const Buscador = ({
    label,
    placeholder = "Buscar...",
    opciones,
    value,
    onChange,
    isDisabled,
    isInvalid,
    hint,
    limite = 50,
    onTextoChange,
    agregar,
    ...rest
}: BuscadorProps) => {
    const [texto, setTexto] = useState("");
    const seleccionada = opciones.find((o) => o.id === value) ?? null;
    const textoSeleccionada = seleccionada ? [seleccionada.label, seleccionada.supportingText].filter(Boolean).join(" ") : "";

    // Si el valor cambia desde afuera (formulario limpiado, edición abierta), reflejarlo en el campo.
    useEffect(() => {
        if (!agregar) setTexto(textoSeleccionada);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value, textoSeleccionada]);

    const visibles = useMemo(() => {
        const q = normalizar(texto.trim());
        // Mientras el texto sea el de la opción ya elegida, mostrar la lista completa.
        const filtrar = q && (!seleccionada || normalizar(seleccionada.label + " " + (seleccionada.supportingText ?? "")) !== q);
        // Cada palabra puede estar en cualquier parte del nombre o del código ("granix 202" encuentra "GRANIX CEREAL 202 ML").
        const palabras = q.split(/\s+/);
        const lista = filtrar
            ? opciones.filter((o) => {
                  const texto = normalizar(`${o.label} ${o.supportingText ?? ""} ${o.id}`);
                  return palabras.every((p) => texto.includes(p));
              })
            : opciones;
        const recortada = lista.slice(0, limite);
        // Mantener la opción elegida en la colección para que el ComboBox pueda mostrarla.
        if (seleccionada && !recortada.some((o) => o.id === seleccionada.id)) recortada.unshift(seleccionada);
        return recortada;
    }, [texto, opciones, limite, seleccionada]);

    return (
        <Select.ComboBox
            label={label}
            aria-label={rest["aria-label"] ?? label ?? placeholder}
            placeholder={placeholder}
            shortcut={false}
            isDisabled={isDisabled}
            isInvalid={isInvalid}
            hint={hint}
            items={visibles}
            selectedKey={value}
            inputValue={texto}
            onSelectionChange={(key) => {
                // Modo "agregar": limpiar el texto al instante para poder seguir escribiendo el siguiente.
                // Modo normal: mostrar el nombre de la opción elegida (el texto está controlado aquí).
                const elegida = opciones.find((o) => o.id === String(key));
                if (agregar) setTexto("");
                else if (elegida) setTexto([elegida.label, elegida.supportingText].filter(Boolean).join(" "));
                onChange(key === null ? null : String(key));
            }}
            onInputChange={(t) => {
                setTexto(t);
                onTextoChange?.(t);
            }}
            defaultFilter={() => true}
        >
            {(item) => (
                <Select.Item id={item.id} supportingText={item.supportingText}>
                    {item.label}
                </Select.Item>
            )}
        </Select.ComboBox>
    );
};
