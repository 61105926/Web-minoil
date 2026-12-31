import { parseDate } from "@internationalized/date";
import { CampoFechaCalendario } from "@/components/app/campo-fecha-calendario";

interface CampoFechaProps {
    label: string;
    /** Fecha "AAAA-MM-DD" o vacío. */
    value: string;
    onChange: (iso: string) => void;
    /** Primer día que se puede elegir ("AAAA-MM-DD"); el calendario abre en ese mes mientras no hay fecha. */
    desde?: string;
    isRequired?: boolean;
    isInvalid?: boolean;
}

const aFecha = (iso: string | undefined) => {
    try {
        return iso ? parseDate(iso.slice(0, 10)) : null;
    } catch {
        return null;
    }
};

/** El calendario de la app (`CampoFechaCalendario`) para pantallas que guardan la fecha como "AAAA-MM-DD". */
export const CampoFecha = ({ label, value, onChange, desde, isRequired, isInvalid }: CampoFechaProps) => {
    const minimo = aFecha(desde) ?? undefined;
    return (
        <CampoFechaCalendario
            label={label}
            value={aFecha(value)}
            onChange={(d) => onChange(d ? d.toString() : "")}
            minValue={minimo}
            placeholderValue={minimo}
            isRequired={isRequired}
            isInvalid={isInvalid}
        />
    );
};
