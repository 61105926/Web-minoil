import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { PermisosModule } from '../permisos/permisos.module';
import { ImpostorService } from './impostor.service';
import { ImpostorController } from './impostor.controller';

@Module({
  imports: [DatabaseModule, PermisosModule],
  controllers: [ImpostorController],
  providers: [ImpostorService],
  exports: [ImpostorService],
})
export class ImpostorModule {}

