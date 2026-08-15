import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { IngestController } from './ingest.controller';
import { IngestService } from './ingest.service';
import { IngestGuard } from './ingest.guard';
import { SnippetController } from './snippet.controller';

@Module({
  imports: [AiModule],
  controllers: [IngestController, SnippetController],
  providers: [IngestService, IngestGuard],
  exports: [IngestService],
})
export class IngestModule {}
