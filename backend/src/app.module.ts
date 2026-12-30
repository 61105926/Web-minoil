import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';
import { EmpleadosModule } from './empleados/empleados.module';
import { SalasModule } from './salas/salas.module';
import { ProductosModule } from './productos/productos.module';
import { ImpostorModule } from './impostor/impostor.module';
import { ReemplazoCervezaModule } from './reemplazo-cerveza/reemplazo-cerveza.module';
import { ClientesModule } from './clientes/clientes.module';
import { DistribuidoresModule } from './distribuidores/distribuidores.module';
import { SqlServerModule } from './sqlserver/sqlserver.module';
import { MobileAuthModule } from './mobile-auth/mobile-auth.module';
import { CategoriaRelevamientoModule } from './categoria-relevamiento/categoria-relevamiento.module';
import { RutasModule } from './rutas/rutas.module';
import { EntregasModule } from './entregas/entregas.module';
import { RelevamientoModule } from './relevamiento/relevamiento.module';
import { SpaModule } from './spa.module';
import { BoletasModule } from './boletas/boletas.module';
import { SurveyModule } from './survey/survey.module';
import { VacacionesModule } from './vacaciones/vacaciones.module';
import { VacationConfigModule } from './vacation-config/vacation-config.module';
import { LegacyApiModule } from './legacy-api/legacy-api.module';
import { NotaDespachoModule } from './nota-despacho/nota-despacho.module';
import { ControlVehiculoModule } from './control-vehiculo/control-vehiculo.module';
import { PermisosModule } from './permisos/permisos.module';
import { R15Module } from './r-15/r-15.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [() => ({
        PORT: process.env.PORT || 8005,
        JWT_SECRET: process.env.JWT_SECRET,
        HANA_HOST: process.env.HANA_HOST,
        HANA_PORT: process.env.HANA_PORT ? parseInt(process.env.HANA_PORT) : 30015,
        HANA_USER: process.env.HANA_USER,
        HANA_PASS: process.env.HANA_PASS,
      })],
    }),
    DatabaseModule,
    BoletasModule,
    SurveyModule,
    VacacionesModule,
    VacationConfigModule,
    LegacyApiModule,
    NotaDespachoModule,
    AuthModule,
    EmpleadosModule,
    SalasModule,
    ProductosModule,
    ImpostorModule,
    ReemplazoCervezaModule,
    ClientesModule,
    DistribuidoresModule,
    SqlServerModule,
    MobileAuthModule,
    CategoriaRelevamientoModule,
    RutasModule,
    EntregasModule,
    RelevamientoModule,
    ControlVehiculoModule,
    PermisosModule,
    R15Module,
    SpaModule, // Importar al final para que se registre después de los demás controladores
  ],
})
export class AppModule {}
