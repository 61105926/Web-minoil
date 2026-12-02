import { useCallback, useEffect, useState } from "react";
import { Calendar, Link03, Package } from "@untitledui/icons";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { toast } from "@/components/app/toast";
import { Tab, TabList, TabPanel, Tabs } from "@/components/application/tabs/tabs";
import { NativeSelect } from "@/components/base/select/select-native";
import { TabAsignacion } from "@/components/programacion/tab-asignacion";
import { TabCatalogo } from "@/components/programacion/tab-catalogo";
import { TabProgramacion } from "@/components/programacion/tab-programacion";
import svc, { type PlayerSap, type PlayersTask, type ProductoSAP, type Ruta, type TradeItem } from "@/services/categoria-relevamiento.service";

export default function ProgramacionRelevamiento() {
    const [productos, setProductos] = useState<ProductoSAP[]>([]);
    const [tradeItems, setTradeItems] = useState<TradeItem[]>([]);
    const [asignaciones, setAsignaciones] = useState<PlayerSap[]>([]);
    const [tareas, setTareas] = useState<PlayersTask[]>([]);
    const [ciudades, setCiudades] = useState<{ code: string; name: string }[]>([]);
    const [rutas, setRutas] = useState<Ruta[]>([]);
    const [cargandoCatalogos, setCargandoCatalogos] = useState(true);
    const [cargandoTareas, setCargandoTareas] = useState(false);
    const [seccion, setSeccion] = useState<string>("asignacion");

    const cargarTareas = useCallback(async () => {
        setCargandoTareas(true);
        try {
            setTareas(await svc.getTareas());
        } catch {
            toast.error("No se pudieron cargar las programaciones");
        } finally {
            setCargandoTareas(false);
        }
    }, []);

    const cargarAsignaciones = useCallback(async () => {
        setAsignaciones(await svc.getAllPlayerSap());
    }, []);

    const cargarTradeItems = useCallback(async () => {
        setTradeItems(await svc.getTradeItems());
    }, []);

    useEffect(() => {
        const fallas: string[] = [];
        const tomar = <T,>(r: PromiseSettledResult<T>, nombre: string, set: (v: T) => void) => {
            if (r.status === "fulfilled") set(r.value);
            else fallas.push(nombre);
        };
        Promise.allSettled([svc.getProductos(), svc.getTradeItems(), svc.getAllPlayerSap(), svc.getCiudades(), svc.getRutas()])
            .then(([p, ti, asig, ciu, rts]) => {
                tomar(p, "productos", setProductos);
                tomar(ti, "competidores", setTradeItems);
                tomar(asig, "asignaciones", setAsignaciones);
                tomar(ciu, "ciudades", setCiudades);
                tomar(rts, "rutas", setRutas);
                if (fallas.length) toast.error("No se pudieron cargar algunos datos", `Faltan: ${fallas.join(", ")}. Recarga la página.`);
            })
            .finally(() => setCargandoCatalogos(false));
        cargarTareas();
    }, [cargarTareas]);

    return (
        <PageContainer>
            <PageHeader title="Programación de relevamiento" description="Competidores, asignaciones y programación de campo." />

            <Tabs className="mt-6" selectedKey={seccion} onSelectionChange={(k) => setSeccion(String(k))}>
                {/* En pantallas chicas las secciones se eligen con un select nativo. */}
                <NativeSelect
                    aria-label="Sección"
                    className="md:hidden"
                    value={seccion}
                    onChange={(e) => setSeccion(e.target.value)}
                    options={[
                        { value: "asignacion", label: `Asignación (${asignaciones.length})` },
                        { value: "programacion", label: `Programación (${tareas.length})` },
                        { value: "catalogo", label: `Catálogo (${tradeItems.length})` },
                    ]}
                />
                <TabList type="button-border" size="sm" aria-label="Secciones" className="hidden w-max md:flex">
                    <Tab id="asignacion" icon={Link03} badge={asignaciones.length}>
                        Asignación
                    </Tab>
                    <Tab id="programacion" icon={Calendar} badge={tareas.length}>
                        Programación
                    </Tab>
                    <Tab id="catalogo" icon={Package} badge={tradeItems.length}>
                        Catálogo
                    </Tab>
                </TabList>

                <TabPanel id="asignacion" className="mt-6">
                    <TabAsignacion
                        asignaciones={asignaciones}
                        productos={productos}
                        tradeItems={tradeItems}
                        cargando={cargandoCatalogos}
                        recargar={cargarAsignaciones}
                    />
                </TabPanel>
                <TabPanel id="programacion" className="mt-6">
                    <TabProgramacion
                        tareas={tareas}
                        setTareas={setTareas}
                        productos={productos}
                        tradeItems={tradeItems}
                        ciudades={ciudades}
                        rutas={rutas}
                        cargando={cargandoTareas}
                        recargar={cargarTareas}
                    />
                </TabPanel>
                <TabPanel id="catalogo" className="mt-6">
                    <TabCatalogo tradeItems={tradeItems} cargando={cargandoCatalogos} recargar={cargarTradeItems} />
                </TabPanel>
            </Tabs>
        </PageContainer>
    );
}
