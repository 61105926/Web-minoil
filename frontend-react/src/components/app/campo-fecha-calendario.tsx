import { type ReactNode, useContext } from "react";
import { type CalendarDate, type DateValue, endOfMonth, startOfMonth } from "@internationalized/date";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from "@untitledui/icons";
import type { DateRange, DialogProps } from "react-aria-components";
import {
    Button as AriaButton,
    Calendar as AriaCalendar,
    CalendarGrid as AriaCalendarGrid,
    CalendarGridBody as AriaCalendarGridBody,
    CalendarGridHeader as AriaCalendarGridHeader,
    CalendarHeaderCell as AriaCalendarHeaderCell,
    CalendarMonthPicker as AriaCalendarMonthPicker,
    CalendarYearPicker as AriaCalendarYearPicker,
    DatePicker as AriaDatePicker,
    DateRangePicker as AriaDateRangePicker,
    Dialog as AriaDialog,
    Group as AriaGroup,
    Popover as AriaPopover,
    RangeCalendar as AriaRangeCalendar,
    RangeCalendarStateContext as AriaRangeCalendarStateContext,
} from "react-aria-components";
import { CalendarCell } from "@/components/application/date-picker/cell";
import { Button } from "@/components/base/buttons/button";
import { HintText } from "@/components/base/input/hint-text";
import { Label } from "@/components/base/input/label";
import { NativeSelect } from "@/components/base/select/select-native";
import { cx } from "@/utils/cx";

/*
 * Campos de fecha que no se escriben: al tocarlos se abre un calendario con el mes y el año en listas, para llegar
 * rápido a una fecha lejana (un vencimiento de dentro de dos años) sin pasar mes por mes. Todos los calendarios de la
 * app usan estos dos: CampoFechaCalendario (un día) y CampoRangoFechas (desde y hasta).
 */

const dosDigitos = (n: number) => String(n).padStart(2, "0");

/** "03/02/2028": como viene impresa en los envases. */
const dma = (fecha: DateValue) => `${dosDigitos(fecha.day)}/${dosDigitos(fecha.month)}/${fecha.year}`;

const conMayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

interface DisparadorProps {
    texto: string;
    vacio: boolean;
    isOpen: boolean;
    isInvalid?: boolean;
    isDisabled?: boolean;
}

/** Lo que se toca para abrir el calendario: se ve como los demás campos del formulario. */
const Disparador = ({ texto, vacio, isOpen, isInvalid, isDisabled }: DisparadorProps) => (
    <AriaGroup className="w-full">
        <AriaButton
            className={({ isFocusVisible }) =>
                cx(
                    "flex w-full cursor-pointer items-center gap-2 rounded-lg bg-primary px-3 py-2 text-left text-md shadow-xs ring-1 ring-primary outline-hidden transition duration-100 ease-linear ring-inset",
                    (isFocusVisible || isOpen) && "ring-2 ring-brand",
                    isInvalid && "ring-error_subtle",
                    isInvalid && (isFocusVisible || isOpen) && "ring-2 ring-error",
                    isDisabled && "cursor-not-allowed opacity-50",
                )
            }
        >
            {/* Sin ícono a la derecha: en el formulario angosto del R-15 cortaba la fecha ("03/02/20..."). */}
            <CalendarIcon aria-hidden="true" className={cx("size-5 shrink-0", isInvalid ? "text-fg-error-secondary" : "text-fg-quaternary")} />
            <span className={cx("min-w-0 flex-1 truncate", vacio ? "text-placeholder" : "text-primary tabular-nums")}>{texto}</span>
        </AriaButton>
    </AriaGroup>
);

const PopoverCalendario = ({ label, children }: { label: string; children: DialogProps["children"] }) => (
    <AriaPopover
        offset={8}
        placement="bottom start"
        className={({ isEntering, isExiting }) =>
            cx(
                "origin-(--trigger-anchor-point) will-change-transform",
                isEntering && "duration-150 ease-out animate-in fade-in placement-top:slide-in-from-bottom-0.5 placement-bottom:slide-in-from-top-0.5",
                isExiting && "duration-100 ease-in animate-out fade-out placement-top:slide-out-to-bottom-0.5 placement-bottom:slide-out-to-top-0.5",
            )
        }
    >
        {/* Con el calendario abierto la página no se mueve: si no entra (celular bajo), se desplaza por dentro. */}
        <AriaDialog
            aria-label={label}
            className="max-h-[inherit] overflow-y-auto rounded-2xl bg-primary p-4 shadow-xl ring ring-secondary_alt outline-hidden sm:px-5"
        >
            {children}
        </AriaDialog>
    </AriaPopover>
);

/** Flechas y listas de mes y año. Sirve igual dentro de un calendario de un día o de un rango. */
const CabeceraCalendario = ({ minValue, maxValue }: { minValue?: DateValue; maxValue?: DateValue }) => {
    // Un mes que queda entero fuera del rango no se puede elegir en la lista de meses.
    const mesFuera = (fecha: CalendarDate) =>
        Boolean((maxValue && startOfMonth(fecha).compare(maxValue) > 0) || (minValue && endOfMonth(fecha).compare(minValue) < 0));

    return (
        <header className="flex items-center gap-1">
            <Button slot="previous" iconLeading={ChevronLeft} size="sm" color="tertiary" className="size-8 shrink-0" />
            {/* Listas del sistema: en el celular abren la rueda o la lista del teléfono con el elegido a la vista
                (la del diseño abría los meses siempre desde enero), y con letra de 16 px el iPhone no agranda la página. */}
            <AriaCalendarMonthPicker format="long">
                {({ items, value: mes, onChange: elegirMes, "aria-label": etiqueta }) => (
                    <NativeSelect
                        aria-label={etiqueta}
                        className="min-w-0 flex-1"
                        selectClassName="pl-2.5 pr-8"
                        value={String(mes)}
                        onChange={(e) => elegirMes(Number(e.target.value))}
                        options={items.map((m) => ({
                            value: String(m.id),
                            label: conMayuscula(m.formatted),
                            disabled: mesFuera(m.date),
                        }))}
                    />
                )}
            </AriaCalendarMonthPicker>
            <AriaCalendarYearPicker>
                {({ items, value: anio, onChange: elegirAnio, "aria-label": etiqueta }) => (
                    <NativeSelect
                        aria-label={etiqueta}
                        className="w-22 shrink-0"
                        selectClassName="pl-2.5 pr-8"
                        value={String(anio)}
                        onChange={(e) => elegirAnio(Number(e.target.value))}
                        options={items.map((a) => ({ value: String(a.id), label: a.formatted }))}
                    />
                )}
            </AriaCalendarYearPicker>
            <Button slot="next" iconLeading={ChevronRight} size="sm" color="tertiary" className="size-8 shrink-0" />
        </header>
    );
};

const GrillaCalendario = () => (
    <AriaCalendarGrid weekdayStyle="short" className="w-max self-center">
        <AriaCalendarGridHeader className="border-b-4 border-transparent">
            {(dia) => (
                <AriaCalendarHeaderCell className="p-0">
                    <div className="flex size-10 items-center justify-center text-sm font-medium text-secondary">{dia.slice(0, 2)}</div>
                </AriaCalendarHeaderCell>
            )}
        </AriaCalendarGridHeader>
        <AriaCalendarGridBody className="[&_td]:p-0 [&_tr]:border-b-4 [&_tr]:border-transparent [&_tr:last-of-type]:border-none">
            {(fecha) => <CalendarCell date={fecha} />}
        </AriaCalendarGridBody>
    </AriaCalendarGrid>
);

// ---------------- Un día ----------------

interface CampoFechaCalendarioProps {
    label: string;
    value: DateValue | null;
    onChange: (fecha: DateValue | null) => void;
    /** Desde y hasta qué fecha se puede elegir: los días de afuera salen apagados. */
    minValue?: DateValue;
    maxValue?: DateValue;
    /** Mes en el que abre el calendario mientras no hay fecha (si no se da, el de hoy). */
    placeholderValue?: DateValue;
    hint?: ReactNode;
    placeholder?: string;
    isRequired?: boolean;
    isInvalid?: boolean;
    isDisabled?: boolean;
}

/** Un día: al tocarlo se cierra el calendario. */
export const CampoFechaCalendario = ({
    label,
    value,
    onChange,
    minValue,
    maxValue,
    placeholderValue,
    hint,
    placeholder = "Elegir fecha",
    isRequired,
    isInvalid,
    isDisabled,
}: CampoFechaCalendarioProps) => (
    <AriaDatePicker
        value={value}
        onChange={onChange}
        minValue={minValue}
        maxValue={maxValue}
        placeholderValue={placeholderValue}
        isInvalid={isInvalid}
        isDisabled={isDisabled}
        className="flex w-full flex-col gap-1.5"
    >
        {({ isOpen }) => (
            <>
                <Label isRequired={isRequired} isInvalid={isInvalid}>
                    {label}
                </Label>
                <Disparador texto={value ? dma(value) : placeholder} vacio={!value} isOpen={isOpen} isInvalid={isInvalid} isDisabled={isDisabled} />
                {hint && <HintText isInvalid={isInvalid}>{hint}</HintText>}

                <PopoverCalendario label={label}>
                    {/* Ancho fijo: si no, el calendario cambia de ancho según el nombre del mes. Entran "Septiembre" y el año sin cortarse. */}
                    <AriaCalendar className="flex w-76 flex-col gap-3">
                        <CabeceraCalendario minValue={minValue} maxValue={maxValue} />
                        <GrillaCalendario />
                    </AriaCalendar>
                </PopoverCalendario>
            </>
        )}
    </AriaDatePicker>
);

// ---------------- Desde y hasta ----------------

export interface AtajoRango {
    label: string;
    value: DateRange;
}

interface CampoRangoFechasProps {
    /** Etiqueta visible; sin ella hay que dar `aria-label`. */
    label?: string;
    "aria-label"?: string;
    value: DateRange | null;
    onChange: (rango: DateRange | null) => void;
    minValue?: DateValue;
    maxValue?: DateValue;
    /** Rangos de un toque ("Últimos 7 días", "Este mes"...), debajo del calendario. */
    atajos?: AtajoRango[];
    hint?: ReactNode;
    placeholder?: string;
    isInvalid?: boolean;
    isDisabled?: boolean;
    className?: string;
}

const mismoRango = (a: DateRange | null, b: DateRange) => Boolean(a && a.start.compare(b.start) === 0 && a.end.compare(b.end) === 0);

/** "01/12/2026 – 07/12/2026", o una sola fecha si el rango es de un día. */
const textoRango = (r: DateRange) => (r.start.compare(r.end) === 0 ? dma(r.start) : `${dma(r.start)} – ${dma(r.end)}`);

/** El rango se elige con dos toques: esto dice cuál falta. */
const AyudaRango = () => {
    const estado = useContext(AriaRangeCalendarStateContext);
    return (
        <p aria-live="polite" className="text-center text-sm text-tertiary">
            {estado?.anchorDate ? "Ahora toca el último día." : "Toca el primer día y después el último."}
        </p>
    );
};

/** Desde y hasta: se toca el primer día y el último, y al tocar el último se cierra. */
export const CampoRangoFechas = ({
    label,
    "aria-label": ariaLabel,
    value,
    onChange,
    minValue,
    maxValue,
    atajos,
    hint,
    placeholder = "Elegir fechas",
    isInvalid,
    isDisabled,
    className,
}: CampoRangoFechasProps) => (
    <AriaDateRangePicker
        aria-label={label ? undefined : ariaLabel}
        value={value}
        onChange={onChange}
        minValue={minValue}
        maxValue={maxValue}
        isInvalid={isInvalid}
        isDisabled={isDisabled}
        className={cx("flex w-full flex-col gap-1.5", className)}
    >
        {({ isOpen }) => (
            <>
                {label && <Label isInvalid={isInvalid}>{label}</Label>}
                <Disparador texto={value ? textoRango(value) : placeholder} vacio={!value} isOpen={isOpen} isInvalid={isInvalid} isDisabled={isDisabled} />
                {hint && <HintText isInvalid={isInvalid}>{hint}</HintText>}

                <PopoverCalendario label={label ?? ariaLabel ?? placeholder}>
                    {({ close }) => (
                        <div className="flex w-76 flex-col gap-3">
                            <AriaRangeCalendar className="flex flex-col gap-3">
                                <CabeceraCalendario minValue={minValue} maxValue={maxValue} />
                                <GrillaCalendario />
                                <AyudaRango />
                            </AriaRangeCalendar>

                            {atajos && atajos.length > 0 && (
                                <div className="grid grid-cols-2 gap-2 border-t border-secondary pt-3">
                                    {atajos.map((atajo) => {
                                        const activo = mismoRango(value, atajo.value);
                                        return (
                                            <button
                                                key={atajo.label}
                                                type="button"
                                                aria-pressed={activo}
                                                onClick={() => {
                                                    onChange(atajo.value);
                                                    close();
                                                }}
                                                className={cx(
                                                    "flex h-9 items-center justify-center rounded-lg px-2 text-sm font-semibold shadow-xs outline-focus-ring transition duration-100 ease-linear ring-inset focus-visible:outline-2 focus-visible:outline-offset-2",
                                                    activo
                                                        ? "bg-brand-primary_alt text-brand-secondary ring-2 ring-brand"
                                                        : "bg-primary text-secondary ring-1 ring-primary hover:bg-primary_hover",
                                                )}
                                            >
                                                {atajo.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </PopoverCalendario>
            </>
        )}
    </AriaDateRangePicker>
);
