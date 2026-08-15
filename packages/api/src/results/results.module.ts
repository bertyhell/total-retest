import { Module } from '@nestjs/common';
import { ResultsController } from './results.controller';
import { ResultsService } from './results.service';
import { ScreenshotsController } from './screenshots.controller';
import { MediaAuthGuard } from '../auth/media.guard';

@Module({
  controllers: [ResultsController, ScreenshotsController],
  providers: [ResultsService, MediaAuthGuard],
  exports: [ResultsService],
})
export class ResultsModule {}
