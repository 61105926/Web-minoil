import { useRef } from "react";
import { Download01, FileCheck02, Upload01 } from "@untitledui/icons";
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

/** Botones "Plantilla" e "Importar Excel" de una barra de herramientas. */
export const BotonesExcel = ({ onPlantilla, onArchivo }: { onPlantilla: () => void; onArchivo: (file: File) => void }) => {
    const input = useRef<HTMLInputElement>(null);
    return (
        <>
            <Button color="secondary" iconLeading={Download01} onPress={onPlantilla}>
                Plantilla
            </Button>
            <Button color="secondary" iconLeading={Upload01} onPress={() => input.current?.click()}>
                Importar Excel
            </Button>
            <input
                ref={input}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) onArchivo(file);
                }}
            />
        </>
    );
};

interface VistaPreviaExcelProps {
    filas: Record<string, unknown>[] | null;
    titulo: string;
    textoConfirmar: string;
    error?: string;
    importando?: boolean;
    onClose: () => void;
    onConfirm: () => void;
}

/** Modal con las primeras 50 filas del archivo para revisar antes de importar. */
export const VistaPreviaExcel = ({ filas, titulo, textoConfirmar, error, importando, onClose, onConfirm }: VistaPreviaExcelProps) => {
    const encabezados = Object.keys(filas?.[0] ?? {});
    return (
        <ModalOverlay isOpen={!!filas} onOpenChange={(open) => !open && !importando && onClose()} isDismissable={!importando}>
            <Modal className="max-w-3xl">
                <Dialog aria-label={titulo}>
                    <div className="flex max-h-[80vh] w-full flex-col">
                        <div className="relative flex items-start gap-4 border-b border-secondary p-5">
                            <FeaturedIcon color="brand" theme="light" size="md" icon={FileCheck02} />
                            <div className="min-w-0 flex-1 pr-8">
                                <h2 className="text-lg font-semibold text-primary">{titulo}</h2>
                                <p className="text-sm text-tertiary">{filas?.length ?? 0} filas detectadas. Revisa antes de confirmar.</p>
                            </div>
                            <CloseButton onPress={onClose} size="lg" className="absolute top-3 right-3" />
                        </div>
                        <div className="flex-1 overflow-auto p-4">
                            <table className="w-full border-collapse text-xs">
                                <thead>
                                    <tr className="bg-secondary">
                                        {encabezados.map((h) => (
                                            <th key={h} className="border border-secondary px-2 py-1.5 text-left font-semibold text-tertiary">
                                                {h}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {(filas ?? []).slice(0, 50).map((fila, i) => (
                                        <tr key={i}>
                                            {encabezados.map((h) => (
                                                <td key={h} className="max-w-36 truncate border border-secondary px-2 py-1 text-secondary">
                                                    {String(fila[h] ?? "")}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            {(filas?.length ?? 0) > 50 && <p className="mt-2 text-center text-xs text-tertiary">Mostrando 50 de {filas?.length} filas</p>}
                        </div>
                        {error && <p className="px-5 pb-2 text-sm text-error-primary">{error}</p>}
                        <div className="flex justify-end gap-3 border-t border-secondary p-4">
                            <Button color="secondary" isDisabled={importando} onPress={onClose}>
                                Cancelar
                            </Button>
                            <Button isLoading={importando} showTextWhileLoading onPress={onConfirm}>
                                {textoConfirmar}
                            </Button>
                        </div>
                    </div>
                </Dialog>
            </Modal>
        </ModalOverlay>
    );
};
