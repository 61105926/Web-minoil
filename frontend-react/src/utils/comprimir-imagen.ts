/** Límite del servidor por foto. */
export const FOTO_MAX_BYTES = 2 * 1024 * 1024;
/** Lo que se busca después de comprimir: holgado bajo el límite, para que suba rápido con datos móviles. */
const OBJETIVO_BYTES = 900 * 1024;
const LADO_MAXIMO = 1600;
const CALIDADES = [0.82, 0.72, 0.62];

export interface ImagenComprimida {
    blob: Blob;
    ancho: number;
    alto: number;
}

const aBlob = (canvas: HTMLCanvasElement, calidad: number) =>
    new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo comprimir la foto."))), "image/jpeg", calidad));

/**
 * Reduce una foto del celular (3–8 MB) a un JPEG de menos de ~900 KB: lado mayor de 1600 px y la mejor calidad
 * que entre en el objetivo. Respeta la orientación EXIF (el navegador la aplica al dibujar la imagen).
 */
export async function comprimirImagen(archivo: File): Promise<ImagenComprimida> {
    const url = URL.createObjectURL(archivo);
    try {
        const img = new Image();
        img.src = url;
        try {
            await img.decode();
        } catch {
            throw new Error("No pudimos leer esa imagen. Toma la foto con la cámara o elige una JPG o PNG.");
        }

        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Este navegador no puede comprimir la foto.");

        let lado = LADO_MAXIMO;
        let ultima: ImagenComprimida | null = null;
        for (let intento = 0; intento < 4; intento++) {
            const escala = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
            canvas.width = Math.max(1, Math.round(img.naturalWidth * escala));
            canvas.height = Math.max(1, Math.round(img.naturalHeight * escala));
            // Fondo blanco: un PNG con transparencia quedaría negro al pasarlo a JPEG.
            ctx.fillStyle = "#fff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            for (const calidad of CALIDADES) {
                const blob = await aBlob(canvas, calidad);
                ultima = { blob, ancho: canvas.width, alto: canvas.height };
                if (blob.size <= OBJETIVO_BYTES) return ultima;
            }
            lado = Math.round(lado * 0.75);
        }

        if (ultima && ultima.blob.size <= FOTO_MAX_BYTES) return ultima;
        throw new Error("La foto sigue pesando más de 2 MB después de comprimirla. Prueba con otra.");
    } finally {
        URL.revokeObjectURL(url);
    }
}

/** "312 KB", "4,1 MB". */
export function tamanoLegible(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toLocaleString("es-BO", { maximumFractionDigits: 1 })} MB`;
}
