import { useEffect, useMemo, useState } from "react";
import { Edit01, Link03, Package, Plus, SearchLg, Trash01 } from "@untitledui/icons";
import { Buscador } from "@/components/app/buscador";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { BotonesExcel, VistaPreviaExcel, descargarPlantilla, leerExcel } from "@/components/app/importar-excel";
import { Paginacion } from "@/components/app/paginacion";
import { toast } from "@/components/app/toast";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { LoadingIndicator } from "@/components/application/loading-indicator/loading-indicator";
import { Dialog, Modal, ModalOverlay } from "@/components/application/modals/modal";
import { Badge } from "@/components/base/badges/badges";
import { Button } from "@/components/base/buttons/button";
import { ButtonUtility } from "@/components/base/buttons/button-utility";
import { CloseButton } from "@/components/base/buttons/close-button";
import { Input } from "@/components/base/input/input";
import { Label } from "@/components/base/input/label";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";
import svc, { type PlayerSap, type ProductoSAP, type TradeItem } from "@/services/categoria-relevamiento.service";
import { cx } from "@/utils/cx";
import { CANALES, type Canal, PAGE_SIZE, canalInfo, paginar, resolverNombreCompetidor, totalPaginas } from "./shared";

const RANGO = ["bg-utility-orange-500", "bg-utility-yellow-500", "bg-utility-yellow-400"];

/** Insignia P1/P2/P3 de un competidor. */
export const RangoCompetidor = ({ n, vacio }: { n: number; vacio?: boolean }) => (
    <span
        className={cx(
            "flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold",
            vacio ? "border border-dashed border-primary text-quaternary" : cx("text-white", RANGO[n - 1]),
        )}
    >
        P{n}
    </span>
);

const ASIG_COLUMNAS: Record<string, keyof PlayerSap> = {
    itemcode: "itemCode",
    codigo: "itemCode",
    codigoproducto: "itemCode",
    canal: "canal",
    players1: "players1",
    competidor1: "players1",
    player1: "players1",
    p1: "players1",
    players2: "players2",
    competidor2: "players2",
    player2: "players2",
    p2: "players2",
    players3: "players3",
    competidor3: "players3",
    player3: "players3",
    p3: "players3",
};

function mapearFila(fila: Record<string, unknown>): Partial<PlayerSap> {
    const out: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(fila)) {
        const campo = ASIG_COLUMNAS[k.toLowerCase().replace(/[^a-z0-9]/g, "")];
        if (campo) out[campo] = v !== null && v !== "" ? String(v).trim() : null;
    }
    if (!out.canal) out.canal = "ambos";
    return out as Partial<PlayerSap>;
}

const formVacio = (): PlayerSap => ({ itemCode: "", canal: "ambos", itemName: "", players1: null, players2: null, players3: null });

interface TabAsignacionProps {
    asignaciones: PlayerSap[];
    productos: ProductoSAP[];
    tradeItems: TradeItem[];
    cargando: boolean;
    recargar: () => Promise<void>;
}

export const TabAsignacion = ({ asignaciones, productos, tradeItems, cargando, recargar }: TabAsignacionProps) => {
    const [filtro, setFiltro] = useState("");
    const [page, setPage] = useState(1);
    const [form, setForm] = useState<PlayerSap | null>(null);
    const [editando, setEditando] = useState(false);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState("");
    const [aEliminar, setAEliminar] = useState<PlayerSap | null>(null);
    const [eliminando, setEliminando] = useState(false);
    const [filasExcel, setFilasExcel] = useState<Record<string, unknown>[] | null>(null);
    const [importando, setImportando] = useState(false);
    const [errorExcel, setErrorExcel] = useState("");

    const filtradas = useMemo(() => {
        const q = filtro.toLowerCase();
        return q ? asignaciones.filter((a) => a.itemCode.toLowerCase().includes(q) || (a.itemName ?? "").toLowerCase().includes(q)) : asignaciones;
    }, [asignaciones, filtro]);
    useEffect(() => setPage(1), [filtro]);

    const opcionesProductos = useMemo(() => productos.map((p) => ({ id: p.itemCode, label: p.itemName, supportingText: p.itemCode })), [productos]);
    const opcionesCompetidores = useMemo(
        () => tradeItems.map((t) => ({ id: t.codigo, label: t.nombre, supportingText: [t.codigo, t.mercado].filter(Boolean).join(" · ") })),
        [tradeItems],
    );

    const nombreCompetidor = (a: PlayerSap, n: 1 | 2 | 3) =>
        (n === 1 ? a.nombrePlayer1 : n === 2 ? a.nombrePlayer2 : a.nombrePlayer3) ?? resolverNombreCompetidor(a[`players${n}`], tradeItems);

    const abrir = (a: PlayerSap | null) => {
        setEditando(!!a);
        setError("");
        setForm(a ? { ...a } : formVacio());
    };

    const guardar = async () => {
        if (!form) return;
        if (!form.itemCode) return setError("Elige un producto.");
        setGuardando(true);
        setError("");
        try {
            await svc.upsertPlayerSap(form);
            setForm(null);
            toast.success(editando ? "Asignación actualizada" : "Asignación creada", form.itemName || form.itemCode);
            await recargar();
        } catch (e: any) {
            setError(e?.response?.data?.message ?? e?.message ?? "Error al guardar.");
        } finally {
            setGuardando(false);
        }
    };

    const eliminar = async () => {
        if (!aEliminar) return;
        setEliminando(true);
        try {
            await svc.deletePlayerSap(aEliminar.itemCode, aEliminar.canal);
            setAEliminar(null);
            toast.success("Asignación eliminada");
            await recargar();
        } catch {
            toast.error("No se pudo eliminar la asignación");
        } finally {
            setEliminando(false);
        }
    };

    const importar = async () => {
        if (!filasExcel) return;
        setImportando(true);
        setErrorExcel("");
        try {
            const items = filasExcel.map(mapearFila).filter((i) => i.itemCode);
            const r = await svc.importPlayerSap(items);
            setFilasExcel(null);
            toast.success("Importación completada", `${r.inserted} nuevas, ${r.updated} actualizadas`);
            await recargar();
        } catch (e: any) {
            setErrorExcel(e?.response?.data?.message ?? "Error al importar.");
        } finally {
            setImportando(false);
        }
    };

    const abrirExcel = async (file: File) => {
        try {
            const filas = await leerExcel(file);
            if (!filas.length) return toast.warning("El archivo no contiene datos");
            setErrorExcel("");
            setFilasExcel(filas);
        } catch {
            toast.error("No se pudo leer el archivo", "Debe ser .xlsx, .xls o .csv");
        }
    };

    const setPlayer = (n: 1 | 2 | 3, codigo: string | null) => form && setForm({ ...form, [`players${n}`]: codigo });

    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-3">
                <Input
                    className="min-w-60 flex-1"
                    icon={SearchLg}
                    aria-label="Buscar asignación"
                    placeholder="Buscar producto por código o nombre"
                    value={filtro}
                    onChange={setFiltro}
                />
                <BotonesExcel
                    onArchivo={abrirExcel}
                    onPlantilla={() =>
                        descargarPlantilla(
                            "plantilla_asignaciones.xlsx",
                            "Asignaciones",
                            [
                                ["itemCode", "canal", "players1", "players2", "players3"],
                                ["101069", "ambos", "10000698", "10000699", ""],
                                ["101070", "moderno", "10000698", "", ""],
                                ["101071", "tradicional", "10000699", "10000698", ""],
                            ],
                            [16, 14, 12, 12, 12],
                        )
                    }
                />
                <Button iconLeading={Plus} onPress={() => abrir(null)}>
                    Nueva asignación
                </Button>
            </div>

            {cargando ? (
                <div className="flex justify-center py-16">
                    <LoadingIndicator type="line-simple" size="md" label="Cargando asignaciones..." />
                </div>
            ) : filtradas.length === 0 ? (
                <EmptyState size="sm" className="py-12">
                    <EmptyState.Header pattern="none">
                        <EmptyState.FeaturedIcon icon={filtro ? SearchLg : Link03} color="gray" />
                    </EmptyState.Header>
                    <EmptyState.Content>
                        <EmptyState.Title>{filtro ? "Sin resultados" : "No hay asignaciones"}</EmptyState.Title>
                        <EmptyState.Description>
                            {filtro ? "Prueba con otro código o nombre." : "Vincula un producto Minoil con sus competidores directos."}
                        </EmptyState.Description>
                    </EmptyState.Content>
                    {!filtro && (
                        <EmptyState.Footer>
                            <Button iconLeading={Plus} onPress={() => abrir(null)}>
                                Nueva asignación
                            </Button>
                        </EmptyState.Footer>
                    )}
                </EmptyState>
            ) : (
                <>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {paginar(filtradas, page).map((a) => (
                            <div key={`${a.itemCode}-${a.canal}`} className="flex flex-col rounded-xl bg-primary shadow-xs ring-1 ring-secondary">
                                <div className="flex items-start gap-3 p-4">
                                    <div className="min-w-0 flex-1">
                                        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                            <Badge size="sm" type="modern" color="gray">
                                                <span className="font-mono">{a.itemCode}</span>
                                            </Badge>
                                            <Badge size="sm" type="pill-color" color={canalInfo(a.canal).color}>
                                                {canalInfo(a.canal).label}
                                            </Badge>
                                        </div>
                                        <p className="line-clamp-2 text-sm font-semibold text-primary" title={a.itemName}>
                                            {a.itemName || "—"}
                                        </p>
                                    </div>
                                    <div className="flex shrink-0 gap-0.5">
                                        <ButtonUtility size="xs" color="tertiary" icon={Edit01} tooltip="Editar" onPress={() => abrir(a)} />
                                        <ButtonUtility size="xs" color="tertiary" icon={Trash01} tooltip="Eliminar" onPress={() => setAEliminar(a)} />
                                    </div>
                                </div>
                                <ul className="flex flex-col gap-2 border-t border-secondary px-4 py-3">
                                    {([1, 2, 3] as const).map((n) => {
                                        const codigo = a[`players${n}`];
                                        return (
                                            <li key={n} className="flex min-w-0 items-center gap-2">
                                                <RangoCompetidor n={n} vacio={!codigo} />
                                                {codigo ? (
                                                    <>
                                                        <span className="w-16 shrink-0 font-mono text-xs text-quaternary">{codigo}</span>
                                                        <span className="truncate text-sm text-secondary">{nombreCompetidor(a, n)}</span>
                                                    </>
                                                ) : (
                                                    <span className="text-sm text-quaternary">Sin asignar</span>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        ))}
                    </div>
                    <Paginacion page={page} total={totalPaginas(filtradas.length)} items={filtradas.length} pageSize={PAGE_SIZE} onChange={setPage} />
                </>
            )}

            {/* Modal nueva / editar asignación */}
            <ModalOverlay isOpen={!!form} onOpenChange={(open) => !open && !guardando && setForm(null)} isDismissable={!guardando}>
                <Modal className="max-w-lg">
                    <Dialog aria-label={editando ? "Editar asignación" : "Nueva asignación"}>
                        {form && (
                            <div className="w-full">
                                <div className="relative flex items-start gap-4 border-b border-secondary p-5">
                                    <FeaturedIcon color="brand" theme="light" size="md" icon={Link03} />
                                    <div className="pr-8">
                                        <h2 className="text-lg font-semibold text-primary">{editando ? "Editar asignación" : "Nueva asignación"}</h2>
                                        <p className="text-sm text-tertiary">Vincula el producto con sus competidores directos.</p>
                                    </div>
                                    <CloseButton onPress={() => setForm(null)} size="lg" className="absolute top-3 right-3" />
                                </div>

                                <div className="flex flex-col gap-5 p-5">
                                    {editando ? (
                                        <div className="flex items-center gap-3 rounded-lg bg-secondary p-3 ring-1 ring-secondary ring-inset">
                                            <FeaturedIcon color="gray" theme="modern" size="md" icon={Package} />
                                            <div className="min-w-0">
                                                <p className="font-mono text-xs text-tertiary">{form.itemCode}</p>
                                                <p className="truncate text-sm font-semibold text-primary">{form.itemName}</p>
                                            </div>
                                        </div>
                                    ) : (
                                        <Buscador
                                            label="Producto Minoil"
                                            placeholder="Buscar producto SAP"
                                            opciones={opcionesProductos}
                                            value={form.itemCode || null}
                                            onChange={(id) =>
                                                setForm({ ...form, itemCode: id ?? "", itemName: productos.find((p) => p.itemCode === id)?.itemName ?? "" })
                                            }
                                            isInvalid={!!error && !form.itemCode}
                                        />
                                    )}

                                    <div className="flex flex-col gap-1.5">
                                        <Label>Canal</Label>
                                        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Canal">
                                            {CANALES.map((c) => (
                                                <button
                                                    key={c.id}
                                                    type="button"
                                                    role="radio"
                                                    aria-checked={form.canal === c.id}
                                                    onClick={() => setForm({ ...form, canal: c.id as Canal })}
                                                    className={cx(
                                                        "rounded-lg px-3 py-2 text-sm font-semibold shadow-xs ring-1 outline-focus-ring transition duration-100 ease-linear ring-inset focus-visible:outline-2 focus-visible:outline-offset-2",
                                                        form.canal === c.id
                                                            ? "bg-brand-primary_alt text-brand-secondary ring-2 ring-brand"
                                                            : "bg-primary text-secondary ring-primary hover:bg-primary_hover",
                                                    )}
                                                >
                                                    {c.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="flex flex-col gap-2">
                                        <Label>Competidores asignados</Label>
                                        {([1, 2, 3] as const).map((n) => (
                                            <div key={n} className="flex items-center gap-3">
                                                <RangoCompetidor n={n} />
                                                <div className="min-w-0 flex-1">
                                                    <Buscador
                                                        aria-label={`Competidor P${n}`}
                                                        placeholder={`Buscar competidor P${n}`}
                                                        opciones={opcionesCompetidores}
                                                        value={form[`players${n}`]}
                                                        onChange={(id) => setPlayer(n, id)}
                                                    />
                                                </div>
                                                {form[`players${n}`] && (
                                                    <ButtonUtility
                                                        size="xs"
                                                        color="tertiary"
                                                        icon={Trash01}
                                                        tooltip={`Quitar P${n}`}
                                                        onPress={() => setPlayer(n, null)}
                                                    />
                                                )}
                                            </div>
                                        ))}
                                    </div>

                                    {error && <p className="text-sm text-error-primary">{error}</p>}
                                </div>

                                <div className="flex justify-end gap-3 border-t border-secondary p-4">
                                    <Button color="secondary" isDisabled={guardando} onPress={() => setForm(null)}>
                                        Cancelar
                                    </Button>
                                    <Button isLoading={guardando} showTextWhileLoading onPress={guardar}>
                                        {editando ? "Guardar cambios" : "Guardar asignación"}
                                    </Button>
                                </div>
                            </div>
                        )}
                    </Dialog>
                </Modal>
            </ModalOverlay>

            <ConfirmDialog
                isOpen={!!aEliminar}
                onOpenChange={(open) => !open && setAEliminar(null)}
                title="¿Eliminar la asignación?"
                description={aEliminar ? `Los competidores se desvincularán de ${aEliminar.itemName || aEliminar.itemCode}.` : undefined}
                confirmLabel="Eliminar"
                icon={Trash01}
                isLoading={eliminando}
                onConfirm={eliminar}
            />

            <VistaPreviaExcel
                filas={filasExcel}
                titulo="Importar asignaciones desde Excel"
                textoConfirmar={`Importar ${filasExcel?.length ?? 0} asignaciones`}
                error={errorExcel}
                importando={importando}
                onClose={() => setFilasExcel(null)}
                onConfirm={importar}
            />
        </div>
    );
};
