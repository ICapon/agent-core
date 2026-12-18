import { Module } from '@nestjs/common';
import { MenuModule } from '../menu/menu.module';
import { InternalController } from './internal.controller';
import { InternalService } from './internal.service';
import { ServiceTokenGuard } from './service-token.guard';

@Module({
  imports: [MenuModule],
  controllers: [InternalController],
  providers: [InternalService, ServiceTokenGuard],
})
export class InternalModule {}
