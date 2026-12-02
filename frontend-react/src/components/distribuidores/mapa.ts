import mapboxgl from "mapbox-gl";
import type { ClienteEntrega, Distribuidor, PuntoTrayectoria } from "@/services/distribuidores.service";

export const ESTILOS_MAPA = [
    { id: "mapbox://styles/mapbox/light-v11", label: "Claro" },
    { id: "mapbox://styles/mapbox/dark-v11", label: "Oscuro" },
    { id: "mapbox://styles/mapbox/streets-v12", label: "Calles" },
    { id: "mapbox://styles/mapbox/satellite-streets-v12", label: "Satélite" },
] as const;

export interface Parada {
    lat: number;
    lng: number;
    inicio: string;
    fin: string;
    duracion: number;
}

const COLOR_MARCA = "#1d4ed8";

export const parseHanaDate = (s: string) => new Date(String(s).replace(" ", "T"));

export const formatoHora = (s: string) => {
    const d = parseHanaDate(s);
    return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" });
};

export function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371000;
    const f1 = (lat1 * Math.PI) / 180;
    const f2 = (lat2 * Math.PI) / 180;
    const df = ((lat2 - lat1) * Math.PI) / 180;
    const dl = ((lng2 - lng1) * Math.PI) / 180;
    const a = Math.sin(df / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

/** Paradas: grupos de puntos a menos de 50 m durante 5 minutos o más. */
export function detectarParadas(puntos: PuntoTrayectoria[]): Parada[] {
    const res: Parada[] = [];
    let i = 0;
    while (i < puntos.length - 1) {
        let j = i + 1;
        while (j < puntos.length && haversine(+puntos[i].LATITUD, +puntos[i].LONGITUD, +puntos[j].LATITUD, +puntos[j].LONGITUD) < 50) j++;
        if (j > i + 1) {
            const duracion = (parseHanaDate(puntos[j - 1].CREATED_AT).getTime() - parseHanaDate(puntos[i].CREATED_AT).getTime()) / 60000;
            if (duracion >= 5)
                res.push({
                    lat: +puntos[i].LATITUD,
                    lng: +puntos[i].LONGITUD,
                    inicio: puntos[i].CREATED_AT,
                    fin: puntos[j - 1].CREATED_AT,
                    duracion: Math.round(duracion),
                });
        }
        i = j > i + 1 ? j : i + 1;
    }
    return res;
}

const kmh = (p1: PuntoTrayectoria, p2: PuntoTrayectoria) => {
    const dist = haversine(+p1.LATITUD, +p1.LONGITUD, +p2.LATITUD, +p2.LONGITUD);
    const dt = (parseHanaDate(p2.CREATED_AT).getTime() - parseHanaDate(p1.CREATED_AT).getTime()) / 1000;
    return dt > 0 ? (dist / dt) * 3.6 : null;
};

export function estadisticasVelocidad(puntos: PuntoTrayectoria[]) {
    const v = puntos
        .slice(0, -1)
        .map((p, i) => kmh(p, puntos[i + 1]))
        .filter((x): x is number => x !== null);
    if (!v.length) return { max: 0, avg: 0 };
    return { max: Math.round(Math.max(...v)), avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length) };
}

const colorVelocidad = (k: number) => (k < 20 ? "#22c55e" : k < 45 ? "#f59e0b" : "#ef4444");
export const colorEstadoEntrega = (e: number) => (e >= 3 ? "#16a34a" : e >= 2 ? "#2563eb" : "#f97316");

const escapar = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const ICONO_AUTO =
    '<path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.85 7h10.29l1.08 3.11H5.77L6.85 7zM19 17H5v-5h14v5z"/><circle cx="7.5" cy="14.5" r="1.5"/><circle cx="16.5" cy="14.5" r="1.5"/>';

/**
 * Encapsula el mapa de Mapbox (marcadores, rutas, paradas, clientes). La pantalla React
 * solo maneja el estado y llama a estos métodos.
 */
export class MapaDistribuidores {
    private map: mapboxgl.Map;
    private marcadores = new Map<number, { marker: mapboxgl.Marker; lng: number; lat: number }>();
    private inicio: mapboxgl.Marker | null = null;
    private fin: mapboxgl.Marker | null = null;
    private paradas: mapboxgl.Marker[] = [];
    private clientes: mapboxgl.Marker[] = [];
    private trafico = false;
    private ultimoDibujo: (() => void) | null = null;
    private onSelect: (d: Distribuidor) => void;

    constructor(container: HTMLElement, estilo: string, onSelect: (d: Distribuidor) => void, onError: (msg: string) => void) {
        this.onSelect = onSelect;
        this.map = new mapboxgl.Map({ container, style: estilo, center: [-63.1824, -17.7833], zoom: 12, accessToken: mapboxgl.accessToken ?? undefined });
        this.map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "bottom-right");
        this.map.on("error", (e) => {
            const status = (e?.error as { status?: number } | undefined)?.status;
            if (status === 401 || status === 403) onError("El token de Mapbox no es válido o no tiene permisos.");
        });
    }

    onLoad(cb: () => void) {
        if (this.map.loaded()) cb();
        else this.map.once("load", cb);
    }

    destruir() {
        this.limpiarTrayectoria();
        this.limpiarClientes();
        this.marcadores.forEach((m) => m.marker.remove());
        this.marcadores.clear();
        this.map.remove();
    }

    resize() {
        this.map.resize();
    }

    private elementoAuto(sel: boolean) {
        const el = document.createElement("button");
        el.type = "button";
        el.style.cssText = `width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .2s;box-shadow:0 4px 12px rgba(0,0,0,.2);`;
        el.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24">${ICONO_AUTO}</svg>`;
        this.pintarAuto(el, sel);
        el.addEventListener("mouseenter", () => (el.style.transform = "scale(1.15)"));
        el.addEventListener("mouseleave", () => (el.style.transform = "scale(1)"));
        return el;
    }

    private pintarAuto(el: HTMLElement, sel: boolean) {
        el.style.background = sel ? COLOR_MARCA : "#fff";
        el.style.border = `2px solid ${sel ? "#1e40af" : "#e5e7eb"}`;
        el.querySelector("svg")?.setAttribute("fill", sel ? "#fff" : "#374151");
    }

    private animar(marker: mapboxgl.Marker, desde: [number, number], hasta: [number, number], ms = 1200) {
        const t0 = performance.now();
        const paso = (now: number) => {
            const t = Math.min((now - t0) / ms, 1);
            const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
            marker.setLngLat([desde[0] + (hasta[0] - desde[0]) * e, desde[1] + (hasta[1] - desde[1]) * e]);
            if (t < 1) requestAnimationFrame(paso);
        };
        requestAnimationFrame(paso);
    }

    /** Crea, mueve o quita los marcadores de distribuidores; encuadra el mapa la primera vez. */
    sincronizar(distribuidores: Distribuidor[], seleccionadoId: number | null, encuadrar = false) {
        const conGps = distribuidores.filter((d) => d.LATITUD != null && d.LONGITUD != null);
        for (const [id, e] of this.marcadores) {
            if (!conGps.some((d) => d.ID === id)) {
                e.marker.remove();
                this.marcadores.delete(id);
            }
        }
        for (const d of conGps) {
            const lng = d.LONGITUD!;
            const lat = d.LATITUD!;
            const sel = d.ID === seleccionadoId;
            const existente = this.marcadores.get(d.ID);
            if (existente) {
                this.pintarAuto(existente.marker.getElement(), sel);
                if (existente.lng !== lng || existente.lat !== lat) {
                    this.animar(existente.marker, [existente.lng, existente.lat], [lng, lat]);
                    existente.lng = lng;
                    existente.lat = lat;
                }
            } else {
                const el = this.elementoAuto(sel);
                el.setAttribute("aria-label", `Distribuidor ${d.NOMBRE}`);
                el.addEventListener("click", () => this.onSelect(d));
                const marker = new mapboxgl.Marker({ element: el, anchor: "center" }).setLngLat([lng, lat]).addTo(this.map);
                this.marcadores.set(d.ID, { marker, lng, lat });
            }
        }
        if (!encuadrar) return;
        if (conGps.length > 1) {
            const b = new mapboxgl.LngLatBounds();
            conGps.forEach((d) => b.extend([d.LONGITUD!, d.LATITUD!]));
            this.map.fitBounds(b, { padding: 80, maxZoom: 14 });
        } else if (conGps.length === 1) this.map.flyTo({ center: [conGps[0].LONGITUD!, conGps[0].LATITUD!], zoom: 14 });
    }

    volarA(lng: number, lat: number, zoom = 15) {
        this.map.flyTo({ center: [lng, lat], zoom, speed: 1.3 });
    }

    cambiarEstilo(estilo: string, alTerminar: () => void) {
        this.marcadores.forEach((m) => m.marker.remove());
        this.marcadores.clear();
        this.limpiarTrayectoria();
        this.map.once("styledata", () => {
            alTerminar();
            if (this.trafico) this.aplicarTrafico();
            this.ultimoDibujo?.();
        });
        this.map.setStyle(estilo);
    }

    private aplicarTrafico() {
        if (!this.map.getSource("mapbox-traffic")) {
            this.map.addSource("mapbox-traffic", { type: "vector", url: "mapbox://mapbox.mapbox-traffic-v1" });
            this.map.addLayer({
                id: "traffic-layer",
                type: "line",
                source: "mapbox-traffic",
                "source-layer": "traffic",
                paint: {
                    "line-width": 3,
                    "line-color": ["match", ["get", "congestion"], "low", "#00c853", "moderate", "#ff9800", "heavy", "#f44336", "severe", "#b71c1c", "#aaa"],
                },
            });
        } else this.map.setLayoutProperty("traffic-layer", "visibility", "visible");
    }

    setTrafico(on: boolean) {
        this.trafico = on;
        if (on) this.aplicarTrafico();
        else if (this.map.getLayer("traffic-layer")) this.map.setLayoutProperty("traffic-layer", "visibility", "none");
    }

    limpiarTrayectoria() {
        if (this.map.getLayer("ruta-line")) this.map.removeLayer("ruta-line");
        if (this.map.getSource("ruta")) this.map.removeSource("ruta");
        this.inicio?.remove();
        this.fin?.remove();
        this.inicio = this.fin = null;
        this.paradas.forEach((m) => m.remove());
        this.paradas = [];
    }

    olvidarDibujo() {
        this.ultimoDibujo = null;
        this.limpiarTrayectoria();
    }

    private punto(color: string, lngLat: [number, number]) {
        const el = document.createElement("div");
        el.style.cssText = `width:12px;height:12px;border-radius:50%;background:${color};border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,.4)`;
        return new mapboxgl.Marker({ element: el }).setLngLat(lngLat).addTo(this.map);
    }

    private marcarParadas(paradas: Parada[]) {
        paradas.forEach((p, i) => {
            const size = Math.min(38, Math.max(22, 22 + Math.floor(p.duracion / 10) * 3));
            const el = document.createElement("div");
            el.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:#f97316;border:2.5px solid white;box-shadow:0 2px 8px rgba(249,115,22,.6);display:flex;align-items:center;justify-content:center;font-size:${size < 28 ? 9 : 11}px;font-weight:600;color:white;cursor:pointer;`;
            el.textContent = String(i + 1);
            const popup = new mapboxgl.Popup({ offset: size / 2 + 4, closeButton: false }).setHTML(
                `<div style="font-size:12px;line-height:1.5;padding:2px 4px"><b>Parada ${i + 1}</b><br>${formatoHora(p.inicio)} → ${formatoHora(p.fin)}<br><b>${p.duracion} min</b></div>`,
            );
            this.paradas.push(new mapboxgl.Marker({ element: el }).setLngLat([p.lng, p.lat]).setPopup(popup).addTo(this.map));
        });
    }

    /** Ruta del día ajustada a las calles (Map Matching); si no hay coincidencia, usa el GPS crudo. */
    async dibujarTrayectoriaCalles(puntos: PuntoTrayectoria[], paradas: Parada[]) {
        if (puntos.length === 0) return;
        const crudo: [number, number][] = puntos.map((p) => [+p.LONGITUD, +p.LATITUD]);
        const ajustado = await this.ajustarACalles(puntos);
        const dibujar = () => {
            this.limpiarTrayectoria();
            const coords = ajustado ?? crudo;
            this.map.addSource("ruta", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } } });
            this.map.addLayer({
                id: "ruta-line",
                type: "line",
                source: "ruta",
                paint: { "line-color": COLOR_MARCA, "line-width": 4, "line-dasharray": [2, 1.5] },
            });
            this.inicio = this.punto("#22c55e", crudo[0]);
            this.fin = this.punto("#ef4444", crudo[crudo.length - 1]);
            this.marcarParadas(paradas);
            const b = new mapboxgl.LngLatBounds();
            coords.forEach((c) => b.extend(c));
            this.map.fitBounds(b, { padding: 80 });
        };
        this.ultimoDibujo = dibujar;
        dibujar();
    }

    /** Ruta coloreada por velocidad (verde < 20, ámbar 20–45, rojo > 45 km/h). */
    dibujarTrayectoriaVelocidad(puntos: PuntoTrayectoria[], paradas: Parada[]) {
        if (puntos.length < 2) return;
        const dibujar = () => {
            this.limpiarTrayectoria();
            const features = puntos.slice(0, -1).map((p1, i) => {
                const p2 = puntos[i + 1];
                return {
                    type: "Feature" as const,
                    properties: { color: colorVelocidad(kmh(p1, p2) ?? 0) },
                    geometry: {
                        type: "LineString" as const,
                        coordinates: [
                            [+p1.LONGITUD, +p1.LATITUD],
                            [+p2.LONGITUD, +p2.LATITUD],
                        ],
                    },
                };
            });
            this.map.addSource("ruta", { type: "geojson", data: { type: "FeatureCollection", features } });
            this.map.addLayer({
                id: "ruta-line",
                type: "line",
                source: "ruta",
                layout: { "line-cap": "round", "line-join": "round" },
                paint: { "line-color": ["get", "color"], "line-width": 5 },
            });
            const crudo: [number, number][] = puntos.map((p) => [+p.LONGITUD, +p.LATITUD]);
            this.inicio = this.punto("#22c55e", crudo[0]);
            this.fin = this.punto("#ef4444", crudo[crudo.length - 1]);
            this.marcarParadas(paradas);
            const b = new mapboxgl.LngLatBounds();
            crudo.forEach((c) => b.extend(c));
            this.map.fitBounds(b, { padding: 80 });
        };
        this.ultimoDibujo = dibujar;
        dibujar();
    }

    private async ajustarACalles(puntos: PuntoTrayectoria[]): Promise<[number, number][] | null> {
        const paso = Math.ceil(puntos.length / 100);
        const muestra: PuntoTrayectoria[] = [];
        for (let i = 0; i < puntos.length; i += paso) muestra.push(puntos[i]);
        if (muestra[muestra.length - 1] !== puntos[puntos.length - 1]) muestra.push(puntos[puntos.length - 1]);
        const coords = muestra.map((p) => `${+p.LONGITUD},${+p.LATITUD}`).join(";");
        const radios = muestra.map(() => "50").join(";");
        try {
            const r = await fetch(
                `https://api.mapbox.com/matching/v5/mapbox/driving/${coords}?access_token=${mapboxgl.accessToken}&geometries=geojson&radiuses=${radios}&overview=full&tidy=true`,
            );
            const data = await r.json();
            if (data.code === "Ok" && data.matchings?.length)
                return data.matchings.flatMap((m: { geometry: { coordinates: [number, number][] } }) => m.geometry.coordinates);
        } catch {
            /* sin coincidencia: se usa el GPS crudo */
        }
        return null;
    }

    limpiarClientes() {
        this.clientes.forEach((m) => m.remove());
        this.clientes = [];
        if (this.map.getLayer("ruta-clientes")) this.map.removeLayer("ruta-clientes");
        if (this.map.getSource("ruta-clientes")) this.map.removeSource("ruta-clientes");
    }

    /** Marcadores numerados de clientes del día y ruta óptima entre ellos (Optimization/Directions API). */
    async dibujarClientes(clientes: ClienteEntrega[]) {
        const conGps = clientes.filter((c) => c.latitud != null && c.longitud != null);
        this.limpiarClientes();
        if (!conGps.length) return;
        conGps.forEach((c, i) => {
            const el = document.createElement("div");
            el.style.cssText = `width:28px;height:28px;border-radius:50%;background:${colorEstadoEntrega(c.estado)};border:2.5px solid white;box-shadow:0 2px 8px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;color:white;cursor:pointer;`;
            el.textContent = String(clientes.indexOf(c) + 1);
            const popup = new mapboxgl.Popup({ offset: 16, closeButton: false }).setHTML(
                `<div style="font-size:12px;line-height:1.6;padding:2px 4px"><b>${escapar(c.clienteNombre)}</b><br>${escapar(c.clienteCodigoSAP)}${c.pedidoSAP ? "<br>Pedido: " + escapar(String(c.pedidoSAP)) : ""}</div>`,
            );
            this.clientes[i] = new mapboxgl.Marker({ element: el }).setLngLat([c.longitud!, c.latitud!]).setPopup(popup).addTo(this.map);
        });
        if (conGps.length < 2) {
            this.map.flyTo({ center: [conGps[0].longitud!, conGps[0].latitud!], zoom: 14 });
            return;
        }
        const coords = conGps.map((c) => `${c.longitud},${c.latitud}`).join(";");
        try {
            const optim = conGps.length <= 12;
            const api = optim
                ? `https://api.mapbox.com/optimized-trips/v1/mapbox/driving/${coords}?access_token=${mapboxgl.accessToken}&geometries=geojson&source=first&destination=last&roundtrip=false&overview=full`
                : `https://api.mapbox.com/directions/v5/mapbox/driving/${coords}?access_token=${mapboxgl.accessToken}&geometries=geojson&overview=full`;
            const data = await (await fetch(api)).json();
            const geometry = optim ? data.trips?.[0]?.geometry : data.routes?.[0]?.geometry;
            if (geometry) {
                this.map.addSource("ruta-clientes", { type: "geojson", data: { type: "Feature", properties: {}, geometry } });
                this.map.addLayer({
                    id: "ruta-clientes",
                    type: "line",
                    source: "ruta-clientes",
                    paint: { "line-color": "#7c3aed", "line-width": 4, "line-dasharray": [2, 1.5] },
                });
            }
        } catch {
            /* sin ruta: quedan solo los marcadores */
        }
        const b = new mapboxgl.LngLatBounds();
        conGps.forEach((c) => b.extend([c.longitud!, c.latitud!]));
        this.map.fitBounds(b, { padding: 80 });
    }

    /** Centra en un cliente y abre su ventana (índice dentro de los clientes con GPS). */
    mostrarCliente(c: ClienteEntrega, indiceConGps: number) {
        if (c.latitud == null || c.longitud == null) return;
        this.map.flyTo({ center: [c.longitud, c.latitud], zoom: 17, speed: 1.4 });
        const m = this.clientes[indiceConGps];
        if (m) window.setTimeout(() => m.togglePopup(), 600);
    }
}
