import { type PropsWithChildren, useEffect, useState } from "react";
import {
    Announcement01,
    CalendarCheck01,
    Car01,
    ChevronSelectorVertical,
    X as CloseIcon,
    LayoutLeft,
    LogOut01,
    Menu02,
    Monitor01,
    Moon01,
    PackageSearch,
    RefreshCw05,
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
import { useTheme } from "@/providers/theme-provider";
import authService from "@/services/auth.service";
import { cx } from "@/utils/cx";
import { perfilVehiculoActual } from "@/utils/perfil-vehiculo";

type ItemMenu = NavItemType & {
    icon: NonNullable<NavItemType["icon"]>;
    href: string;
    /** Solo para choferes y jefes de distribución (según el cargo del token). */
    soloPerfilVehiculo?: boolean;
};

export const NAV_ITEMS: ItemMenu[] = [
    { label: "Relevamiento de Impostor", href: "/relevamiento-impostor", icon: PackageSearch },
    { label: "Reemplazo de cerveza", href: "/reemplazo-cerveza", icon: RefreshCw05 },
    { label: "Programación Relevamiento", href: "/programacion-relevamiento", icon: CalendarCheck01 },
    { label: "Materiales POP", href: "/materiales", icon: Announcement01 },
    { label: "Distribuidores", href: "/distribuidores", icon: Truck01 },
    { label: "Control de vehículo", href: "/control-vehiculo", icon: Car01, soloPerfilVehiculo: true },
];

/** Módulos que ve el usuario actual. */
const itemsVisibles = () => {
    const conPerfil = perfilVehiculoActual() !== null;
    return NAV_ITEMS.filter((item) => !item.soloPerfilVehiculo || conPerfil);
};

const ANCHO = 280;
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

const usuarioActual = () => {
    const user = authService.getUser();
    const nombre: string = user?.fullName || user?.username || "Usuario";
    const iniciales = nombre
        .split(/[\s.]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase())
        .join("");
    return { nombre, email: user?.email as string | undefined, iniciales: iniciales || "U" };
};

/** Menú de cuenta: nombre, correo, tema (claro / oscuro / sistema) y cerrar sesión. */
const MenuCuenta = ({ colapsado }: { colapsado?: boolean }) => {
    const { theme, setTheme } = useTheme();
    const { nombre, email, iniciales } = usuarioActual();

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
                            {email && <span className="block truncate text-sm text-tertiary">{email}</span>}
                        </span>
                        <ChevronSelectorVertical className="size-4 shrink-0 text-fg-quaternary" aria-hidden="true" />
                    </>
                )}
            </AriaButton>
            <Dropdown.Popover placement={colapsado ? "right bottom" : "top"} className="w-64">
                <div className="flex items-center gap-3 border-b border-secondary px-4 py-3">
                    <Avatar size="md" initials={iniciales} alt={nombre} />
                    <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-primary">{nombre}</p>
                        {email && <p className="truncate text-sm text-tertiary">{email}</p>}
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

const ContenidoMenu = ({ activeUrl, colapsado, onColapsar }: { activeUrl: string; colapsado: boolean; onColapsar?: () => void }) => {
    const items = itemsVisibles();
    return (
        <aside
            style={{ width: colapsado ? ANCHO_COLAPSADO : undefined }}
            className={cx(
                "flex h-full max-w-full flex-col justify-between overflow-x-hidden overflow-y-auto border-secondary bg-primary pt-4 transition-[width] duration-200 ease-out md:border-r lg:pt-5",
                !colapsado && "w-full lg:w-70",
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

            {colapsado ? (
                <ul className="mt-5 flex flex-col items-center gap-0.5 px-3">
                    {items.map((item) => (
                        <li key={item.href}>
                            <EnlaceIcono item={item} actual={activeUrl === item.href} />
                        </li>
                    ))}
                </ul>
            ) : (
                <NavList activeUrl={activeUrl} items={items} />
            )}

            <div className={cx("mt-auto py-4 lg:py-5", colapsado ? "px-2" : "px-4")}>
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
