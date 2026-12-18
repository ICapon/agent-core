import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { ServiceTokenGuard } from '../internal/service-token.guard';
import { DocumentsInternalController } from './documents-internal.controller';
import { DocumentsJobsService } from './documents-jobs.service';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';

/** Documentos (KAN-318): API publica `/api/v1/organizations/:id/documents`. Registra el gancho `ready` de `media` (fila `documents`). */
@Module({
  imports: [AuthModule, MediaModule],
  controllers: [DocumentsController],
  providers: [DocumentsService],
  exports: [DocumentsService],
})
export class DocumentsModule {}

/** Cola de jobs `/internal` para el agente. Modulo aparte para que quede fuera del spec publico (patron de `FinanceInternalModule`). */
@Module({
  imports: [MediaModule],
  controllers: [DocumentsInternalController],
  providers: [DocumentsJobsService, ServiceTokenGuard],
})
export class DocumentsInternalModule {}
