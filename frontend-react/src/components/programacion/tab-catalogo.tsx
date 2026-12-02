import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, Edit01, Hash01, Package, Plus, SearchLg, Trash01 } from "@untitledui/icons";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EsqueletoTarjetas } from "@/components/app/esqueleto";
import { ImportarExcel, descargarPlantilla } from "@/components/app/importar-excel";
import { MenuAcciones } from "@/components/app/menu-acciones";
import { Paginacion } from "@/components/app/paginacion";
import { toast } from "@/components/app/toast";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { Badge } from "@/components/base/badges/badges";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";
import svc, { type TradeItem } from "@/services/categoria-relevamiento.service";
import { PAGE_SIZE, paginar, totalPaginas } from "./shared";

const COLUMNAS: Record<string, keyof TradeItem> = {
    idproducto: "idProducto",
    nombre: "nombre",
    rubro: "rubro",
    grupo: "grupo",
    subgrupo: "subgrupo",
    clase: "clase",
    subclase: "subclase",
    codigo: "codigo",
    mercado: "mercado",
    estado: "estado",
    pesoneto: "pesoNeto",
};

function mapearFila(fila: Record<string, unknown>): Partial<TradeItem> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fila)) {
        const campo = COLUMNAS[k.toLowerCase().replace(/[^a-z]/g, "")];
        if (campo) out[campo] = v !== "" && v !== null ? v : null;
    }
    return out as Partial<TradeItem>;
}

type FormCompetidor = Record<
    "codigo" | "idProducto" | "nombre" | "rubro" | "grupo" | "subgrupo" | "clase" | "subclase" | "mercado" | "estado" | "pesoNeto",
    string
>;

const formVacio = (): FormCompetidor => ({
    codigo: "",
    idProducto: "",
    nombre: "",
    rubro: "",
    grupo: "",
    subgrupo: "",
    clase: "",
    subclase: "",
    mercado: "",
    estado: "",
    pesoNeto: "",
});

const aForm = (t: TradeItem): FormCompetidor =>
    Object.fromEntries(Object.keys(formVacio()).map((k) => [k, t[k as keyof TradeItem] == null ? "" : String(t[k as keyof TradeItem])])) as FormCompetidor;

const aTradeItem = (f: FormCompetidor): TradeItem => {
    const nulo = (v: string) => (v.trim() === "" ? null : v.trim());
    const peso = f.pesoNeto.trim() === "" ? null : Number(f.pesoNeto.replace(",", "."));
    return {
        codigo: f.codigo.trim(),
        nombre: f.nombre.trim(),
        idProducto: nulo(f.idProducto),
        rubro: nulo(f.rubro),
        grupo: nulo(f.grupo),
        subgrupo: nulo(f.subgrupo),
        clase: nulo(f.clase),
        subclase: nulo(f.subclase),
        mercado: nulo(f.mercado),
        // El backend guarda lo que venga; se mantiene el texto ingresado como en la versión anterior.
        estado: nulo(f.estado) as unknown as boolean | null,
        pesoNeto: peso !== null && Number.isFinite(peso) ? peso : null,
    };
};

const activo = (estado: unknown) => {
    const s = String(estado ?? "").toLowerCase();
    return s === "1" || s === "true" || s.includes("activ") ? !s.includes("inactiv") : false;
};

/** Bloque titulado del formulario (definido fuera del componente para que los campos no pierdan el foco). */
const Seccion = ({ titulo, opcional, children }: { titulo: string; opcional?: boolean; children: ReactNode }) => (
    <section className="flex flex-col gap-3">
        <p className="text-sm font-semibold text-secondary">
            {titulo}
            {opcional && <span className="font-normal text-tertiary"> (opcional)</span>}
        </p>
        {children}
    </section>
);

interface TabCatalogoProps {
    tradeItems: TradeItem[];
    cargando?: boolean;
    recargar: () => Promise<void>;
}

export const TabCatalogo = ({ tradeItems, cargando, recargar }: TabCatalogoProps) => {
    const [form, setForm] = useState<FormCompetidor>(formVacio);
    const [editando, setEditando] = useState<TradeItem | null>(null);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState("");
    const [intento, setIntento] = useState(false);
    const [filtro, setFiltro] = useState("");
    const [page, setPage] = useState(1);
    const [aEliminar, setAEliminar] = useState<TradeItem | null>(null);
    const [eliminando, setEliminando] = useState(false);
    const formRef = useRef<HTMLDivElement>(null);

    const filtrados = useMemo(() => {
        const q = filtro.toLowerCase();
        if (!q) return tradeItems;
        return tradeItems.filter((t) =>
            [t.codigo, t.nombre, t.rubro, t.mercado, t.grupo].some((v) =>
                String(v ?? "")
                    .toLowerCase()
                    .includes(q),
            ),
        );
    }, [tradeItems, filtro]);
    useEffect(() => setPage(1), [filtro]);

    const campo = (k: keyof FormCompetidor) => ({ value: form[k], onChange: (v: string) => setForm((f) => ({ ...f, [k]: v })) });

    const cancelar = () => {
        setEditando(null);
        setForm(formVacio());
        setError("");
        setIntento(false);
    };

    const editar = (t: TradeItem) => {
        setEditando(t);
        setForm(aForm(t));
        setError("");
        setIntento(false);
        formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    const guardar = async () => {
        setIntento(true);
        setError("");
        if (!form.codigo.trim()) return setError("El código es obligatorio.");
        if (!form.nombre.trim()) return setError("El nombre es obligatorio.");
        setGuardando(true);
        try {
            const datos = aTradeItem(form);
            if (editando) await svc.updateTradeItem(editando.id!, datos);
            else await svc.createTradeItem(datos);
            toast.success(editando ? "Competidor actualizado" : "Competidor agregado", datos.nombre);
            cancelar();
            await recargar();
        } catch (e: any) {
            setError(e?.response?.data?.message ?? "Error al guardar.");
        } finally {
            setGuardando(false);
        }
    };

    const eliminar = async () => {
        if (!aEliminar) return;
        setEliminando(true);
        try {
            await svc.deleteTradeItem(aEliminar.id!);
            setAEliminar(null);
            toast.success("Competidor eliminado");
            await recargar();
        } catch {
            toast.error("No se pudo eliminar el competidor");
        } finally {
            setEliminando(false);
        }
    };

    const importar = async (filas: Record<string, unknown>[]) => {
        const items = filas.map(mapearFila).filter((i) => i.codigo || i.nombre);
        if (!items.length) throw new Error("Ninguna fila tiene las columnas codigo o Nombre.");
        try {
            const r = await svc.importTradeItems(items);
            await recargar();
            return `${r.inserted} nuevos, ${r.updated} actualizados`;
        } catch (e: any) {
            throw new Error(e?.response?.data?.message ?? "Error al importar.");
        }
    };

    return (
        <div className="flex flex-col gap-6">
            {/* Formulario */}
            <div ref={formRef} className="scroll-mt-6 overflow-hidden rounded-xl bg-primary shadow-xs ring-1 ring-secondary">
                <div className="flex items-center gap-4 border-b border-secondary p-5">
                    <FeaturedIcon color="brand" theme="light" size="md" icon={editando ? Edit01 : Plus} />
                    <div className="min-w-0 flex-1">
                        <p className="text-md font-semibold text-primary">{editando ? "Editar competidor" : "Nuevo competidor"}</p>
                        <p className="text-sm text-tertiary">Código único, nombre y clasificación del producto competidor.</p>
                    </div>
                    {editando && (
                        <Badge size="md" type="modern" color="gray">
                            <span className="font-mono">{editando.codigo}</span>
                        </Badge>
                    )}
                </div>

                <div className="flex flex-col gap-6 p-5">
                    <Seccion titulo="Identidad">
                        <div className="grid gap-4 sm:grid-cols-4">
                            <Input
                                label="Código"
                                isRequired
                                icon={Hash01}
                                placeholder="Ej: 10001038"
                                isInvalid={intento && !form.codigo.trim()}
                                {...campo("codigo")}
                            />
                            <Input label="ID producto" placeholder="Ej: A00001" {...campo("idProducto")} />
                            <Input
                                className="sm:col-span-2"
                                label="Nombre"
                                isRequired
                                placeholder="Nombre del producto competidor"
                                isInvalid={intento && !form.nombre.trim()}
                                {...campo("nombre")}
                            />
                        </div>
                    </Seccion>

                    <Seccion titulo="Clasificación" opcional>
                        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                            <Input label="Rubro" placeholder="Ej: A&B" {...campo("rubro")} />
                            <Input label="Grupo" placeholder="Ej: Alimentos" {...campo("grupo")} />
                            <Input label="Subgrupo" {...campo("subgrupo")} />
                            <Input label="Clase" {...campo("clase")} />
                            <Input label="Subclase" {...campo("subclase")} />
                        </div>
                    </Seccion>

                    <Seccion titulo="Detalles" opcional>
                        <div className="grid gap-4 sm:grid-cols-3">
                            <Input label="Mercado" placeholder="Ej: M" {...campo("mercado")} />
                            <Input label="Estado" placeholder="Activo / Inactivo" {...campo("estado")} />
                            <Input label="Peso neto (kg)" placeholder="0.00" inputMode="decimal" {...campo("pesoNeto")} />
                        </div>
                    </Seccion>

                    <div className="flex flex-col-reverse items-stretch gap-3 border-t border-secondary pt-4 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-sm text-error-primary">{error}</p>
                        <div className="flex gap-3">
                            {editando && (
                                <Button color="secondary" isDisabled={guardando} onPress={cancelar}>
                                    Cancelar
                                </Button>
                            )}
                            <Button iconLeading={Check} isLoading={guardando} showTextWhileLoading onPress={guardar}>
                                {editando ? "Guardar cambios" : "Agregar competidor"}
                            </Button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Lista */}
            <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                        <h2 className="text-lg font-semibold text-primary">Competidores registrados</h2>
                        <Badge size="sm" type="pill-color" color="brand">
                            {filtrados.length}
                        </Badge>
                    </div>
                    <div className="ml-auto flex flex-wrap items-center gap-3">
                        <Input
                            className="w-56"
                            icon={SearchLg}
                            aria-label="Buscar competidor"
                            placeholder="Buscar competidor"
                            value={filtro}
                            onChange={setFiltro}
                        />
                        <ImportarExcel
                            titulo="Importar competidores"
                            columnas="IdProducto, Nombre, rubro, grupo, subgrupo, clase, subclase, codigo, mercado, Estado, PesoNeto"
                            onImportar={importar}
                            onImportado={(resumen) => toast.success("Importación completada", resumen)}
                            onPlantilla={() =>
                                descargarPlantilla(
                                    "plantilla_competidores.xlsx",
                                    "Competidores",
                                    [
                                        ["IdProducto", "Nombre", "rubro", "grupo", "subgrupo", "clase", "subclase", "codigo", "mercado", "Estado", "PesoNeto"],
                                        [
                                            24087,
                                            "FIDEO GUSTOSO MOD31 LINGUINE 400G",
                                            "A&B",
                                            "ALIMENTOS",
                                            "BASICOS",
                                            "PASTAS",
                                            "TRANSITORIOS",
                                            "10001038",
                                            "M",
                                            1,
                                            0,
                                        ],
                                        [
                                            488011,
                                            "VINAGRE ALCOHOL CASTELO TINTO 750ML",
                                            "A&B",
                                            "ALIMENTOS",
                                            "BASICOS",
                                            "VINAGRES",
                                            "TRANSITORIOS",
                                            "10002396",
                                            "M",
                                            1,
                                            0,
                                        ],
                                    ],
                                    [12, 42, 8, 12, 12, 12, 14, 12, 8, 8, 10],
                                )
                            }
                        />
                    </div>
                </div>

                {cargando ? (
                    <EsqueletoTarjetas />
                ) : filtrados.length === 0 ? (
                    <div className="rounded-xl bg-primary py-12 shadow-xs ring-1 ring-secondary">
                        <EmptyState size="sm">
                            <EmptyState.Header pattern="none">
                                <EmptyState.FeaturedIcon icon={filtro ? SearchLg : Package} color="gray" />
                            </EmptyState.Header>
                            <EmptyState.Content>
                                <EmptyState.Title>{filtro ? "Sin resultados" : "Sin competidores registrados"}</EmptyState.Title>
                                <EmptyState.Description>
                                    {filtro ? "Prueba con otro término." : "Agrega el primero con el formulario de arriba o importa un Excel."}
                                </EmptyState.Description>
                            </EmptyState.Content>
                        </EmptyState>
                    </div>
                ) : (
                    <>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                            {paginar(filtrados, page).map((t) => (
                                <div key={t.id ?? t.codigo} className="flex flex-col rounded-xl bg-primary shadow-xs ring-1 ring-secondary">
                                    <div className="flex items-start gap-3 p-4">
                                        <div className="min-w-0 flex-1">
                                            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                                <Badge size="sm" type="modern" color="gray">
                                                    <span className="font-mono">{t.codigo}</span>
                                                </Badge>
                                                {t.estado != null && String(t.estado) !== "" && (
                                                    <Badge size="sm" type="pill-color" color={activo(t.estado) ? "success" : "error"}>
                                                        {activo(t.estado) ? "Activo" : "Inactivo"}
                                                    </Badge>
                                                )}
                                                {t.mercado && (
                                                    <Badge size="sm" type="pill-color" color="gray">
                                                        {t.mercado}
                                                    </Badge>
                                                )}
                                            </div>
                                            <p className="text-sm font-semibold text-primary">{t.nombre}</p>
                                            {t.idProducto && <p className="mt-0.5 font-mono text-xs text-tertiary">ID: {t.idProducto}</p>}
                                        </div>
                                        <MenuAcciones
                                            label={`Acciones de ${t.codigo}`}
                                            acciones={[
                                                { id: "editar", label: "Editar", icon: Edit01, onAction: () => editar(t) },
                                                { id: "eliminar", label: "Eliminar", icon: Trash01, onAction: () => setAEliminar(t) },
                                            ]}
                                        />
                                    </div>
                                    <div className="flex flex-col gap-2 border-t border-secondary px-4 py-3">
                                        {t.rubro || t.grupo || t.subgrupo ? (
                                            <p className="flex flex-wrap items-center gap-1 text-sm text-tertiary">
                                                {[t.rubro, t.grupo, t.subgrupo].filter(Boolean).map((v, i) => (
                                                    <span key={i} className="flex items-center gap-1">
                                                        {i > 0 && <ChevronRight className="size-3.5 text-fg-quaternary" aria-hidden="true" />}
                                                        <span className={i === 0 ? "font-medium text-brand-secondary" : undefined}>{v}</span>
                                                    </span>
                                                ))}
                                            </p>
                                        ) : (
                                            <p className="text-sm text-quaternary">Sin clasificación</p>
                                        )}
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {t.clase && (
                                                <Badge size="sm" type="color" color="indigo">
                                                    {t.clase}
                                                </Badge>
                                            )}
                                            {t.subclase && (
                                                <Badge size="sm" type="color" color="blue">
                                                    {t.subclase}
                                                </Badge>
                                            )}
                                            {t.pesoNeto != null && <span className="ml-auto font-mono text-xs text-tertiary">{t.pesoNeto} kg</span>}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <Paginacion page={page} total={totalPaginas(filtrados.length)} items={filtrados.length} pageSize={PAGE_SIZE} onChange={setPage} />
                    </>
                )}
            </div>

            <ConfirmDialog
                isOpen={!!aEliminar}
                onOpenChange={(open) => !open && setAEliminar(null)}
                title="¿Eliminar el competidor?"
                description={aEliminar ? `${aEliminar.nombre} (${aEliminar.codigo}). Esta acción no se puede deshacer.` : undefined}
                confirmLabel="Eliminar"
                icon={Trash01}
                isLoading={eliminando}
                onConfirm={eliminar}
            />
        </div>
    );
};
