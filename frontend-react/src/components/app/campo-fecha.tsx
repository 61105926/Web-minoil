import { parseDate } from "@internationalized/date";
import { DatePicker } from "@/components/application/date-picker/date-picker";
import { Label } from "@/components/base/input/label";

interface CampoFechaProps {
    label: string;
    /** Fecha "AAAA-MM-DD" o vacío. */
    value: string;
    onChange: (iso: string) => void;
    isRequired?: boolean;
    isInvalid?: boolean;
}

const aFecha = (iso: string) => {
    try {
        return iso ? parseDate(iso.slice(0, 10)) : null;
    } catch {
        return null;
    }
};

/** Etiqueta + selector de fecha de Untitled UI que trabaja con fechas "AAAA-MM-DD". */
export const CampoFecha = ({ label, value, onChange, isRequired, isInvalid }: CampoFechaProps) => (
    <div className="flex flex-col gap-1.5">
        <Label isRequired={isRequired} isInvalid={isInvalid}>
            {label}
        </Label>
        <DatePicker size="md" aria-label={label} value={aFecha(value)} onChange={(d) => onChange(d ? d.toString() : "")} />
    </div>
);
