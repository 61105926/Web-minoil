import { useState } from "react";
import { Download01, FileCheck02, Upload01 } from "@untitledui/icons";
import { FileUpload } from "@/components/application/file-upload/file-upload-base";
import { Dialog, Modal, ModalOverlay } from "@/components/application/modals/modal";
import { Button } from "@/components/base/buttons/button";
import { CloseButton } from "@/components/base/buttons/close-button";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";

/** Lee la primera hoja de un .xlsx/.xls/.csv como filas { encabezado: valor }. xlsx se carga solo al usarlo. */
export async function leerExcel(file: File): Promise<Record<string, unknown>[]> {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "" });
}

/** Descarga una plantilla .xlsx con encabezados y filas de ejemplo. */
export async function descargarPlantilla(nombreArchivo: string, hoja: string, filas: (string | number)[][], anchos: number[]) {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet(filas);
    ws["!cols"] = anchos.map((wch) => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, hoja);
    XLSX.writeFile(wb, nombreArchivo);
}

interface ImportarExcelProps {
    /** Título del modal, p. ej. "Importar asignaciones". */
    titulo: string;
    /** Columnas esperadas, para orientar al usuario. */
    columnas: string;
    onPlantilla: () => void;
    /**
     * Recibe las filas leídas y las importa. Devuelve el texto del aviso de éxito
     * (p. ej. "3 nuevas, 1 actualizada"); si falla, lanza un Error con el mensaje a mostrar.
     */
    onImportar: (filas: Record<string, unknown>[]) => Promise<string>;
    onImportado: (resumen: string) => void;
}

/**
 * Botones "Plantilla" e "Importar Excel". El segundo abre un modal con zona para arrastrar
 * el archivo (FileUpload de Untitled UI), muestra una vista previa y confirma la importación.
 */
export const ImportarExcel = ({ titulo, columnas, onPlantilla, onImportar, onImportado }: ImportarExcelProps) => {
    const [abierto, setAbierto] = useState(false);
    const [archivo, setArchivo] = useState<File | null>(null);
    const [filas, setFilas] = useState<Record<string, unknown>[] | null>(null);
    const [error, setError] = useState("");
    const [importando, setImportando] = useState(false);

    const cerrar = () => {
        if (importando) return;
        setAbierto(false);
        setArchivo(null);
        setFilas(null);
        setError("");
    };

    const elegir = async (files: FileList) => {
        const file = files[0];
        if (!file) return;
        setError("");
        setArchivo(file);
        setFilas(null);
        try {
            const datos = await leerExcel(file);
            if (!datos.length) setError("El archivo no contiene filas con datos.");
            else setFilas(datos);
        } catch {
            setError("No se pudo leer el archivo. Debe ser .xlsx, .xls o .csv.");
        }
    };

    const confirmar = async () => {
        if (!filas) return;
        setImportando(true);
        setError("");
        try {
            const resumen = await onImportar(filas);
            setImportando(false);
            cerrar();
            onImportado(resumen);
        } catch (e) {
            setError(e instanceof Error ? e.message : "Error al importar.");
            setImportando(false);
        }
    };

    const encabezados = Object.keys(filas?.[0] ?? {});

    return (
        <>
            <Button color="secondary" iconLeading={Download01} onPress={onPlantilla}>
                Plantilla
            </Button>
            <Button color="secondary" iconLeading={Upload01} onPress={() => setAbierto(true)}>
                Importar Excel
            </Button>

            <ModalOverlay isOpen={abierto} onOpenChange={(open) => !open && cerrar()} isDismissable={!importando}>
                <Modal className={filas ? "max-w-3xl" : "max-w-lg"}>
                    <Dialog aria-label={titulo}>
                        <div className="flex max-h-[85vh] w-full flex-col">
                            <div className="relative flex items-start gap-4 border-b border-secondary p-5">
                                <FeaturedIcon color="brand" theme="light" size="md" icon={FileCheck02} />
                                <div className="min-w-0 flex-1 pr-8">
                                    <h2 className="text-lg font-semibold text-primary">{titulo}</h2>
                                    <p className="text-sm text-tertiary">
                                        {filas ? `${filas.length} filas detectadas. Revisa antes de confirmar.` : `Columnas: ${columnas}.`}
                                    </p>
                                </div>
                                <CloseButton onPress={cerrar} size="lg" className="absolute top-3 right-3" />
                            </div>

                            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-5">
                                <FileUpload.Root>
                                    <FileUpload.DropZone
                                        accept=".xlsx,.xls,.csv"
                                        hint="Excel (.xlsx, .xls) o CSV, hasta 10 MB"
                                        maxSize={10 * 1024 * 1024}
                                        onDropFiles={elegir}
                                        onDropUnacceptedFiles={() => setError("Solo se aceptan archivos .xlsx, .xls o .csv.")}
                                        onSizeLimitExceed={() => setError("El archivo supera los 10 MB.")}
                                    />
                                    {archivo && (
                                        <FileUpload.List>
                                            <FileUpload.ListItemProgressFill
                                                name={archivo.name}
                                                size={archivo.size}
                                                progress={filas || error ? 100 : 60}
                                                failed={!!error && !filas}
                                                type="xls"
                                                onDelete={() => {
                                                    setArchivo(null);
                                                    setFilas(null);
                                                    setError("");
                                                }}
                                            />
                                        </FileUpload.List>
                                    )}
                                </FileUpload.Root>

                                {filas && (
                                    <div className="overflow-auto rounded-lg ring-1 ring-secondary">
                                        <table className="w-full border-collapse text-xs">
                                            <thead>
                                                <tr className="bg-secondary">
                                                    {encabezados.map((h) => (
                                                        <th
                                                            key={h}
                                                            className="border-b border-secondary px-2 py-1.5 text-left font-semibold whitespace-nowrap text-tertiary"
                                                        >
                                                            {h}
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-secondary">
                                                {filas.slice(0, 50).map((fila, i) => (
                                                    <tr key={i}>
                                                        {encabezados.map((h) => (
                                                            <td key={h} className="max-w-36 truncate px-2 py-1 text-secondary">
                                                                {String(fila[h] ?? "")}
                                                            </td>
                                                        ))}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                        {filas.length > 50 && <p className="py-2 text-center text-xs text-tertiary">Mostrando 50 de {filas.length} filas</p>}
                                    </div>
                                )}

                                {error && <p className="text-sm text-error-primary">{error}</p>}
                            </div>

                            <div className="flex items-center justify-end gap-3 border-t border-secondary p-4">
                                <div className="flex gap-3">
                                    <Button color="secondary" isDisabled={importando} onPress={cerrar}>
                                        Cancelar
                                    </Button>
                                    <Button isDisabled={!filas} isLoading={importando} showTextWhileLoading onPress={confirmar}>
                                        {filas ? `Importar ${filas.length} filas` : "Importar"}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </Dialog>
                </Modal>
            </ModalOverlay>
        </>
    );
};
