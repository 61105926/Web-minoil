import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getLocalTimeZone, today } from "@internationalized/date";
import {
    AlertTriangle,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    MarkerPin01,
    Plus,
    Route,
    SearchLg,
    Signal01,
    Truck01,
    Users01,
} from "@untitledui/icons";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { CampoFecha } from "@/components/app/campo-fecha";
import { EsqueletoLista } from "@/components/app/esqueleto";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { toast } from "@/components/app/toast";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { Dialog, Modal, ModalOverlay } from "@/components/application/modals/modal";
import { Tab, TabList, TabPanel, Tabs } from "@/components/application/tabs/tabs";
import { Badge, BadgeWithDot } from "@/components/base/badges/badges";
import { Button } from "@/components/base/buttons/button";
import { ButtonUtility } from "@/components/base/buttons/button-utility";
import { CloseButton } from "@/components/base/buttons/close-button";
import { Input } from "@/components/base/input/input";
import {
    ESTILOS_MAPA,
    MapaDistribuidores,
    type Parada,
    colorEstadoEntrega,
    detectarParadas,
    estadisticasVelocidad,
    formatoHora,
} from "@/components/distribuidores/mapa";
import { FeaturedIcon } from "@/components/foundations/featured-icon/featured-icon";
import distribuidoresService, { type ClienteEntrega, type Distribuidor, type PuntoTrayectoria } from "@/services/distribuidores.service";
import { cx } from "@/utils/cx";

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN ?? "";

const hoy = () => today(getLocalTimeZone()).toString();

const estadoEntrega = (e: number) =>
    e >= 3
        ? { label: "Entregado", color: "success" as const }
        : e >= 2
          ? { label: "En curso", color: "blue" as const }
          : { label: "Pendiente", color: "warning" as const };

/** En pantallas chicas la lista y la ficha tapan el mapa, así que se abren solo cuando hacen falta. */
const esEscritorio = () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;

const pastilla = "rounded-lg bg-primary/95 shadow-md ring-1 ring-secondary backdrop-blur-sm";

export default function Distribuidores() {
    const contenedor = useRef<HTMLDivElement>(null);
    const mapa = useRef<MapaDistribuidores | null>(null);
    const primeraCarga = useRef(true);

    const [errorMapa, setErrorMapa] = useState(mapboxgl.accessToken ? "" : "Falta configurar el token de Mapbox (VITE_MAPBOX_TOKEN).");
    const [estilo, setEstilo] = useState<string>(ESTILOS_MAPA[0].id);
    const [trafico, setTrafico] = useState(false);
    const [panelAbierto, setPanelAbierto] = useState(esEscritorio);
    const [fichaMinimizada, setFichaMinimizada] = useState(false);

    const [distribuidores, setDistribuidores] = useState<Distribuidor[]>([]);
    const [cargando, setCargando] = useState(true);
    const [busqueda, setBusqueda] = useState("");
    const [seleccionado, setSeleccionado] = useState<Distribuidor | null>(null);

    const [pestana, setPestana] = useState<"trayectoria" | "clientes">("trayectoria");
    const [modoRuta, setModoRuta] = useState<"calles" | "velocidad">("calles");
    const [fechaRuta, setFechaRuta] = useState(hoy);
    const [trayectoria, setTrayectoria] = useState<PuntoTrayectoria[]>([]);
    const [paradas, setParadas] = useState<Parada[]>([]);
    const [rutaCargada, setRutaCargada] = useState(false);
    const [cargandoRuta, setCargandoRuta] = useState(false);

    const [fechaClientes, setFechaClientes] = useState(hoy);
    const [clientes, setClientes] = useState<ClienteEntrega[]>([]);
    const [clientesCargados, setClientesCargados] = useState(false);
    const [cargandoClientes, setCargandoClientes] = useState(false);
    const [clienteActivo, setClienteActivo] = useState<number | null>(null);

    const [nuevo, setNuevo] = useState<{ nombre: string; latitud: string; longitud: string } | null>(null);
    const [guardando, setGuardando] = useState(false);
    const [errorNuevo, setErrorNuevo] = useState("");

    const seleccionar = useCallback((d: Distribuidor) => {
        setFichaMinimizada(false);
        if (!esEscritorio()) setPanelAbierto(false);
        setSeleccionado((prev) => {
            if (prev?.ID !== d.ID) {
                mapa.current?.olvidarDibujo();
                mapa.current?.limpiarClientes();
                setTrayectoria([]);
                setParadas([]);
                setRutaCargada(false);
                setClientes([]);
                setClientesCargados(false);
                setClienteActivo(null);
            }
            return d;
        });
        if (d.LATITUD && d.LONGITUD) mapa.current?.volarA(d.LONGITUD, d.LATITUD);
    }, []);

    // Crear el mapa una sola vez.
    useEffect(() => {
        if (!contenedor.current || !mapboxgl.accessToken) return;
        try {
            mapa.current = new MapaDistribuidores(contenedor.current, ESTILOS_MAPA[0].id, seleccionar, setErrorMapa);
        } catch {
            setErrorMapa("Este navegador no puede mostrar el mapa (WebGL no disponible).");
        }
        return () => {
            mapa.current?.destruir();
            mapa.current = null;
        };
    }, [seleccionar]);

    const cargar = useCallback(async () => {
        setCargando(true);
        try {
            const data = await distribuidoresService.getAll();
            const lista = (Array.isArray(data) ? data : ((data as { distribuidores?: Distribuidor[] }).distribuidores ?? [])).map((d) => ({
                ...d,
                LATITUD: d.LATITUD != null ? parseFloat(String(d.LATITUD)) : null,
                LONGITUD: d.LONGITUD != null ? parseFloat(String(d.LONGITUD)) : null,
            }));
            setDistribuidores(lista);
        } catch {
            toast.error("No se pudieron cargar los distribuidores");
        } finally {
            setCargando(false);
        }
    }, []);

    useEffect(() => {
        cargar();
    }, [cargar]);

    // Marcadores al día con la lista y la selección.
    useEffect(() => {
        const m = mapa.current;
        if (!m) return;
        m.onLoad(() => {
            m.sincronizar(distribuidores, seleccionado?.ID ?? null, primeraCarga.current && distribuidores.length > 0);
            if (distribuidores.length > 0) primeraCarga.current = false;
        });
    }, [distribuidores, seleccionado]);

    useEffect(() => {
        mapa.current?.resize();
    }, [panelAbierto]);

    const cambiarEstilo = (id: string) => {
        if (id === estilo || !mapa.current) return;
        setEstilo(id);
        mapa.current.cambiarEstilo(id, () => mapa.current?.sincronizar(distribuidores, seleccionado?.ID ?? null));
    };

    const alternarTrafico = () => {
        const on = !trafico;
        setTrafico(on);
        mapa.current?.setTrafico(on);
    };

    const cerrarFicha = () => {
        mapa.current?.olvidarDibujo();
        mapa.current?.limpiarClientes();
        setSeleccionado(null);
        setTrayectoria([]);
        setParadas([]);
        setRutaCargada(false);
        setClientes([]);
        setClientesCargados(false);
        setPestana("trayectoria");
    };

    const dibujarRuta = useCallback((puntos: PuntoTrayectoria[], ps: Parada[], modo: "calles" | "velocidad") => {
        if (!mapa.current || !puntos.length) return;
        if (modo === "velocidad") mapa.current.dibujarTrayectoriaVelocidad(puntos, ps);
        else mapa.current.dibujarTrayectoriaCalles(puntos, ps);
    }, []);

    const verRuta = async () => {
        if (!seleccionado) return;
        setCargandoRuta(true);
        setRutaCargada(false);
        try {
            const data = await distribuidoresService.getTrayectoria(seleccionado.NOMBRE, fechaRuta);
            const ps = detectarParadas(data);
            setTrayectoria(data);
            setParadas(ps);
            setRutaCargada(true);
            mapa.current?.limpiarClientes();
            dibujarRuta(data, ps, modoRuta);
        } catch {
            toast.error("No se pudo cargar la trayectoria");
        } finally {
            setCargandoRuta(false);
        }
    };

    const cambiarModo = (modo: "calles" | "velocidad") => {
        setModoRuta(modo);
        dibujarRuta(trayectoria, paradas, modo);
    };

    const verClientes = async () => {
        if (!seleccionado) return;
        setCargandoClientes(true);
        setClientes([]);
        setClienteActivo(null);
        try {
            const data = await distribuidoresService.getClientesDia(seleccionado.NOMBRE, fechaClientes);
            setClientes(data);
            setClientesCargados(true);
            mapa.current?.olvidarDibujo();
            await mapa.current?.dibujarClientes(data);
        } catch {
            toast.error("No se pudieron cargar los clientes del día");
        } finally {
            setCargandoClientes(false);
        }
    };

    const guardarNuevo = async () => {
        if (!nuevo) return;
        setErrorNuevo("");
        const lat = nuevo.latitud.trim() ? Number(nuevo.latitud.replace(",", ".")) : undefined;
        const lng = nuevo.longitud.trim() ? Number(nuevo.longitud.replace(",", ".")) : undefined;
        if (!nuevo.nombre.trim()) return setErrorNuevo("El nombre es obligatorio.");
        if ((lat !== undefined && !Number.isFinite(lat)) || (lng !== undefined && !Number.isFinite(lng)))
            return setErrorNuevo("Latitud y longitud deben ser números.");
        setGuardando(true);
        try {
            await distribuidoresService.create({ nombre: nuevo.nombre.trim(), latitud: lat, longitud: lng });
            toast.success("Distribuidor agregado", nuevo.nombre.trim());
            setNuevo(null);
            await cargar();
        } catch (e: any) {
            setErrorNuevo(e?.response?.data?.message ?? "Error al guardar.");
        } finally {
            setGuardando(false);
        }
    };

    const filtrados = useMemo(() => {
        const q = busqueda.toLowerCase();
        return q ? distribuidores.filter((d) => d.NOMBRE.toLowerCase().includes(q)) : distribuidores;
    }, [distribuidores, busqueda]);

    const velocidad = useMemo(() => estadisticasVelocidad(trayectoria), [trayectoria]);
    const conGps = distribuidores.filter((d) => d.LATITUD != null && d.LONGITUD != null).length;
    const clientesConGps = clientes.filter((c) => c.latitud != null && c.longitud != null);

    return (
        <PageContainer className="flex min-h-dvh flex-col lg:h-dvh">
            <PageHeader
                title="Distribuidores"
                description={
                    <span className="flex flex-wrap items-center gap-2">
                        Ubicación, trayectoria y entregas del día.
                        <BadgeWithDot size="sm" type="pill-color" color="success">
                            {cargando ? "Cargando..." : `${distribuidores.length} activos · ${conGps} con GPS`}
                        </BadgeWithDot>
                    </span>
                }
                actions={
                    <Button iconLeading={Plus} onPress={() => setNuevo({ nombre: "", latitud: "", longitud: "" })}>
                        Agregar distribuidor
                    </Button>
                }
            />

            <div className="relative mt-6 min-h-[560px] flex-1 overflow-hidden rounded-xl bg-secondary ring-1 ring-secondary">
                <div ref={contenedor} className="absolute inset-0" />

                {errorMapa && (
                    <div className="absolute inset-0 flex items-center justify-center bg-secondary p-6">
                        <EmptyState size="sm">
                            <EmptyState.Header pattern="none">
                                <EmptyState.FeaturedIcon icon={AlertTriangle} color="warning" />
                            </EmptyState.Header>
                            <EmptyState.Content>
                                <EmptyState.Title>No se pudo cargar el mapa</EmptyState.Title>
                                <EmptyState.Description>{errorMapa} La lista de distribuidores sigue disponible.</EmptyState.Description>
                            </EmptyState.Content>
                        </EmptyState>
                    </div>
                )}

                {/* Controles del mapa */}
                {!errorMapa && (
                    <div className="pointer-events-none absolute top-3 right-3 left-3 z-10 flex justify-end gap-2">
                        <div className={cx("pointer-events-auto flex gap-0.5 p-0.5", pastilla)} role="radiogroup" aria-label="Estilo del mapa">
                            {ESTILOS_MAPA.map((s) => (
                                <button
                                    key={s.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={estilo === s.id}
                                    onClick={() => cambiarEstilo(s.id)}
                                    className={cx(
                                        "rounded-md px-2.5 py-1.5 text-xs font-semibold outline-focus-ring transition duration-100 focus-visible:outline-2",
                                        estilo === s.id ? "bg-brand-solid text-white" : "text-secondary hover:bg-primary_hover",
                                    )}
                                >
                                    {s.label}
                                </button>
                            ))}
                        </div>
                        <button
                            type="button"
                            aria-pressed={trafico}
                            onClick={alternarTrafico}
                            className={cx(
                                "pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold outline-focus-ring focus-visible:outline-2",
                                pastilla,
                                trafico ? "text-error-primary" : "text-secondary",
                            )}
                        >
                            <Signal01 className="size-4" aria-hidden="true" />
                            <span className="max-sm:hidden">{trafico ? "Ocultar tráfico" : "Tráfico"}</span>
                        </button>
                    </div>
                )}

                {/* Lista lateral */}
                <div
                    className={cx(
                        "absolute top-3 bottom-3 left-3 z-10 flex w-72 flex-col overflow-hidden transition-transform duration-200",
                        pastilla,
                        !panelAbierto && "-translate-x-[calc(100%+12px)]",
                    )}
                >
                    <div className="border-b border-secondary p-3">
                        <Input
                            size="sm"
                            icon={SearchLg}
                            aria-label="Buscar distribuidor"
                            placeholder="Buscar distribuidor"
                            value={busqueda}
                            onChange={setBusqueda}
                        />
                    </div>
                    <ul className={cx("flex-1 divide-y divide-secondary overflow-y-auto", cargando && "hidden")}>
                        {filtrados.map((d) => {
                            const activo = seleccionado?.ID === d.ID;
                            return (
                                <li key={d.ID}>
                                    <button
                                        type="button"
                                        onClick={() => seleccionar(d)}
                                        className={cx(
                                            "flex w-full items-center gap-3 px-3 py-2.5 text-left outline-focus-ring hover:bg-primary_hover focus-visible:outline-2 focus-visible:-outline-offset-2",
                                            activo && "bg-brand-primary_alt",
                                        )}
                                    >
                                        <FeaturedIcon color={activo ? "brand" : "gray"} theme={activo ? "light" : "modern"} size="sm" icon={Truck01} />
                                        <div className="min-w-0">
                                            <p className={cx("truncate text-sm font-semibold", activo ? "text-brand-secondary" : "text-primary")}>{d.NOMBRE}</p>
                                            <p className="truncate font-mono text-xs text-tertiary">
                                                {d.LATITUD != null && d.LONGITUD != null ? `${d.LATITUD.toFixed(3)}, ${d.LONGITUD.toFixed(3)}` : "Sin GPS"}
                                            </p>
                                        </div>
                                    </button>
                                </li>
                            );
                        })}
                        {!cargando && filtrados.length === 0 && (
                            <li className="px-3 py-8 text-center text-sm text-tertiary">{busqueda ? "Sin resultados" : "Sin distribuidores"}</li>
                        )}
                    </ul>
                    {cargando && <EsqueletoLista filas={8} className="flex-1 overflow-hidden" />}
                </div>
                <button
                    type="button"
                    aria-label={panelAbierto ? "Ocultar lista" : "Mostrar lista"}
                    onClick={() => setPanelAbierto((v) => !v)}
                    className={cx(
                        "absolute top-1/2 z-20 flex h-12 w-5 -translate-y-1/2 items-center justify-center rounded-r-lg bg-primary text-fg-quaternary shadow-md ring-1 ring-secondary transition-[left] duration-200 hover:text-fg-secondary",
                        panelAbierto ? "left-75" : "left-0",
                    )}
                >
                    {panelAbierto ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
                </button>

                {/* Ficha del distribuidor */}
                {seleccionado && (
                    <div
                        className={cx(
                            "absolute inset-x-3 bottom-3 z-10 flex flex-col overflow-hidden sm:left-auto sm:w-88",
                            "max-h-[60%] rounded-xl bg-primary shadow-xl ring-1 ring-secondary sm:max-h-[calc(100%-4.5rem)]",
                        )}
                    >
                        <div className={cx("flex items-center gap-3 p-4", !fichaMinimizada && "border-b border-secondary")}>
                            <FeaturedIcon color="brand" theme="light" size="md" icon={Truck01} />
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-md font-semibold text-primary">{seleccionado.NOMBRE}</p>
                                <p className="truncate font-mono text-xs text-tertiary">
                                    {seleccionado.LATITUD != null && seleccionado.LONGITUD != null
                                        ? `${seleccionado.LATITUD.toFixed(5)}, ${seleccionado.LONGITUD.toFixed(5)}`
                                        : "Sin coordenadas"}
                                </p>
                            </div>
                            <ButtonUtility
                                size="xs"
                                color="tertiary"
                                icon={fichaMinimizada ? ChevronUp : ChevronDown}
                                tooltip={fichaMinimizada ? "Expandir" : "Minimizar"}
                                onPress={() => setFichaMinimizada((v) => !v)}
                            />
                            <CloseButton onPress={cerrarFicha} size="md" />
                        </div>

                        <Tabs
                            selectedKey={pestana}
                            onSelectionChange={(k) => setPestana(k as "trayectoria" | "clientes")}
                            className={cx("min-h-0 flex-1 flex-col", fichaMinimizada ? "hidden" : "flex")}
                        >
                            <TabList type="button-minimal" size="sm" fullWidth aria-label="Detalle" className="mx-4 mt-3">
                                <Tab id="trayectoria" icon={Route}>
                                    Trayectoria
                                </Tab>
                                <Tab id="clientes" icon={Users01}>
                                    Clientes
                                </Tab>
                            </TabList>

                            <TabPanel id="trayectoria" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
                                <div
                                    className="grid grid-cols-2 gap-1 rounded-lg bg-secondary_alt p-0.5 ring-1 ring-secondary ring-inset"
                                    role="radiogroup"
                                    aria-label="Modo de ruta"
                                >
                                    {(
                                        [
                                            ["calles", "Por calles"],
                                            ["velocidad", "Por velocidad"],
                                        ] as const
                                    ).map(([id, label]) => (
                                        <button
                                            key={id}
                                            type="button"
                                            role="radio"
                                            aria-checked={modoRuta === id}
                                            onClick={() => cambiarModo(id)}
                                            className={cx(
                                                "rounded-md py-1.5 text-sm font-semibold outline-focus-ring focus-visible:outline-2",
                                                modoRuta === id ? "bg-primary text-secondary shadow-xs" : "text-quaternary hover:text-secondary",
                                            )}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>
                                <div className="flex items-end gap-2">
                                    <div className="min-w-0 flex-1">
                                        <CampoFecha label="Ruta del día" value={fechaRuta} onChange={setFechaRuta} />
                                    </div>
                                    <Button size="md" isLoading={cargandoRuta} onPress={verRuta}>
                                        Ver ruta
                                    </Button>
                                </div>

                                {trayectoria.length > 0 && (
                                    <div className="grid grid-cols-3 gap-2 text-center">
                                        {[
                                            ["Puntos", String(trayectoria.length)],
                                            ["Inicio", formatoHora(trayectoria[0].CREATED_AT)],
                                            ["Último", formatoHora(trayectoria[trayectoria.length - 1].CREATED_AT)],
                                        ].map(([k, v]) => (
                                            <div key={k} className="rounded-lg bg-secondary px-2 py-2">
                                                <p className="text-sm font-semibold text-primary">{v}</p>
                                                <p className="text-xs text-tertiary">{k}</p>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {modoRuta === "velocidad" && trayectoria.length > 1 && (
                                    <div className="flex flex-col gap-1.5 rounded-lg bg-secondary p-3 text-sm">
                                        <p className="flex justify-between text-tertiary">
                                            Velocidad máxima <strong className="text-primary">{velocidad.max} km/h</strong>
                                        </p>
                                        <p className="flex justify-between text-tertiary">
                                            Velocidad promedio <strong className="text-primary">{velocidad.avg} km/h</strong>
                                        </p>
                                        <div className="flex justify-between pt-1 text-xs text-tertiary">
                                            {[
                                                ["bg-[#22c55e]", "< 20"],
                                                ["bg-[#f59e0b]", "20–45"],
                                                ["bg-[#ef4444]", "> 45 km/h"],
                                            ].map(([c, t]) => (
                                                <span key={t} className="flex items-center gap-1">
                                                    <span className={cx("h-2 w-4 rounded-full", c)} /> {t}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {rutaCargada && trayectoria.length === 0 && (
                                    <p className="rounded-lg bg-secondary p-3 text-center text-sm text-tertiary">Sin registros para esta fecha.</p>
                                )}

                                {paradas.length > 0 && (
                                    <div className="flex flex-col gap-1.5">
                                        <p className="text-sm font-semibold text-secondary">
                                            {paradas.length} {paradas.length === 1 ? "parada" : "paradas"}
                                        </p>
                                        {paradas.map((p, i) => (
                                            <button
                                                key={i}
                                                type="button"
                                                onClick={() => mapa.current?.volarA(p.lng, p.lat, 16)}
                                                className="flex items-center justify-between rounded-lg px-3 py-2 text-left ring-1 ring-secondary outline-focus-ring ring-inset hover:bg-primary_hover focus-visible:outline-2"
                                            >
                                                <span>
                                                    <span className="block text-sm font-medium text-primary">Parada {i + 1}</span>
                                                    <span className="text-xs text-tertiary">
                                                        {formatoHora(p.inicio)} → {formatoHora(p.fin)}
                                                    </span>
                                                </span>
                                                <Badge size="sm" type="pill-color" color="orange">
                                                    {p.duracion} min
                                                </Badge>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </TabPanel>

                            <TabPanel id="clientes" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
                                <div className="flex items-end gap-2">
                                    <div className="min-w-0 flex-1">
                                        <CampoFecha label="Clientes del día" value={fechaClientes} onChange={setFechaClientes} />
                                    </div>
                                    <Button size="md" isLoading={cargandoClientes} onPress={verClientes}>
                                        Ver clientes
                                    </Button>
                                </div>

                                {clientes.length > 0 && (
                                    <>
                                        <div className="grid grid-cols-3 gap-2 text-center">
                                            {[
                                                ["Pendiente", clientes.filter((c) => c.estado < 2).length, "text-utility-orange-600"],
                                                ["En curso", clientes.filter((c) => c.estado >= 2 && c.estado < 3).length, "text-utility-blue-600"],
                                                ["Entregado", clientes.filter((c) => c.estado >= 3).length, "text-utility-green-600"],
                                            ].map(([k, v, c]) => (
                                                <div key={String(k)} className="rounded-lg bg-secondary px-2 py-2">
                                                    <p className={cx("text-md font-semibold", String(c))}>{v}</p>
                                                    <p className="text-xs text-tertiary">{k}</p>
                                                </div>
                                            ))}
                                        </div>
                                        <ul className="flex flex-col gap-1">
                                            {clientes.map((c, i) => {
                                                const est = estadoEntrega(c.estado);
                                                const tieneGps = c.latitud != null && c.longitud != null;
                                                return (
                                                    <li key={c.id ?? i}>
                                                        <button
                                                            type="button"
                                                            disabled={!tieneGps}
                                                            onClick={() => {
                                                                setClienteActivo(i);
                                                                mapa.current?.mostrarCliente(c, clientesConGps.indexOf(c));
                                                            }}
                                                            className={cx(
                                                                "flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left ring-1 outline-focus-ring ring-inset focus-visible:outline-2 disabled:cursor-default",
                                                                clienteActivo === i
                                                                    ? "bg-brand-primary_alt ring-brand"
                                                                    : "ring-transparent hover:bg-primary_hover",
                                                                !tieneGps && "opacity-60",
                                                            )}
                                                        >
                                                            <span
                                                                className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                                                                style={{ background: colorEstadoEntrega(c.estado) }}
                                                            >
                                                                {i + 1}
                                                            </span>
                                                            <span className="min-w-0 flex-1">
                                                                <span className="block truncate text-sm font-medium text-primary">{c.clienteNombre}</span>
                                                                <span className="block font-mono text-xs text-tertiary">{c.clienteCodigoSAP}</span>
                                                                <span className="mt-1 flex flex-wrap items-center gap-1.5">
                                                                    <Badge size="sm" type="pill-color" color={est.color}>
                                                                        {est.label}
                                                                    </Badge>
                                                                    {c.pedidoSAP && <span className="text-xs text-tertiary">Pedido {c.pedidoSAP}</span>}
                                                                    {!tieneGps && (
                                                                        <span className="flex items-center gap-0.5 text-xs text-error-primary">
                                                                            <MarkerPin01 className="size-3" aria-hidden="true" /> Sin GPS
                                                                        </span>
                                                                    )}
                                                                </span>
                                                            </span>
                                                        </button>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </>
                                )}
                                {clientesCargados && !cargandoClientes && clientes.length === 0 && (
                                    <p className="rounded-lg bg-secondary p-3 text-center text-sm text-tertiary">Sin entregas para esta fecha.</p>
                                )}
                            </TabPanel>
                        </Tabs>
                    </div>
                )}
            </div>

            {/* Nuevo distribuidor */}
            <ModalOverlay isOpen={!!nuevo} onOpenChange={(open) => !open && !guardando && setNuevo(null)} isDismissable={!guardando}>
                <Modal className="max-w-md">
                    <Dialog aria-label="Nuevo distribuidor">
                        {nuevo && (
                            <div className="w-full">
                                <div className="relative flex items-start gap-4 border-b border-secondary p-5">
                                    <FeaturedIcon color="brand" theme="light" size="md" icon={Truck01} />
                                    <div className="pr-8">
                                        <h2 className="text-lg font-semibold text-primary">Nuevo distribuidor</h2>
                                        <p className="text-sm text-tertiary">La ubicación es opcional; la app móvil la actualiza.</p>
                                    </div>
                                    <CloseButton onPress={() => setNuevo(null)} size="lg" className="absolute top-3 right-3" />
                                </div>
                                <div className="flex flex-col gap-4 p-5">
                                    <Input
                                        label="Nombre"
                                        isRequired
                                        placeholder="Nombre del distribuidor"
                                        value={nuevo.nombre}
                                        onChange={(v) => setNuevo({ ...nuevo, nombre: v })}
                                    />
                                    <div className="grid grid-cols-2 gap-3">
                                        <Input
                                            label="Latitud"
                                            placeholder="-17.7833"
                                            inputMode="decimal"
                                            value={nuevo.latitud}
                                            onChange={(v) => setNuevo({ ...nuevo, latitud: v })}
                                        />
                                        <Input
                                            label="Longitud"
                                            placeholder="-63.1824"
                                            inputMode="decimal"
                                            value={nuevo.longitud}
                                            onChange={(v) => setNuevo({ ...nuevo, longitud: v })}
                                        />
                                    </div>
                                    {errorNuevo && <p className="text-sm text-error-primary">{errorNuevo}</p>}
                                </div>
                                <div className="flex justify-end gap-3 border-t border-secondary p-4">
                                    <Button color="secondary" isDisabled={guardando} onPress={() => setNuevo(null)}>
                                        Cancelar
                                    </Button>
                                    <Button isLoading={guardando} showTextWhileLoading onPress={guardarNuevo}>
                                        Guardar
                                    </Button>
                                </div>
                            </div>
                        )}
                    </Dialog>
                </Modal>
            </ModalOverlay>
        </PageContainer>
    );
}
