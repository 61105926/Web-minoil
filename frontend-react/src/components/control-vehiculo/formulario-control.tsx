import { useEffect, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, Check } from "@untitledui/icons";
import { toast } from "@/components/app/toast";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import svc, { type RegistroVehiculo, mensajeError } from "@/services/control-vehiculo.service";
import { CampoFoto, type FotoLista } from "./campo-foto";
import { SelectorCombustible } from "./nivel-combustible";

export const formatoKm = (km: number) => new Intl.NumberFormat("es-BO").format(km);

/** La placa se guarda sin espacios ni guiones y en mayúsculas: "1393 hen" → "1393HEN". */
const limpiarPlaca = (v: string) =>
    v
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 8);

interface FormularioControlProps {
    /** Registros ya cargados (del más nuevo al más viejo): dan la placa y el último kilometraje de referencia. */
    historial: RegistroVehiculo[];
    /** El chofer suele manejar el mismo vehículo: se completa la placa con la de su último registro. */
    prellenarPlaca?: boolean;
    onGuardado: () => void;
}

export const FormularioControl = ({ historial, prellenarPlaca, onGuardado }: FormularioControlProps) => {
    const [placa, setPlaca] = useState("");
    const placaEditada = useRef(false);
    const [km, setKm] = useState("");
    const [nivel, setNivel] = useState<number | null>(null);
    const [foto, setFoto] = useState<FotoLista | null>(null);
    const [intento, setIntento] = useState(false);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (prellenarPlaca && !placaEditada.current && historial[0]) setPlaca(historial[0].placa);
    }, [prellenarPlaca, historial]);

    const placaValida = /^[A-Z0-9]{5,8}$/.test(placa);
    const kmValido = /^\d{1,7}$/.test(km);
    const anterior = placaValida ? historial.find((r) => r.placa === placa) : undefined;
    const kmMenor = kmValido && anterior && Number(km) < anterior.kilometraje;

    const faltantes = [!placaValida && "placa", !kmValido && "kilometraje", !nivel && "nivel de combustible", !foto && "fotografía"].filter(
        Boolean,
    ) as string[];

    const guardar = async () => {
        setIntento(true);
        setError("");
        if (faltantes.length || !nivel || !foto) return;
        setGuardando(true);
        try {
            await svc.crear({ placa, kilometraje: Number(km), nivelCombustible: nivel, foto: foto.blob });
            toast.success("Registro guardado", `${placa} · ${formatoKm(Number(km))} km · combustible ${nivel}/5`);
            setKm("");
            setNivel(null);
            setFoto(null);
            setIntento(false);
            onGuardado();
        } catch (e) {
            setError(mensajeError(e, "No se pudo guardar el registro. Revisa tu conexión e intenta de nuevo."));
        } finally {
            setGuardando(false);
        }
    };

    const hintKm = () => {
        if (intento && !kmValido) return "Escribe el kilometraje que marca el tablero.";
        const partes: string[] = [];
        if (kmValido) partes.push(`${formatoKm(Number(km))} km`);
        if (anterior) partes.push(`${partes.length ? "último" : "Último"} registro: ${formatoKm(anterior.kilometraje)} km`);
        return partes.length ? partes.join(" · ") : "Tal como aparece en el tablero, sin puntos.";
    };

    const hintPlaca =
        !intento || placaValida ? undefined : placa ? "La placa lleva de 5 a 8 letras y números, por ejemplo 1393HEN." : "Escribe la placa del vehículo.";

    return (
        <form
            noValidate
            className="flex flex-col gap-5"
            onSubmit={(e) => {
                e.preventDefault();
                guardar();
            }}
        >
            <Input
                label="Placa"
                isRequired
                placeholder="Ej. 1393HEN"
                value={placa}
                onChange={(v) => {
                    placaEditada.current = true;
                    setPlaca(limpiarPlaca(v));
                }}
                autoComplete="off"
                spellCheck="false"
                maxLength={8}
                isInvalid={intento && !placaValida}
                hint={hintPlaca}
                isDisabled={guardando}
                inputClassName="font-mono uppercase tracking-wide"
            />

            <div className="flex flex-col gap-1.5">
                <Input
                    label="Kilometraje actual"
                    isRequired
                    placeholder="Ej. 123456"
                    inputMode="numeric"
                    autoComplete="off"
                    value={km}
                    onChange={(v) => setKm(v.replace(/\D/g, "").slice(0, 7))}
                    isInvalid={intento && !kmValido}
                    hint={hintKm()}
                    isDisabled={guardando}
                    inputClassName="tabular-nums"
                />
                {kmMenor && (
                    <p className="flex items-start gap-1.5 text-sm text-warning-primary">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        Es menor que el último registro de {placa}. Revisa el número antes de guardar.
                    </p>
                )}
            </div>

            <SelectorCombustible value={nivel} onChange={setNivel} isInvalid={intento && !nivel} />

            <CampoFoto value={foto} onChange={setFoto} isInvalid={intento && !foto} isDisabled={guardando} />

            <div className="flex flex-col gap-2">
                <Button type="submit" size="lg" iconLeading={Check} isLoading={guardando} showTextWhileLoading className="w-full">
                    {guardando ? "Guardando..." : "Registrar"}
                </Button>
                {(error || (intento && faltantes.length > 0)) && (
                    <p role="alert" className="flex items-start gap-1.5 text-sm text-error-primary">
                        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        {error || `Falta: ${faltantes.join(", ")}.`}
                    </p>
                )}
            </div>
        </form>
    );
};
