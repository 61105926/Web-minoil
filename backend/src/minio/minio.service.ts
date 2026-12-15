import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from 'minio';
import type { Readable } from 'stream';

/** Faltan MINIO_URL, MINIO_ACCESS_KEY o MINIO_SECRET_KEY en el .env. */
export class MinioSinConfigurar extends Error {
  readonly code = 'MinioSinConfigurar';
}

/** El objeto no existe en el bucket. */
export class ObjetoNoEncontrado extends Error {
  readonly code = 'NoSuchKey';
}

/** Si MinIO no responde, no dejamos al usuario esperando con el botón girando. */
const LIMITE_MS = 20_000;

function conLimite<T>(promesa: Promise<T>, operacion: string): Promise<T> {
  let temporizador: NodeJS.Timeout;
  const limite = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(() => {
      const error: any = new Error(`MinIO no respondió en ${LIMITE_MS / 1000} s (${operacion})`);
      error.code = 'Timeout';
      rechazar(error);
    }, LIMITE_MS);
  });
  return Promise.race([promesa, limite]).finally(() => clearTimeout(temporizador));
}

/**
 * Archivos en MinIO (API S3). Configuración en el .env:
 *   MINIO_URL=https://s3.minoil.com.bo   (la API S3, no la consola web)
 *   MINIO_ACCESS_KEY / MINIO_SECRET_KEY
 *   MINIO_BUCKET=webminoil
 */
@Injectable()
export class MinioService {
  private cliente: Client | null = null;

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  get bucket(): string {
    return this.config.get<string>('MINIO_BUCKET') || 'webminoil';
  }

  private obtenerCliente(): Client {
    if (this.cliente) return this.cliente;
    const url = this.config.get<string>('MINIO_URL');
    const accessKey = this.config.get<string>('MINIO_ACCESS_KEY');
    const secretKey = this.config.get<string>('MINIO_SECRET_KEY');
    if (!url || !accessKey || !secretKey) {
      throw new MinioSinConfigurar('Faltan MINIO_URL, MINIO_ACCESS_KEY o MINIO_SECRET_KEY en el .env del backend');
    }
    const destino = new URL(url);
    const useSSL = destino.protocol === 'https:';
    this.cliente = new Client({
      endPoint: destino.hostname,
      port: destino.port ? Number(destino.port) : useSSL ? 443 : 80,
      useSSL,
      accessKey,
      secretKey,
      // Con la región fija el cliente no hace una consulta extra para averiguarla.
      region: this.config.get<string>('MINIO_REGION') || 'us-east-1',
      pathStyle: true,
    });
    return this.cliente;
  }

  async subir(ruta: string, contenido: Buffer, tipo: string): Promise<void> {
    await conLimite(
      this.obtenerCliente().putObject(this.bucket, ruta, contenido, contenido.length, { 'Content-Type': tipo }),
      'subida',
    );
  }

  async leer(ruta: string): Promise<Readable> {
    try {
      return await conLimite(this.obtenerCliente().getObject(this.bucket, ruta), 'lectura');
    } catch (error: any) {
      if (error?.code === 'NoSuchKey' || error?.code === 'NotFound') throw new ObjetoNoEncontrado(ruta);
      throw error;
    }
  }

  async borrar(ruta: string): Promise<void> {
    await conLimite(this.obtenerCliente().removeObject(this.bucket, ruta), 'borrado');
  }
}
