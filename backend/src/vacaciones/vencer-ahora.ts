/**
 * Vencimiento de programadas, a mano y ahora.
 *
 * El job de VencerProgramadasService corre una vez al día a la hora que diga
 * VACACIONES_VENCER_HORA. Para el atraso acumulado eso no alcanza: hace falta poder
 * mirar el alcance, soltarlo cuando uno quiera y verlo terminar, sin andar moviendo la
 * hora del job ni esperando a la noche. Eso es este comando.
 *
 *   npm run vencer:ahora                 → simulacro, no escribe nada
 *   npm run vencer:ahora -- --escribir   → rechaza de verdad
 *
 * Arranca en simulacro aunque VACACIONES_VENCER_SIMULAR no esté puesta, al revés que el
 * job. Es a propósito: un comando que se tipea a mano y que en una corrida deja cientos
 * de solicitudes en RECHAZADO tiene que pedir que se lo diga dos veces. El job no lo
 * necesita porque encenderlo ya es de por sí la decisión explícita.
 *
 * A diferencia del job, no espera media hora entre pasadas: encadena las vueltas hasta
 * drenar el atraso, porque acá hay alguien mirando.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { VencerProgramadasService } from './vencer-programadas.service';

/** Tope de vueltas: 200 por vuelta, así que 50 son 10.000 solicitudes. Si lo toca, algo
 * anda mal (una que se rechaza y vuelve a aparecer en la lista) y conviene cortar. */
const MAX_VUELTAS = 50;

async function main(): Promise<number> {
  const escribir = process.argv.includes('--escribir');

  // Levantar AppModule arranca también los otros trabajos programados, y esta corrida
  // puede durar varios minutos: el recordatorio dispara a los 3 minutos de arrancar y la
  // carga del personal al minuto, los dos publican al Hub. Correr el vencimiento no es
  // motivo para mandar los avisos del día, así que se los apaga en este proceso.
  process.env.VACACIONES_RECORDATORIO_HORA = 'off';
  process.env.DIRECTORIO_HUB_HORA = 'off';
  // Y el propio job tampoco se agenda: acá se lo llama a mano.
  process.env.VACACIONES_VENCER_HORA = 'off';
  if (!escribir) process.env.VACACIONES_VENCER_SIMULAR = 'true';

  console.log(
    escribir
      ? '⚠️  ESCRIBIENDO: las programadas vencidas sin aprobar van a quedar en RECHAZADO.'
      : 'ℹ️  Simulacro: no se escribe nada. Para rechazar de verdad: npm run vencer:ahora -- --escribir',
  );

  const app = await NestFactory.createApplicationContext(AppModule);
  try {
    const job = app.get(VencerProgramadasService);
    const total = { revisadas: 0, rechazadas: 0, omitidas: 0, fallidas: 0, simulado: 0 };
    let vueltas = 0;
    let quedan = true;

    // vencerLasPasadas() devuelve true mientras llene el tope y haya avanzado, que es
    // justo la condición de "todavía queda". En simulacro devuelve false y da una vuelta.
    while (quedan) {
      quedan = await job.vencerLasPasadas();
      vueltas++;
      const r = job.ultimaPasada;

      // Sin lectura no hay nada que informar y nada que seguir intentando: la base no
      // contestó. Importa salir con error, porque si no esto se ve igual que "no había
      // nada que vencer" y alguien se queda pensando que ya está hecho.
      if (!r?.leida) {
        console.error('No se pudo leer la lista de programadas vencidas. No se tocó nada. Mirá el log de arriba.');
        return 1;
      }

      total.revisadas += r.revisadas;
      total.rechazadas += r.rechazadas;
      total.omitidas += r.omitidas;
      total.fallidas += r.fallidas;
      total.simulado += r.simulado;

      if (quedan && vueltas >= MAX_VUELTAS) {
        console.warn(
          `Se cortó en ${MAX_VUELTAS} vueltas y todavía quedaba. Van ${total.rechazadas} rechazadas. ` +
            'Revisá el log antes de volver a correrlo.',
        );
        return 1;
      }
      if (quedan) console.log(`— vuelta ${vueltas + 1} —`);
    }

    if (escribir) {
      console.log(
        `Listo: ${total.rechazadas} rechazada(s), ${total.omitidas} omitida(s) por haber cambiado, ` +
          `${total.fallidas} con error, sobre ${total.revisadas} revisada(s) en ${vueltas} vuelta(s).`,
      );
    } else {
      console.log(
        total.simulado
          ? `Simulacro: se rechazarían ${total.simulado}. No se escribió nada. Con --escribir va en serio.`
          : 'No hay programadas vencidas sin aprobar. No hay nada que hacer.',
      );
    }
    // Una fila trabada no invalida la corrida, pero que se note en el código de salida.
    return total.fallidas ? 1 : 0;
  } finally {
    await app.close();
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error('Falló el vencimiento:', (e as Error)?.message ?? e);
    process.exit(1);
  },
);
