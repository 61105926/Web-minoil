import { useEffect, useState } from "react";
import { ImageX } from "@untitledui/icons";
import { LoadingIndicator } from "@/components/application/loading-indicator/loading-indicator";
import { Dialog, Modal, ModalOverlay } from "@/components/application/modals/modal";
import { Button } from "@/components/base/buttons/button";
import { CloseButton } from "@/components/base/buttons/close-button";
import svc, { type RegistroVehiculo } from "@/services/control-vehiculo.service";
import { formatoKm } from "./formulario-control";
import { IndicadorCombustible } from "./nivel-combustible";

export const formatoFecha = (iso: string) =>
    new Intl.DateTimeFormat("es-BO", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/La_Paz",
    }).format(new Date(iso));

/** Foto de un registro a pantalla completa; se descarga recién al abrirla. */
export const VisorFoto = ({ registro, onClose }: { registro: RegistroVehiculo | null; onClose: () => void }) => {
    // Se conserva el último registro para que el contenido no desaparezca durante la animación de cierre.
    const [mostrado, setMostrado] = useState(registro);
    const [url, setUrl] = useState<string | null>(null);
    const [error, setError] = useState(false);
    const [intento, setIntento] = useState(0);

    useEffect(() => {
        if (registro) setMostrado(registro);
    }, [registro]);

    useEffect(() => {
        if (!registro) return;
        let vigente = true;
        let creada: string | null = null;
        setUrl(null);
        setError(false);
        svc.foto(registro.id)
            .then((u) => {
                creada = u;
                if (vigente) setUrl(u);
                else URL.revokeObjectURL(u);
            })
            .catch(() => vigente && setError(true));
        return () => {
            vigente = false;
            if (creada) URL.revokeObjectURL(creada);
        };
    }, [registro, intento]);

    return (
        <ModalOverlay isOpen={!!registro} onOpenChange={(open) => !open && onClose()} isDismissable>
            <Modal className="max-w-3xl">
                <Dialog aria-label={mostrado ? `Foto del registro de ${mostrado.placa}` : "Foto del registro"}>
                    {mostrado && (
                        <div className="flex flex-col">
                            <div className="flex items-start justify-between gap-3 border-b border-secondary px-4 py-3 sm:px-5">
                                <div className="min-w-0">
                                    <p className="text-md font-semibold text-primary">
                                        <span className="font-mono">{mostrado.placa}</span> · {formatoKm(mostrado.kilometraje)} km
                                    </p>
                                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-tertiary">
                                        <span>{formatoFecha(mostrado.fecha)}</span>
                                        {mostrado.nombre && <span>{mostrado.nombre}</span>}
                                        <IndicadorCombustible nivel={mostrado.nivelCombustible} />
                                    </p>
                                </div>
                                <CloseButton size="md" onPress={onClose} />
                            </div>
                            <div className="flex min-h-64 items-center justify-center bg-secondary p-2 sm:p-4">
                                {url ? (
                                    <img
                                        src={url}
                                        alt={`Foto del registro de ${mostrado.placa}`}
                                        className="max-h-[70vh] w-auto max-w-full rounded-lg object-contain"
                                    />
                                ) : error ? (
                                    <div className="flex flex-col items-center gap-3 text-center">
                                        <ImageX className="size-6 text-fg-quaternary" aria-hidden="true" />
                                        <p className="text-sm text-tertiary">No se pudo cargar la foto.</p>
                                        <Button size="sm" color="secondary" onPress={() => setIntento((n) => n + 1)}>
                                            Reintentar
                                        </Button>
                                    </div>
                                ) : (
                                    <LoadingIndicator type="line-simple" size="sm" label="Cargando foto..." />
                                )}
                            </div>
                        </div>
                    )}
                </Dialog>
            </Modal>
        </ModalOverlay>
    );
};
