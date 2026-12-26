import { Module } from '@nestjs/common';
import { VacationConfigController } from './vacation-config.controller';
import { VacationConfigService } from './vacation-config.service';

@Module({
  controllers: [VacationConfigController],
  providers: [VacationConfigService],
  exports: [VacationConfigService],
})
export class VacationConfigModule {}
