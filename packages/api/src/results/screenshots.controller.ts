import { createReadStream, existsSync } from 'node:fs';
import { join, normalize, resolve, sep } from 'node:path';
import { Controller, Get, Inject, NotFoundException, Param, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { screenshotFindById, type Pool } from '@total-retest/db';
import { PG_POOL } from '../db/db.module';
import { Public } from '../auth/auth.guard';
import { MediaAuthGuard } from '../auth/media.guard';
import { AppConfig } from '../config/app-config';

// Opted out of the global bearer-only guard and re-guarded by MediaAuthGuard,
// which also accepts the session cookie an <img> tag can actually send.
@Public()
@UseGuards(MediaAuthGuard)
@Controller('api/screenshots')
export class ScreenshotsController {
  private readonly root: string;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    config: AppConfig,
  ) {
    this.root = resolve(config.screenshotDir);
  }

  /**
   * Stream a screenshot.
   *
   * Cached immutably: the path embeds a run id and a step, and a screenshot for
   * a completed run never changes. That matters for the diff viewer, which
   * loads three images per step and re-requests them as the user scrubs.
   */
  @Get(':id')
  async serve(@Param('id') id: string, @Res() response: Response): Promise<void> {
    const [row] = await screenshotFindById(this.pool, { id });
    if (!row) throw new NotFoundException(`No screenshot with id ${id}`);

    // The stored path comes from the runner, but resolving it and checking it
    // is still under the screenshot root means a corrupted row can never be
    // turned into an arbitrary file read.
    const absolute = resolve(join(this.root, normalize(row.path)));
    if (!absolute.startsWith(this.root + sep) || !existsSync(absolute)) {
      throw new NotFoundException(
        'That screenshot file is missing. It may have been removed by retention pruning.',
      );
    }

    response.type('image/png');
    response.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    createReadStream(absolute).pipe(response);
  }
}
