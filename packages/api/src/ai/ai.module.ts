import { Module } from '@nestjs/common';
import { FlowsModule } from '../flows/flows.module';
import { AiClient } from './ai-client';
import { TriageService } from './triage.service';
import { AiController } from './ai.controller';

@Module({
  imports: [FlowsModule],
  controllers: [AiController],
  providers: [AiClient, TriageService],
  exports: [TriageService, AiClient],
})
export class AiModule {}
