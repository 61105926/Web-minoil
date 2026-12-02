import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Building07, CheckCircle, Download01, PackageSearch, SearchLg } from "@untitledui/icons";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Esqueleto, EsqueletoLista } from "@/components/app/esqueleto";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { toast } from "@/components/app/toast";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { LoadingIndicator } from "@/components/application/loading-indicator/loading-indicator";
import { Table, TableCard } from "@/components/application/table/table";
import { Badge } from "@/components/base/badges/badges";
import { Button } from "@/components/base/buttons/button";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Input } from "@/components/base/input/input";
import { ProgressBarBase } from "@/components/base/progress-indicators/progress-indicators";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";
import { ConteoLotes } from "@/components/impostor/conteo-lotes";
import { SelectorSala } from "@/components/impostor/selector-sala";
import { type Cantidades, type ProductoReposicion, estadoVencimiento } from "@/components/impostor/types";
import authService from "@/services/auth.service";
import impostorService from "@/services/impostor.service";
import productosService from "@/services/productos.service";
import salasService, { type Sala } from "@/services/salas.service";
import { cx } from "@/utils/cx";
import { type ProductoInforme, descargarInformeReposicion, fechaCorta } from "@/utils/informe-reposicion-pdf";

type Fase = "seleccionar-sala" | "cargando-productos" | "seleccionar-productos" | "sala" | "pregunta-bodega" | "bodega" | "resumen";
type EstadoGuardado = "pendiente" | "guardando" | "guardado" | "error";

const PASOS = ["Productos", "Sala", "Bodega", "Guardar"];
const PASO: Record<Fase, number> = {
    "seleccionar-sala": 0,
    "cargando-productos": 0,
    "seleccionar-productos": 1,
    sala: 2,
    "pregunta-bodega": 3,
    bodega: 3,
    resumen: 4,
};
const BORRADOR_KEY = "minoil:reposicion-impostor:borrador:v1";

interface Borrador {
    version: 1;
    fase: Fase;
    sala: Sala;
    productosBase: ProductoReposicion[];
    seleccionados: string[];
    productos: ProductoReposicion[];
    conteoSala: Cantidades;
    conteoBodega: Cantidades;
    tieneBodega: boolean | null;
    indexActual: number;
    conteoId: string;
    actualizado: string;
}

const nombreDeSala = (s: Sala) => (s.alias ? `${s.nombre || s.codigo} (${s.alias})` : s.nombre || s.codigo);

const nuevoConteoId = () =>
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function leerBorrador(): Borrador | null {
    try {
        const raw = localStorage.getItem(BORRADOR_KEY);
        const data = raw ? (JSON.parse(raw) as Borrador) : null;
        return data?.version === 1 && data.sala && Array.isArray(data.productosBase) ? data : null;
    } catch {
        return null;
    }
}

function borrarBorradorGuardado() {
    try {
        localStorage.removeItem(BORRADOR_KEY);
    } catch {
        /* almacenamiento no disponible */
    }
}

const haceCuanto = (iso: string) => {
    const minutos = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (!Number.isFinite(minutos) || minutos < 1) return "hace un momento";
    if (minutos < 60) return `hace ${minutos} min`;
    const horas = Math.round(minutos / 60);
    return horas < 24 ? `hace ${horas} h` : `hace ${Math.round(horas / 24)} d`;
};

const completo = (p: ProductoReposicion, conteo: Cantidades) => p.lotes.every((_, i) => conteo[p.id]?.[i] !== undefined);

export default function RelevamientoImpostor() {
    const [fase, setFase] = useState<Fase>("seleccionar-sala");
    const [sala, setSala] = useState<Sala | null>(null);
    const [productosBase, setProductosBase] = useState<ProductoReposicion[]>([]);
    const [seleccionados, setSeleccionados] = useState<string[]>([]);
    const [productos, setProductos] = useState<ProductoReposicion[]>([]);
    const [conteoSala, setConteoSala] = useState<Cantidades>({});
    const [conteoBodega, setConteoBodega] = useState<Cantidades>({});
    const [tieneBodega, setTieneBodega] = useState<boolean | null>(null);
    const [indexActual, setIndexActual] = useState(0);
    const [conteoId, setConteoId] = useState("");
    const [estadoGuardado, setEstadoGuardado] = useState<EstadoGuardado>("pendiente");
    const [errorGuardado, setErrorGuardado] = useState("");

    const [salas, setSalas] = useState<Sala[]>([]);
    const [loadingSalas, setLoadingSalas] = useState(false);
    const [errorSalas, setErrorSalas] = useState(false);
    const [busquedaProducto, setBusquedaProducto] = useState("");
    const [borradorPendiente, setBorradorPendiente] = useState<Borrador | null>(() => leerBorrador());
    const [confirmarDescarte, setConfirmarDescarte] = useState(false);
    const [generandoPdf, setGenerandoPdf] = useState(false);

    // ---------- Derivados ----------

    const productoActual = productos[indexActual];
    const conteoActivo = fase === "bodega" ? conteoBodega : conteoSala;
    const productoCompleto = !!productoActual && completo(productoActual, conteoActivo);
    const enProgreso = !["seleccionar-sala", "cargando-productos"].includes(fase) && estadoGuardado !== "guardado";
    const pasoActual = PASO[fase];

    const productosFiltrados = useMemo(() => {
        const term = busquedaProducto.trim().toLowerCase();
        return term ? productosBase.filter((p) => p.item.toLowerCase().includes(term)) : productosBase;
    }, [busquedaProducto, productosBase]);

    const productosInforme = useMemo<ProductoInforme[]>(
        () =>
            productos.map((p) => ({
                item: p.item,
                lotes: p.lotes.map((lote, i) => ({
                    lote: lote.lote,
                    fechaVencimiento: lote.fechaVencimiento,
                    cantidadSala: conteoSala[p.id]?.[i] ?? 0,
                    cantidadBodega: tieneBodega ? (conteoBodega[p.id]?.[i] ?? 0) : null,
                })),
            })),
        [productos, conteoSala, conteoBodega, tieneBodega],
    );

    const registros = useMemo(
        () =>
            productos.flatMap((p, pi) =>
                productosInforme[pi].lotes.map((lote) => ({
                    CardCode: sala?.codigo ?? "",
                    ItemCode: p.codigoProducto,
                    BatchNum: lote.lote,
                    StockSala: lote.cantidadSala,
                    StockBodega: lote.cantidadBodega ?? 0,
                })),
            ),
        [productos, productosInforme, sala],
    );
    const totalSala = registros.reduce((acc, r) => acc + r.StockSala, 0);
    const totalBodega = registros.reduce((acc, r) => acc + r.StockBodega, 0);

    // ---------- Salas y productos ----------

    const cargarSalas = useCallback(async () => {
        setLoadingSalas(true);
        setErrorSalas(false);
        try {
            const data = await salasService.getSalas();
            const unicas = new Map<string, Sala>();
            for (const s of data ?? []) if (s.codigo && !unicas.has(s.codigo)) unicas.set(s.codigo, s);
            setSalas([...unicas.values()]);
        } catch {
            setErrorSalas(true);
        } finally {
            setLoadingSalas(false);
        }
    }, []);

    useEffect(() => {
        cargarSalas();
    }, [cargarSalas]);

    const cambiarSala = () => {
        setSala(null);
        setProductosBase([]);
        setSeleccionados([]);
        setFase("seleccionar-sala");
    };

    const seleccionarSala = async (s: Sala) => {
        setSala(s);
        setFase("cargando-productos");
        try {
            const data = await productosService.getProductosPorSala(s.codigo);
            const base = (data ?? [])
                .filter((p) => p.nombreProducto?.trim())
                .map((p, index) => {
                    const codigo = String(p.codigoProducto ?? "").trim() || String(index + 1);
                    return {
                        id: codigo,
                        codigoProducto: codigo,
                        item: p.nombreProducto.trim(),
                        lotes: (p.lotes ?? [])
                            .filter((l) => l.lote?.trim())
                            .map((l) => ({ lote: l.lote.trim(), fechaVencimiento: l.fechaVencimiento || "", facturado: Number(l.cantidadVendida) || 0 })),
                    };
                })
                .filter((p) => p.lotes.length > 0);

            if (!base.length) {
                toast.warning("Sin productos", "Esta sala no tiene productos Impostor con lotes facturados.");
                cambiarSala();
                return;
            }
            setProductosBase(base);
            setSeleccionados([]);
            setBusquedaProducto("");
            setFase("seleccionar-productos");
        } catch (error: any) {
            toast.error("Error al cargar productos", error.response?.data?.message || error.message || "Inténtalo nuevamente");
            cambiarSala();
        }
    };

    const toggleProducto = (id: string) => setSeleccionados((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

    const marcarFiltrados = (marcar: boolean) => {
        const ids = new Set(productosFiltrados.map((p) => p.id));
        setSeleccionados((prev) => (marcar ? [...new Set([...prev, ...ids])] : prev.filter((id) => !ids.has(id))));
    };

    // ---------- Conteo ----------

    const iniciarConteo = () => {
        if (!seleccionados.length) return;
        // Respetar el orden de la lista; conservar lo ya contado si se vuelve a esta pantalla.
        setProductos(productosBase.filter((p) => seleccionados.includes(p.id)));
        if (!conteoId) setConteoId(nuevoConteoId());
        setIndexActual(0);
        setFase("sala");
    };

    const setCantidad = (loteIdx: number, valor: number | undefined) => {
        const setter = fase === "bodega" ? setConteoBodega : setConteoSala;
        const id = productoActual.id;
        setter((prev) => ({ ...prev, [id]: { ...(prev[id] ?? {}), [loteIdx]: valor } }));
    };

    const arriba = () => window.scrollTo({ top: 0, behavior: "smooth" });

    const siguiente = () => {
        if (!productoCompleto) return;
        if (indexActual < productos.length - 1) setIndexActual(indexActual + 1);
        else setFase(fase === "sala" ? "pregunta-bodega" : "resumen");
        arriba();
    };

    const anterior = () => {
        if ((fase === "sala" || fase === "bodega") && indexActual > 0) setIndexActual(indexActual - 1);
        else if (fase === "sala") setFase("seleccionar-productos");
        else if (fase === "pregunta-bodega") {
            setIndexActual(productos.length - 1);
            setFase("sala");
        } else if (fase === "bodega") setFase("pregunta-bodega");
        arriba();
    };

    const responderBodega = (respuesta: boolean) => {
        setTieneBodega(respuesta);
        setIndexActual(0);
        setFase(respuesta ? "bodega" : "resumen");
    };

    const editarConteo = () => {
        setIndexActual(0);
        setFase("sala");
    };

    // ---------- Guardado ----------

    const guardar = async () => {
        if (!sala || !registros.length || estadoGuardado === "guardando") return;
        setEstadoGuardado("guardando");
        setErrorGuardado("");
        try {
            await impostorService.insertarStock(registros, conteoId);
            setEstadoGuardado("guardado");
            borrarBorradorGuardado();
            toast.success("Conteo guardado", `${registros.length} registros de ${nombreDeSala(sala)}`);
        } catch (error: any) {
            setEstadoGuardado("error");
            setErrorGuardado(
                error.response?.data?.message || (error.message === "Network Error" ? "Sin conexión con el servidor." : "Ocurrió un error al guardar."),
            );
        }
    };

    const descargarPdf = async () => {
        if (!sala) return;
        setGenerandoPdf(true);
        try {
            const user = authService.getUser();
            await descargarInformeReposicion({
                sala: nombreDeSala(sala),
                empleado: user?.fullName || user?.username || "-",
                tieneBodega: !!tieneBodega,
                productos: productosInforme,
                totalSala,
                totalBodega,
                guardado: estadoGuardado === "guardado",
            });
        } catch {
            toast.error("No se pudo generar el PDF");
        } finally {
            setGenerandoPdf(false);
        }
    };

    const reiniciar = () => {
        borrarBorradorGuardado();
        setBorradorPendiente(null);
        setConfirmarDescarte(false);
        setConteoSala({});
        setConteoBodega({});
        setProductos([]);
        setTieneBodega(null);
        setIndexActual(0);
        setConteoId("");
        setEstadoGuardado("pendiente");
        setErrorGuardado("");
        cambiarSala();
    };

    // ---------- Borrador local (sobrevive a recargas y cierres del navegador) ----------

    const continuarBorrador = () => {
        const b = borradorPendiente;
        if (!b) return;
        setSala(b.sala);
        setProductosBase(b.productosBase);
        setSeleccionados(b.seleccionados);
        setProductos(b.productos);
        setConteoSala(b.conteoSala);
        setConteoBodega(b.conteoBodega);
        setTieneBodega(b.tieneBodega);
        setConteoId(b.conteoId);
        setEstadoGuardado("pendiente");
        setIndexActual(Math.min(b.indexActual, Math.max(b.productos.length - 1, 0)));
        setFase(b.fase === "cargando-productos" || b.fase === "seleccionar-sala" ? "seleccionar-productos" : b.fase);
        setBorradorPendiente(null);
    };

    useEffect(() => {
        if (!enProgreso || !sala) return;
        const borrador: Borrador = {
            version: 1,
            fase,
            sala,
            productosBase,
            seleccionados,
            productos,
            conteoSala,
            conteoBodega,
            tieneBodega,
            indexActual,
            conteoId,
            actualizado: new Date().toISOString(),
        };
        try {
            localStorage.setItem(BORRADOR_KEY, JSON.stringify(borrador));
        } catch {
            /* almacenamiento lleno o bloqueado */
        }
    }, [enProgreso, fase, sala, productosBase, seleccionados, productos, conteoSala, conteoBodega, tieneBodega, indexActual, conteoId]);

    const resumenBorrador = useMemo(() => {
        const b = borradorPendiente;
        if (!b) return "";
        if (!b.productos.length) return `${b.productosBase.length} productos por elegir`;
        const contados = b.productos.filter((p) => completo(p, b.conteoSala)).length;
        return `${contados} de ${b.productos.length} productos contados en sala`;
    }, [borradorPendiente]);

    // ---------- Vista ----------

    const alertaVencimiento = (p: ProductoReposicion) => {
        const estados = p.lotes.map((l) => estadoVencimiento(l.fechaVencimiento));
        return estados.includes("vencido") ? "vencido" : estados.includes("pronto") ? "pronto" : null;
    };

    const textoSiguiente = indexActual < productos.length - 1 ? "Siguiente producto" : fase === "sala" ? "Terminar sala" : "Ver resumen";

    return (
        <PageContainer narrow className="pb-32">
            <PageHeader
                title="Relevamiento de Impostor"
                description={sala ? <span className="font-medium text-brand-secondary">{nombreDeSala(sala)}</span> : "Conteo de stock en sala y bodega"}
                actions={
                    enProgreso && (
                        <Button color="tertiary" size="sm" onPress={() => setConfirmarDescarte(true)}>
                            Descartar conteo
                        </Button>
                    )
                }
            />

            {pasoActual > 0 && (
                <ol className="mt-5 grid grid-cols-4 gap-2" aria-label="Progreso">
                    {PASOS.map((paso, i) => (
                        <li key={paso}>
                            <div className={cx("h-1.5 rounded-full", i + 1 <= pasoActual ? "bg-brand-solid" : "bg-quaternary")} />
                            <p className={cx("mt-1.5 truncate text-xs font-medium", i + 1 === pasoActual ? "text-brand-secondary" : "text-quaternary")}>
                                {paso}
                            </p>
                        </li>
                    ))}
                </ol>
            )}

            <div className="mt-6">
                {/* 1. Seleccionar sala */}
                {fase === "seleccionar-sala" && (
                    <div className="flex flex-col gap-4">
                        {borradorPendiente && (
                            <div className="flex flex-col gap-4 rounded-xl bg-primary p-4 shadow-xs ring-1 ring-secondary sm:flex-row sm:items-center">
                                <FeaturedIcon color="warning" theme="light" size="md" icon={AlertCircle} />
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold text-primary">Tienes un conteo sin terminar</p>
                                    <p className="mt-0.5 text-sm text-tertiary">
                                        {nombreDeSala(borradorPendiente.sala)} · {resumenBorrador} · {haceCuanto(borradorPendiente.actualizado)}
                                    </p>
                                </div>
                                <div className="flex gap-3">
                                    <Button
                                        color="secondary"
                                        size="sm"
                                        onPress={() => {
                                            borrarBorradorGuardado();
                                            setBorradorPendiente(null);
                                        }}
                                    >
                                        Descartar
                                    </Button>
                                    <Button size="sm" onPress={continuarBorrador}>
                                        Continuar conteo
                                    </Button>
                                </div>
                            </div>
                        )}

                        {loadingSalas ? (
                            <div className="overflow-hidden rounded-xl bg-primary shadow-xs ring-1 ring-secondary">
                                <div className="flex flex-col gap-2 border-b border-secondary p-4">
                                    <Esqueleto className="h-10 w-full rounded-lg" />
                                    <Esqueleto className="h-4 w-28" />
                                </div>
                                <EsqueletoLista filas={6} />
                            </div>
                        ) : errorSalas ? (
                            <EmptyState size="sm">
                                <EmptyState.Header pattern="none">
                                    <EmptyState.FeaturedIcon icon={AlertCircle} color="error" />
                                </EmptyState.Header>
                                <EmptyState.Content>
                                    <EmptyState.Title>No se pudieron cargar las salas</EmptyState.Title>
                                    <EmptyState.Description>Revisa tu conexión e inténtalo de nuevo.</EmptyState.Description>
                                </EmptyState.Content>
                                <EmptyState.Footer>
                                    <Button onPress={cargarSalas}>Reintentar</Button>
                                </EmptyState.Footer>
                            </EmptyState>
                        ) : (
                            <>
                                <p className="text-sm text-tertiary">Elige la sala donde harás el conteo.</p>
                                <SelectorSala salas={salas} onSelect={seleccionarSala} />
                            </>
                        )}
                    </div>
                )}

                {fase === "cargando-productos" && (
                    <div className="flex justify-center py-20">
                        <LoadingIndicator type="line-simple" size="md" label="Cargando productos de la sala..." />
                    </div>
                )}

                {/* 2. Seleccionar productos */}
                {fase === "seleccionar-productos" && (
                    <div className="overflow-hidden rounded-xl bg-primary shadow-xs ring-1 ring-secondary">
                        <div className="flex flex-col gap-3 border-b border-secondary p-4">
                            <p className="text-sm text-tertiary">Marca los productos que vas a contar.</p>
                            <Input
                                size="md"
                                icon={SearchLg}
                                aria-label="Buscar producto"
                                placeholder="Buscar producto"
                                value={busquedaProducto}
                                onChange={setBusquedaProducto}
                            />
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-medium text-secondary">
                                    {seleccionados.length} de {productosBase.length} seleccionados
                                </span>
                                <div className="flex gap-1">
                                    <Button color="link-color" size="sm" onPress={() => marcarFiltrados(true)}>
                                        Todos
                                    </Button>
                                    <span className="px-1 text-quaternary">·</span>
                                    <Button color="link-gray" size="sm" onPress={() => marcarFiltrados(false)}>
                                        Ninguno
                                    </Button>
                                </div>
                            </div>
                        </div>
                        <ul className="max-h-[55vh] divide-y divide-secondary overflow-y-auto">
                            {productosFiltrados.map((p) => {
                                const alerta = alertaVencimiento(p);
                                return (
                                    <li key={p.id} className="px-4 py-3 hover:bg-primary_hover">
                                        <Checkbox
                                            size="md"
                                            isSelected={seleccionados.includes(p.id)}
                                            onChange={() => toggleProducto(p.id)}
                                            label={p.item}
                                            hint={
                                                <span className="flex flex-wrap items-center gap-2">
                                                    {p.lotes.length} lote{p.lotes.length === 1 ? "" : "s"}
                                                    {alerta && (
                                                        <Badge size="sm" type="pill-color" color={alerta === "vencido" ? "error" : "warning"}>
                                                            {alerta === "vencido" ? "Lote vencido" : "Vence pronto"}
                                                        </Badge>
                                                    )}
                                                </span>
                                            }
                                        />
                                    </li>
                                );
                            })}
                            {productosFiltrados.length === 0 && (
                                <li className="px-4 py-10 text-center text-sm text-tertiary">Ningún producto coincide con "{busquedaProducto}"</li>
                            )}
                        </ul>
                    </div>
                )}

                {/* 3. Conteo en sala / 5. Conteo en bodega */}
                {(fase === "sala" || fase === "bodega") && productoActual && (
                    <div className="flex flex-col gap-4">
                        <div className="flex items-center justify-between text-sm">
                            <span className="font-semibold text-secondary">{fase === "sala" ? "Conteo en sala" : "Conteo en bodega"}</span>
                            <span className="text-tertiary">
                                Producto {indexActual + 1} de {productos.length}
                            </span>
                        </div>
                        <ProgressBarBase value={((indexActual + (productoCompleto ? 1 : 0)) / productos.length) * 100} />

                        <div className="flex items-center gap-4 rounded-xl bg-secondary p-4 ring-1 ring-secondary ring-inset">
                            <FeaturedIcon color="brand" theme="light" size="lg" icon={PackageSearch} />
                            <div className="min-w-0">
                                <p className="text-lg font-semibold text-primary">{productoActual.item}</p>
                                <p className="mt-0.5 font-mono text-sm text-tertiary">{productoActual.codigoProducto}</p>
                            </div>
                        </div>

                        <ConteoLotes
                            producto={productoActual}
                            modo={fase}
                            cantidades={conteoActivo[productoActual.id] ?? {}}
                            referencia={fase === "bodega" ? { label: "Contado en sala", valores: conteoSala[productoActual.id] ?? {} } : undefined}
                            onChange={setCantidad}
                            onSubmit={siguiente}
                        />
                    </div>
                )}

                {/* 4. ¿Tiene bodega? */}
                {fase === "pregunta-bodega" && (
                    <div className="rounded-xl bg-primary p-6 text-center shadow-xs ring-1 ring-secondary">
                        <div className="flex justify-center">
                            <FeaturedIcon color="success" theme="light" size="lg" icon={CheckCircle} />
                        </div>
                        <p className="mt-4 text-sm text-tertiary">Conteo en sala completo · {productos.length} productos</p>
                        <h2 className="mt-1 text-xl font-semibold text-primary">¿Esta sala tiene bodega?</h2>
                        <div className="mt-6 grid gap-3 sm:grid-cols-2">
                            <Button color="secondary" size="xl" onPress={() => responderBodega(false)}>
                                No tiene bodega
                            </Button>
                            <Button size="xl" iconLeading={Building07} onPress={() => responderBodega(true)}>
                                Sí, contar bodega
                            </Button>
                        </div>
                    </div>
                )}

                {/* 6. Resumen */}
                {fase === "resumen" && (
                    <div className="flex flex-col gap-4">
                        <EstadoGuardadoAviso estado={estadoGuardado} error={errorGuardado} registros={registros.length} />

                        <div className="grid grid-cols-3 gap-3">
                            {[
                                ["Total sala", totalSala],
                                ["Total bodega", tieneBodega ? totalBodega : "—"],
                                ["Productos", productos.length],
                            ].map(([label, valor]) => (
                                <div key={label} className="rounded-xl bg-primary p-4 shadow-xs ring-1 ring-secondary">
                                    <p className="text-sm font-medium text-tertiary">{label}</p>
                                    <p className="mt-1 text-display-xs font-semibold text-primary">{valor}</p>
                                </div>
                            ))}
                        </div>

                        {productosInforme.map((grupo) => (
                            <TableCard.Root key={grupo.item} size="sm">
                                <TableCard.Header title={grupo.item} />
                                <Table aria-label={`Lotes de ${grupo.item}`} size="sm">
                                    <Table.Header>
                                        <Table.Head id="lote" label="Lote" isRowHeader className="w-[34%]" />
                                        <Table.Head id="vence" label="Vence" className="w-[26%]" />
                                        <Table.Head id="sala" label="Sala" className="w-[20%]" />
                                        <Table.Head id="bodega" label="Bodega" className="w-[20%]" />
                                    </Table.Header>
                                    <Table.Body>
                                        {grupo.lotes.map((lote) => (
                                            <Table.Row key={lote.lote} id={lote.lote}>
                                                <Table.Cell className="font-mono text-primary">{lote.lote}</Table.Cell>
                                                <Table.Cell>{fechaCorta(lote.fechaVencimiento)}</Table.Cell>
                                                <Table.Cell className="font-semibold text-primary">{lote.cantidadSala}</Table.Cell>
                                                <Table.Cell>
                                                    {lote.cantidadBodega === null ? (
                                                        <span className="text-quaternary">Sin bodega</span>
                                                    ) : (
                                                        <span className="font-semibold text-primary">{lote.cantidadBodega}</span>
                                                    )}
                                                </Table.Cell>
                                            </Table.Row>
                                        ))}
                                    </Table.Body>
                                </Table>
                            </TableCard.Root>
                        ))}
                    </div>
                )}
            </div>

            {/* Barra de acciones fija */}
            {["seleccionar-productos", "sala", "bodega", "pregunta-bodega", "resumen"].includes(fase) && (
                <div
                    className="fixed inset-x-0 bottom-0 z-20 border-t border-secondary bg-primary/95 px-4 py-3 backdrop-blur lg:left-(--menu-ancho)"
                    style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
                >
                    <div className="mx-auto flex max-w-3xl gap-3 md:px-8">
                        {fase === "seleccionar-productos" && (
                            <>
                                <Button color="secondary" size="lg" className="flex-1" onPress={cambiarSala}>
                                    Cambiar sala
                                </Button>
                                <Button size="lg" className="flex-[2]" isDisabled={!seleccionados.length} onPress={iniciarConteo}>
                                    {`Contar ${seleccionados.length || ""} producto${seleccionados.length === 1 ? "" : "s"}`}
                                </Button>
                            </>
                        )}

                        {(fase === "sala" || fase === "bodega" || fase === "pregunta-bodega") && (
                            <>
                                <Button color="secondary" size="lg" className="flex-1" onPress={anterior}>
                                    Anterior
                                </Button>
                                {fase !== "pregunta-bodega" && (
                                    <Button size="lg" className="flex-[2]" isDisabled={!productoCompleto} onPress={siguiente}>
                                        {textoSiguiente}
                                    </Button>
                                )}
                            </>
                        )}

                        {fase === "resumen" &&
                            (estadoGuardado === "guardado" ? (
                                <>
                                    <Button
                                        color="secondary"
                                        size="lg"
                                        className="flex-1"
                                        iconLeading={Download01}
                                        isLoading={generandoPdf}
                                        showTextWhileLoading
                                        onPress={descargarPdf}
                                    >
                                        Descargar PDF
                                    </Button>
                                    <Button size="lg" className="flex-1" onPress={reiniciar}>
                                        Nueva reposición
                                    </Button>
                                </>
                            ) : (
                                <>
                                    <Button color="secondary" size="lg" className="flex-1" isDisabled={estadoGuardado === "guardando"} onPress={editarConteo}>
                                        Editar
                                    </Button>
                                    <Button size="lg" className="flex-[2]" isLoading={estadoGuardado === "guardando"} showTextWhileLoading onPress={guardar}>
                                        {estadoGuardado === "error"
                                            ? "Reintentar guardado"
                                            : estadoGuardado === "guardando"
                                              ? "Guardando..."
                                              : "Guardar conteo"}
                                    </Button>
                                </>
                            ))}
                    </div>
                </div>
            )}

            <ConfirmDialog
                isOpen={confirmarDescarte}
                onOpenChange={setConfirmarDescarte}
                title="¿Descartar el conteo?"
                description="Se perderá todo lo contado en esta sala. Esta acción no se puede deshacer."
                confirmLabel="Descartar"
                icon={PackageSearch}
                onConfirm={reiniciar}
            />
        </PageContainer>
    );
}

const EstadoGuardadoAviso = ({ estado, error, registros }: { estado: EstadoGuardado; error: string; registros: number }) => {
    const config = {
        pendiente: { color: "brand", icon: AlertCircle, titulo: "Revisa el conteo antes de guardarlo", texto: "Todavía no se guardó en el sistema." },
        guardando: { color: "brand", icon: AlertCircle, titulo: "Guardando conteo...", texto: "" },
        guardado: { color: "success", icon: CheckCircle, titulo: "Conteo guardado", texto: `${registros} registros registrados en el sistema.` },
        error: { color: "error", icon: AlertCircle, titulo: "No se pudo guardar", texto: `${error} Tu conteo sigue guardado en este dispositivo.` },
    } as const;
    const c = config[estado];

    return (
        <div className="flex items-start gap-4 rounded-xl bg-primary p-4 shadow-xs ring-1 ring-secondary" role="status">
            <FeaturedIcon color={c.color} theme="light" size="md" icon={c.icon} />
            <div className="min-w-0 flex-1 pt-0.5">
                <p className="text-sm font-semibold text-primary">{c.titulo}</p>
                {c.texto && <p className="mt-0.5 text-sm text-tertiary">{c.texto}</p>}
            </div>
        </div>
    );
};
