import { Fragment, type PropsWithChildren, useEffect, useId, useState } from "react";
import {
    Announcement01,
    CalendarCheck01,
    Car01,
    ChevronSelectorVertical,
    X as CloseIcon,
    Hourglass03,
    LayoutLeft,
    LogOut01,
    Menu02,
    Monitor01,
    Moon01,
    PackageSearch,
    RefreshCw05,
    ShieldTick,
    Sun,
    Truck01,
} from "@untitledui/icons";
import type { Selection } from "react-aria-components";
import {
    Button as AriaButton,
    Dialog as AriaDialog,
    DialogTrigger as AriaDialogTrigger,
    Link as AriaLink,
    Modal as AriaModal,
    ModalOverlay as AriaModalOverlay,
} from "react-aria-components";
import { useLocation } from "react-router";
import { NavList } from "@/components/application/app-navigation/base-components/nav-list";
import type { NavItemType } from "@/components/application/app-navigation/config";
import { Avatar } from "@/components/base/avatar/avatar";
import { ButtonUtility } from "@/components/base/buttons/button-utility";
import { Dropdown } from "@/components/base/dropdown/dropdown";
import { Tooltip } from "@/components/base/tooltip/tooltip";
import { usePermisos } from "@/providers/permisos-provider";
import { useTheme } from "@/providers/theme-provider";
import authService from "@/services/auth.service";
import { cx } from "@/utils/cx";

type ItemMenu = NavItemType & {
    icon: NonNullable<NavItemType["icon"]>;
    href: string;
};

export interface GrupoNav {
    titulo: string;
    items: ItemMenu[];
    /** Va al pie del menú, junto a la cuenta, separado del trabajo diario. */
    abajo?: boolean;
}

/** El menú por áreas. Cada nombre es el mismo título que muestra la pantalla al abrirla. */
export const NAV_GRUPOS: GrupoNav[] = [
    {
        titulo: "Relevamiento",
        items: [
            { label: "Relevamiento de impostor", href: "/relevamiento-impostor", icon: PackageSearch },
            { label: "Reemplazo de cerveza", href: "/reemplazo-cerveza", icon: RefreshCw05 },
            { label: "Programación de relevamiento", href: "/programacion-relevamiento", icon: CalendarCheck01 },
            { label: "R-15", href: "/r-15", icon: Hourglass03 },
        ],
    },
    { titulo: "Marketing", items: [{ label: "Materiales POP", href: "/materiales", icon: Announcement01 }] },
    {
        titulo: "Logística",
        items: [
            { label: "Distribuidores", href: "/distribuidores", icon: Truck01 },
            { label: "Control de vehículo", href: "/control-vehiculo", icon: Car01 },
        ],
    },
    { titulo: "Administración", abajo: true, items: [{ label: "Permisos", href: "/permisos", icon: ShieldTick }] },
];

/** Todos los módulos en el orden del menú. */
export const NAV_ITEMS: ItemMenu[] = NAV_GRUPOS.flatMap((grupo) => grupo.items);

/** 296 y no 280: así entra entero "Programación de relevamiento", el nombre más largo. */
const ANCHO = 296;
const ANCHO_COLAPSADO = 68;
const CLAVE_COLAPSADO = "minoil:menu-colapsado";

const useIsDark = () => {
    const { theme } = useTheme();
    if (theme !== "system") return theme === "dark";
    return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
};

export const MinoilLogo = ({ className }: { className?: string }) => {
    const dark = useIsDark();
    return <img src={dark ? "/logo-minoil-dark.png" : "/logo-minoil.png"} alt="Minoil S.A." className={cx("h-7 w-auto", className)} />;
};

const EN_MINUSCULA = new Set(["de", "del", "la", "las", "los", "y", "e"]);

/** SAP a veces guarda los nombres en mayúsculas: "JUAN DE LA CRUZ" se muestra "Juan de la Cruz". Si ya trae minúsculas, va tal cual. */
const nombrePropio = (valor: string) =>
    /\p{Ll}/u.test(valor)
        ? valor
        : valor
              .toLowerCase()
              .split(" ")
              .map((parte, i) => (i > 0 && EN_MINUSCULA.has(parte) ? parte : parte.charAt(0).toUpperCase() + parte.slice(1)))
              .join(" ");

const inicial = (valor?: string) => valor?.match(/\p{L}/u)?.[0]?.toUpperCase() ?? "";

const usuarioActual = () => {
    const user = authService.getUser();
    const nombre = nombrePropio(user?.fullName || user?.username || "Usuario");
    // Inicial del nombre y del apellido ("Juan Carlos Pérez López" → JP). Sin letras (solo la CI), el avatar muestra un ícono.
    const iniciales =
        user?.nombre && user.apellido
            ? inicial(user.nombre) + inicial(user.apellido)
            : nombre
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((parte) => inicial(parte))
                  .join("");
    return {
        nombre,
        cargo: user?.cargo ? nombrePropio(user.cargo) : undefined,
        // El usuario (AD o CI) solo aparece aparte cuando hay un nombre que mostrar en su lugar.
        usuario: user?.fullName ? user.username : undefined,
        email: user?.email,
        iniciales: iniciales || undefined,
    };
};

/** Commit y fecha de la compilación del panel (vite.config.ts). En producción el backend va en la misma imagen. */
const textoVersion = () => {
    if (import.meta.env.DEV) return "Versión de desarrollo";
    const fecha = new Date(__APP_VERSION__.fecha);
    const cuando = Number.isNaN(fecha.getTime())
        ? ""
        : new Intl.DateTimeFormat("es-BO", {
              day: "numeric",
              month: "short",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
              timeZone: "America/La_Paz",
          }).format(fecha);
    if (__APP_VERSION__.commit) return [`Versión ${__APP_VERSION__.commit}`, cuando].filter(Boolean).join(" · ");
    return cuando ? `Versión del ${cuando}` : "Versión sin datos";
};

/** Menú de cuenta: nombre, cargo, usuario, tema (claro / oscuro / sistema), cerrar sesión y versión. */
const MenuCuenta = ({ colapsado }: { colapsado?: boolean }) => {
    const { theme, setTheme } = useTheme();
    const { nombre, cargo, usuario, email, iniciales } = usuarioActual();

    return (
        <Dropdown.Root>
            <AriaButton
                aria-label="Menú de cuenta"
                className={({ isPressed, isFocusVisible, isHovered }) =>
                    cx(
                        "flex w-full items-center gap-3 rounded-xl text-left outline-focus-ring transition duration-100 ease-linear",
                        colapsado ? "justify-center p-1" : "p-3 ring-1 ring-secondary ring-inset",
                        (isHovered || isPressed) && "bg-primary_hover",
                        isFocusVisible && "outline-2 outline-offset-2",
                    )
                }
            >
                <Avatar size="md" initials={iniciales} alt={nombre} />
                {!colapsado && (
                    <>
                        <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-primary">{nombre}</span>
                            {(cargo || email) && <span className="block truncate text-sm text-tertiary">{cargo || email}</span>}
                        </span>
                        <ChevronSelectorVertical className="size-4 shrink-0 text-fg-quaternary" aria-hidden="true" />
                    </>
                )}
            </AriaButton>
            <Dropdown.Popover placement={colapsado ? "right bottom" : "top"} className="w-72">
                <div className="flex items-start gap-3 border-b border-secondary px-4 py-3">
                    <Avatar size="md" initials={iniciales} alt={nombre} />
                    <div className="min-w-0 flex-1">
                        {/* Acá el nombre va entero, aunque ocupe dos líneas: en la tarjeta del menú se corta. */}
                        <p className="text-sm font-semibold break-words text-primary">{nombre}</p>
                        {cargo && <p className="truncate text-sm text-tertiary">{cargo}</p>}
                        {usuario && <p className="mt-1 truncate text-xs text-quaternary">Usuario: {usuario}</p>}
                        {email && <p className="truncate text-xs text-quaternary">{email}</p>}
                    </div>
                </div>
                <Dropdown.Menu
                    aria-label="Opciones de cuenta"
                    onAction={(key) => {
                        if (key === "salir") authService.logout();
                    }}
                >
                    <Dropdown.Section
                        aria-label="Tema"
                        selectionMode="single"
                        selectedKeys={[theme]}
                        onSelectionChange={(keys: Selection) => {
                            const elegido = [...(keys as Set<string>)][0];
                            if (elegido) setTheme(elegido as "light" | "dark" | "system");
                        }}
                    >
                        <Dropdown.SectionHeader className="px-4 pt-2 pb-1 text-xs font-medium text-tertiary">Tema</Dropdown.SectionHeader>
                        <Dropdown.Item id="light" icon={Sun} label="Claro" />
                        <Dropdown.Item id="dark" icon={Moon01} label="Oscuro" />
                        <Dropdown.Item id="system" icon={Monitor01} label="Según el sistema" />
                    </Dropdown.Section>
                    <Dropdown.Separator />
                    <Dropdown.Item id="salir" icon={LogOut01} label="Cerrar sesión" />
                </Dropdown.Menu>
                <p className="border-t border-secondary px-4 py-2.5 text-xs text-quaternary">{textoVersion()}</p>
            </Dropdown.Popover>
        </Dropdown.Root>
    );
};

/** Enlace de solo ícono con el nombre en un tooltip (menú minimizado). Navega dentro de la app. */
const EnlaceIcono = ({ item, actual }: { item: ItemMenu; actual: boolean }) => (
    <Tooltip title={item.label} placement="right">
        <AriaLink
            href={item.href}
            aria-label={item.label}
            aria-current={actual ? "page" : undefined}
            className={cx(
                "group/item flex size-10 items-center justify-center rounded-md outline-focus-ring transition duration-100 ease-linear hover:bg-primary_hover focus-visible:outline-2 focus-visible:outline-offset-2",
                actual && "bg-secondary hover:bg-secondary_hover",
            )}
        >
            <item.icon
                aria-hidden="true"
                className={cx("size-5 text-fg-quaternary group-hover/item:text-fg-quaternary_hover", actual && "text-fg-quaternary_hover")}
            />
        </AriaLink>
    </Tooltip>
);

/** Un área del menú: su título y sus módulos, como en las secciones con subtítulo de Untitled UI. */
const SeccionMenu = ({ grupo, activeUrl }: { grupo: GrupoNav; activeUrl: string }) => {
    const id = useId();
    return (
        <div role="group" aria-labelledby={id}>
            <p id={id} className="px-1 pb-1 text-xs font-bold text-quaternary uppercase">
                {grupo.titulo}
            </p>
            <NavList activeUrl={activeUrl} items={grupo.items} className="px-0 pt-0" />
        </div>
    );
};

/** Las mismas áreas con el menú minimizado: solo íconos, con una línea entre un área y la siguiente. */
const IconosMenu = ({ grupos, activeUrl }: { grupos: GrupoNav[]; activeUrl: string }) => (
    <>
        {grupos.map((grupo, i) => (
            <Fragment key={grupo.titulo}>
                {i > 0 && <hr aria-hidden="true" className="my-2 h-px w-6 border-none bg-border-secondary" />}
                <ul aria-label={grupo.titulo} className="flex flex-col items-center gap-0.5">
                    {grupo.items.map((item) => (
                        <li key={item.href}>
                            <EnlaceIcono item={item} actual={activeUrl === item.href} />
                        </li>
                    ))}
                </ul>
            </Fragment>
        ))}
    </>
);

const ContenidoMenu = ({ activeUrl, colapsado, onColapsar }: { activeUrl: string; colapsado: boolean; onColapsar?: () => void }) => {
    // Solo los módulos que el usuario tiene (la misma regla bloquea las rutas); un área sin ninguno no se muestra.
    const { puedeVer } = usePermisos();
    const grupos = NAV_GRUPOS.map((grupo) => ({ ...grupo, items: grupo.items.filter((item) => puedeVer(item.href)) })).filter(
        (grupo) => grupo.items.length > 0,
    );
    const arriba = grupos.filter((grupo) => !grupo.abajo);
    const abajo = grupos.filter((grupo) => grupo.abajo);
    return (
        <aside
            style={{ width: colapsado ? ANCHO_COLAPSADO : undefined }}
            className={cx(
                "flex h-full max-w-full flex-col justify-between overflow-x-hidden overflow-y-auto border-secondary bg-primary pt-4 transition-[width] duration-200 ease-out md:border-r lg:pt-5",
                !colapsado && "w-full lg:w-74",
            )}
        >
            <div className={cx("flex items-center gap-2", colapsado ? "flex-col px-3" : "justify-between px-4 lg:px-5")}>
                {colapsado ? <img src="/favicon.png" alt="Minoil S.A." className="size-8 rounded-md" /> : <MinoilLogo />}
                {onColapsar && (
                    <ButtonUtility
                        size="sm"
                        color="tertiary"
                        icon={LayoutLeft}
                        tooltip={colapsado ? "Expandir menú" : "Minimizar menú"}
                        tooltipPlacement={colapsado ? "right" : "bottom"}
                        onPress={onColapsar}
                    />
                )}
            </div>

            {arriba.length > 0 && (
                <nav aria-label="Módulos" className={cx("mt-5 flex flex-col", colapsado ? "items-center px-3" : "gap-5 px-4")}>
                    {colapsado ? (
                        <IconosMenu grupos={arriba} activeUrl={activeUrl} />
                    ) : (
                        arriba.map((grupo) => <SeccionMenu key={grupo.titulo} grupo={grupo} activeUrl={activeUrl} />)
                    )}
                </nav>
            )}

            <div className={cx("mt-auto flex flex-col gap-4 py-4 lg:py-5", colapsado ? "px-2" : "px-4")}>
                {abajo.length > 0 && (
                    <nav aria-label="Administración" className={cx("flex flex-col", colapsado ? "items-center" : "gap-5")}>
                        {colapsado ? (
                            <IconosMenu grupos={abajo} activeUrl={activeUrl} />
                        ) : (
                            abajo.map((grupo) => <SeccionMenu key={grupo.titulo} grupo={grupo} activeUrl={activeUrl} />)
                        )}
                    </nav>
                )}
                <MenuCuenta colapsado={colapsado} />
            </div>
        </aside>
    );
};

/** Cabecera con menú desplegable para pantallas chicas; se cierra al navegar. */
const CabeceraMovil = ({ activeUrl }: { activeUrl: string }) => {
    const [abierto, setAbierto] = useState(false);
    useEffect(() => setAbierto(false), [activeUrl]);

    return (
        <AriaDialogTrigger isOpen={abierto} onOpenChange={setAbierto}>
            <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-secondary bg-primary p-3 pl-4 lg:hidden">
                <MinoilLogo className="h-6" />
                <AriaButton
                    aria-label="Abrir menú"
                    className="flex items-center justify-center rounded-lg p-2 text-fg-secondary outline-focus-ring hover:bg-primary_hover focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                    <Menu02 className="size-6" />
                </AriaButton>
            </header>

            <AriaModalOverlay
                isDismissable
                className={({ isEntering, isExiting }) =>
                    cx(
                        "fixed inset-0 z-50 cursor-pointer bg-overlay/70 pr-16 backdrop-blur-md lg:hidden",
                        isEntering && "duration-300 ease-in-out animate-in fade-in",
                        isExiting && "duration-200 ease-in-out animate-out fade-out",
                    )
                }
            >
                <AriaButton
                    aria-label="Cerrar menú"
                    onPress={() => setAbierto(false)}
                    className="fixed top-2.5 right-3 flex cursor-pointer items-center justify-center rounded-lg p-2 text-fg-white/70 outline-focus-ring hover:bg-white/10 hover:text-fg-white focus-visible:outline-2"
                >
                    <CloseIcon className="size-6" />
                </AriaButton>
                <AriaModal className="w-full max-w-74 cursor-auto will-change-transform">
                    <AriaDialog aria-label="Menú" className="h-dvh outline-hidden">
                        <ContenidoMenu activeUrl={activeUrl} colapsado={false} />
                    </AriaDialog>
                </AriaModal>
            </AriaModalOverlay>
        </AriaDialogTrigger>
    );
};

const leerColapsado = () => {
    try {
        return localStorage.getItem(CLAVE_COLAPSADO) === "1";
    } catch {
        return false;
    }
};

/** Layout de todas las pantallas autenticadas: menú lateral fijo (minimizable) en escritorio, cabecera con menú en móvil. */
export const AppShell = ({ children }: PropsWithChildren) => {
    const { pathname } = useLocation();
    const [colapsado, setColapsado] = useState(leerColapsado);

    const alternar = () =>
        setColapsado((v) => {
            try {
                localStorage.setItem(CLAVE_COLAPSADO, v ? "0" : "1");
            } catch {
                /* preferencia no persistente */
            }
            // El mapa y otros elementos con tamaño fijo se reajustan con este evento.
            window.setTimeout(() => window.dispatchEvent(new Event("resize")), 220);
            return !v;
        });

    const ancho = colapsado ? ANCHO_COLAPSADO : ANCHO;

    return (
        <div className="flex min-h-dvh flex-col bg-primary lg:flex-row" style={{ "--menu-ancho": `${ancho}px` } as React.CSSProperties}>
            <CabeceraMovil activeUrl={pathname} />

            <div className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex">
                <ContenidoMenu activeUrl={pathname} colapsado={colapsado} onColapsar={alternar} />
            </div>
            <div style={{ width: ancho }} className="hidden shrink-0 transition-[width] duration-200 ease-out lg:block" />

            <main className="min-w-0 flex-1 bg-primary">{children}</main>
        </div>
    );
};
