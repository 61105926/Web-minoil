import { useEffect, useId, useRef, useState } from "react";
import { Camera01, RefreshCcw01, Trash01 } from "@untitledui/icons";
import { LoadingIndicator } from "@/components/application/loading-indicator/loading-indicator";
import { Button } from "@/components/base/buttons/button";
import { HintText } from "@/components/base/input/hint-text";
import { comprimirImagen, tamanoLegible } from "@/utils/comprimir-imagen";
import { cx } from "@/utils/cx";

export interface FotoLista {
    blob: Blob;
    /** Peso de la foto original, para mostrar cuánto se ahorró. */
    bytesOriginal: number;
}

interface CampoFotoProps {
    value: FotoLista | null;
    onChange: (foto: FotoLista | null) => void;
    isInvalid?: boolean;
    isDisabled?: boolean;
}

/**
 * Foto obligatoria: en el celular abre la cámara o la galería; la imagen se comprime en el navegador
 * (lado mayor 1600 px, < ~900 KB) antes de subirla, porque el servidor acepta hasta 2 MB.
 */
export const CampoFoto = ({ value, onChange, isInvalid, isDisabled }: CampoFotoProps) => {
    const input = useRef<HTMLInputElement>(null);
    const idLabel = useId();
    const [procesando, setProcesando] = useState(false);
    const [error, setError] = useState("");
    const [vistaPrevia, setVistaPrevia] = useState<string | null>(null);

    useEffect(() => {
        if (!value) return setVistaPrevia(null);
        const url = URL.createObjectURL(value.blob);
        setVistaPrevia(url);
        return () => URL.revokeObjectURL(url);
    }, [value]);

    const elegir = () => {
        if (input.current) input.current.value = "";
        input.current?.click();
    };

    const alElegir = async (archivo: File | undefined) => {
        if (!archivo) return;
        setError("");
        if (!archivo.type.startsWith("image/") && archivo.type !== "") {
            setError("El archivo debe ser una imagen (JPG, PNG o WebP).");
            return;
        }
        setProcesando(true);
        try {
            const { blob } = await comprimirImagen(archivo);
            onChange({ blob, bytesOriginal: archivo.size });
        } catch (e) {
            setError(e instanceof Error ? e.message : "No se pudo procesar la foto.");
        } finally {
            setProcesando(false);
        }
    };

    const mensaje = error || (isInvalid && !value ? "Agrega una fotografía." : "");

    return (
        <div className="flex flex-col gap-1.5" role="group" aria-labelledby={idLabel}>
            <span id={idLabel} className="flex items-center gap-0.5 text-sm font-medium text-secondary">
                Fotografía
                <span className="text-brand-tertiary" aria-hidden="true">
                    *
                </span>
            </span>

            <input
                ref={input}
                type="file"
                accept="image/*"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => alElegir(e.target.files?.[0])}
            />

            {value && vistaPrevia ? (
                <div className="flex flex-col gap-3 rounded-xl p-3 ring-1 ring-secondary ring-inset">
                    <img src={vistaPrevia} alt="Vista previa de la fotografía" className="aspect-4/3 w-full rounded-lg bg-secondary object-contain" />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-tertiary">
                            <span className="font-medium text-secondary">{tamanoLegible(value.blob.size)}</span>
                            {value.bytesOriginal > value.blob.size && <> · antes {tamanoLegible(value.bytesOriginal)}</>}
                        </p>
                        <div className="flex gap-2">
                            <Button size="sm" color="secondary" iconLeading={RefreshCcw01} onPress={elegir} isDisabled={isDisabled || procesando}>
                                Cambiar
                            </Button>
                            <Button
                                size="sm"
                                color="tertiary-destructive"
                                iconLeading={Trash01}
                                onPress={() => onChange(null)}
                                isDisabled={isDisabled || procesando}
                                aria-label="Quitar fotografía"
                            />
                        </div>
                    </div>
                </div>
            ) : (
                <button
                    type="button"
                    onClick={elegir}
                    disabled={isDisabled || procesando}
                    aria-describedby={mensaje ? `${idLabel}-error` : undefined}
                    className={cx(
                        "flex min-h-36 w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-4 py-6 text-center outline-focus-ring transition duration-100 ease-linear focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
                        mensaje ? "border-error bg-primary" : "border-primary bg-primary hover:bg-primary_hover",
                    )}
                >
                    {procesando ? (
                        <LoadingIndicator type="line-simple" size="sm" label="Comprimiendo foto..." />
                    ) : (
                        <>
                            <span className="flex size-10 items-center justify-center rounded-lg bg-primary shadow-xs ring-1 ring-secondary ring-inset">
                                <Camera01 className="size-5 text-fg-secondary" aria-hidden="true" />
                            </span>
                            <span className="flex flex-col gap-0.5">
                                <span className="text-sm font-semibold text-brand-secondary">Tomar o elegir foto</span>
                                <span className="text-xs text-tertiary">Se comprime antes de enviarla (máximo 2 MB).</span>
                            </span>
                        </>
                    )}
                </button>
            )}

            {mensaje && (
                <HintText isInvalid id={`${idLabel}-error`}>
                    {mensaje}
                </HintText>
            )}
        </div>
    );
};
