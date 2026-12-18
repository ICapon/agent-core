import { Global, Module } from '@nestjs/common';
import { JobsService } from './jobs.service';

/** Generic job queue (KAN-278). Global: any module injects `JobsService` to enqueue jobs and register handlers. */
@Global()
@Module({ providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
