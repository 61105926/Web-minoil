import { jsPDF } from "jspdf";
import { fechaCorta } from "./informe-reposicion-pdf";

export interface RegistroPdf {
    producto: string;
    codigo: string;
    cantidad: number;
    vencimiento: string | null;
    estado: string;
    registrado: string;
}

async function cargarLogo(): Promise<string | null> {
    try {
        const response = await fetch("/logo-minoil-informe.png");
        if (!response.ok) return null;
        const blob = await response.blob();
        return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch {
        return null;
    }
}

/** Reporte de reemplazo de cerveza de una sala (A4 vertical, texto seleccionable). */
export async function descargarReporteReemplazo(datos: { sala: string; registros: RegistroPdf[] }): Promise<void> {
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const margin = 15;
    const width = W - 2 * margin;
    const azul: [number, number, number] = [30, 64, 175];
    const gris: [number, number, number] = [100, 116, 139];
    const ahora = new Date();

    const write = (
        text: string,
        x: number,
        y: number,
        o: { bold?: boolean; size?: number; color?: [number, number, number]; align?: "left" | "center" | "right"; maxWidth?: number } = {},
    ) => {
        doc.setFont("helvetica", o.bold ? "bold" : "normal");
        doc.setFontSize(o.size ?? 9);
        doc.setTextColor(...(o.color ?? [15, 23, 42]));
        let value = text ?? "";
        if (o.maxWidth && doc.getTextWidth(value) > o.maxWidth) {
            while (value.length > 1 && doc.getTextWidth(`${value}…`) > o.maxWidth) value = value.slice(0, -1);
            value = `${value.trimEnd()}…`;
        }
        doc.text(value, x, y, { align: o.align ?? "left" });
    };

    const logo = await cargarLogo();
    if (logo) {
        const props = doc.getImageProperties(logo);
        doc.addImage(logo, "PNG", margin, 12, (props.width / props.height) * 9, 9);
    }
    write("REEMPLAZO DE CERVEZA", W - margin, 17, { bold: true, size: 15, color: azul, align: "right" });
    write("Registros por sala", W - margin, 23, { color: gris, align: "right" });
    doc.setDrawColor(...azul);
    doc.setLineWidth(0.6);
    doc.line(margin, 29, W - margin, 29);

    write("SALA", margin, 37, { bold: true, size: 8, color: gris });
    write(datos.sala, margin, 42, { size: 10 });
    write("FECHA", margin + width * 0.6, 37, { bold: true, size: 8, color: gris });
    write(ahora.toLocaleDateString("es-BO", { day: "2-digit", month: "long", year: "numeric" }), margin + width * 0.6, 42, { size: 10 });
    write("REGISTROS", margin, 50, { bold: true, size: 8, color: gris });
    write(`${datos.registros.length} · ${datos.registros.reduce((a, r) => a + r.cantidad, 0)} unidades`, margin, 55, { size: 10 });

    const cols = [
        { title: "Producto", x: margin + 3, align: "left" as const, max: 70 },
        { title: "Cant.", x: margin + 92, align: "right" as const },
        { title: "Vence", x: margin + 98, align: "left" as const },
        { title: "Estado", x: margin + 123, align: "left" as const },
        { title: "Registrado", x: margin + 148, align: "left" as const },
    ];
    let y = 64;
    const header = () => {
        doc.setFillColor(...azul);
        doc.rect(margin, y, width, 7, "F");
        cols.forEach((c) => write(c.title, c.x, y + 4.8, { bold: true, size: 8, color: [255, 255, 255], align: c.align }));
        y += 7;
    };
    header();

    datos.registros.forEach((r, i) => {
        if (y > H - 20) {
            doc.addPage();
            y = 20;
            header();
        }
        if (i % 2 === 1) {
            doc.setFillColor(248, 250, 252);
            doc.rect(margin, y, width, 9, "F");
        }
        write(r.producto, cols[0].x, y + 4, { size: 8.5, maxWidth: cols[0].max });
        write(r.codigo, cols[0].x, y + 7.5, { size: 7, color: gris });
        write(String(r.cantidad), cols[1].x, y + 5.5, { bold: true, size: 9, align: "right" });
        write(r.vencimiento ? fechaCorta(r.vencimiento) : "-", cols[2].x, y + 5.5, { size: 8.5 });
        write(r.estado, cols[3].x, y + 5.5, { size: 8.5 });
        write(r.registrado, cols[4].x, y + 5.5, { size: 8.5 });
        y += 9;
    });

    const paginas = doc.getNumberOfPages();
    for (let p = 1; p <= paginas; p++) {
        doc.setPage(p);
        write(`Generado el ${ahora.toLocaleString("es-BO")}`, margin, H - 10, { size: 7, color: gris });
        write(`Página ${p} de ${paginas}`, W - margin, H - 10, { size: 7, color: gris, align: "right" });
    }

    const fecha = ahora.toLocaleDateString("en-CA", { timeZone: "America/La_Paz" });
    doc.save(`ReemplazoCerveza_${datos.sala.replace(/[^A-Za-z0-9]+/g, "_")}_${fecha}.pdf`);
}
