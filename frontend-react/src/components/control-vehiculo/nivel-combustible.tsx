import { Radio as AriaRadio, RadioGroup as AriaRadioGroup } from "react-aria-components";
import { HintText } from "@/components/base/input/hint-text";
import { Label } from "@/components/base/input/label";
import { cx } from "@/utils/cx";

const NIVELES = [1, 2, 3, 4, 5] as const;

/** Cinco rayitas; las primeras `nivel` van llenas. */
const Rayitas = ({ nivel, activo, className }: { nivel: number; activo?: boolean; className?: string }) => (
    <span aria-hidden="true" className={cx("flex items-end gap-0.5", className)}>
        {NIVELES.map((n) => (
            <span
                key={n}
                style={{ height: `${4 + n * 2}px` }}
                className={cx(
                    "w-1.5 rounded-[2px] transition duration-100 ease-linear",
                    n <= nivel ? (activo ? "bg-fg-brand-primary" : "bg-fg-tertiary") : "bg-quaternary",
                )}
            />
        ))}
    </span>
);

interface SelectorCombustibleProps {
    value: number | null;
    onChange: (nivel: number) => void;
    isInvalid?: boolean;
}

/** Nivel de combustible del 1 (vacío) al 5 (lleno): cinco botones grandes, cómodos con el dedo. */
export const SelectorCombustible = ({ value, onChange, isInvalid }: SelectorCombustibleProps) => (
    <AriaRadioGroup
        value={value ? String(value) : null}
        onChange={(v) => onChange(Number(v))}
        isRequired
        isInvalid={isInvalid}
        orientation="horizontal"
        className="flex flex-col gap-1.5"
    >
        <Label isRequired isInvalid={isInvalid}>
            Nivel de combustible
        </Label>
        <div className="grid grid-cols-5 gap-2">
            {NIVELES.map((n) => (
                <AriaRadio
                    key={n}
                    value={String(n)}
                    aria-label={`${n} de 5${n === 1 ? ", vacío" : n === 5 ? ", lleno" : ""}`}
                    className={({ isSelected, isFocusVisible, isHovered }) =>
                        cx(
                            "flex h-16 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg shadow-xs ring-1 outline-focus-ring transition duration-100 ease-linear ring-inset",
                            isSelected ? "bg-brand-primary_alt ring-2 ring-brand" : "bg-primary ring-primary",
                            !isSelected && isHovered && "bg-primary_hover",
                            !isSelected && isInvalid && "ring-error_subtle",
                            isFocusVisible && "outline-2 outline-offset-2",
                        )
                    }
                >
                    {({ isSelected }) => (
                        <>
                            <Rayitas nivel={n} activo={isSelected} />
                            <span className={cx("text-md font-semibold tabular-nums", isSelected ? "text-brand-secondary" : "text-secondary")}>{n}</span>
                        </>
                    )}
                </AriaRadio>
            ))}
        </div>
        <div className="flex justify-between text-xs text-tertiary" aria-hidden="true">
            <span>Vacío</span>
            <span>Lleno</span>
        </div>
        {isInvalid && <HintText isInvalid>Elige el nivel de combustible.</HintText>}
    </AriaRadioGroup>
);

/** Nivel guardado, para listas y tablas: rayitas + "3/5" (el número lo lee también quien no distingue la gráfica). */
export const IndicadorCombustible = ({ nivel }: { nivel: number }) => (
    <span className="inline-flex items-center gap-2" aria-label={`Combustible ${nivel} de 5`}>
        <Rayitas nivel={nivel} />
        <span className="text-sm text-secondary tabular-nums" aria-hidden="true">
            {nivel}/5
        </span>
    </span>
);
