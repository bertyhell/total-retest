import { createReadStream, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Controller, Get, Header, NotFoundException, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../auth/auth.guard';

/**
 * Serves the recorder bundles.
 *
 * Public and open to any origin. The script itself is not a secret — it does
 * nothing until its handshake is accepted, and the whitelist is what decides
 * that. Gating the file would only make installation harder without making
 * anything safer.
 */
@Public()
@Controller()
export class SnippetController {
  /** Where the built bundles live, relative to the compiled API. */
  private readonly bundleDir = resolveBundleDir();

  // Four explicit routes rather than one pattern: Express 5's router no longer
  // accepts inline regex in a path parameter, and enumerating the files we
  // serve makes path traversal unrepresentable rather than merely guarded.
  @Get('recorder.js')
  @Header('Access-Control-Allow-Origin', '*')
  // Five minutes: long enough that a busy site is not re-fetching constantly,
  // short enough that a recorder fix reaches customer pages the same day.
  @Header('Cache-Control', 'public, max-age=300')
  recorder(@Res() response: Response): void {
    this.send('recorder.js', response);
  }

  @Get('network-recorder.js')
  @Header('Access-Control-Allow-Origin', '*')
  @Header('Cache-Control', 'public, max-age=300')
  networkRecorder(@Res() response: Response): void {
    this.send('network-recorder.js', response);
  }

  @Get('recorder.js.map')
  @Header('Access-Control-Allow-Origin', '*')
  recorderMap(@Res() response: Response): void {
    this.send('recorder.js.map', response);
  }

  @Get('network-recorder.js.map')
  @Header('Access-Control-Allow-Origin', '*')
  networkRecorderMap(@Res() response: Response): void {
    this.send('network-recorder.js.map', response);
  }

  private send(file: string, response: Response): void {
    const path = join(this.bundleDir, file);
    if (!existsSync(path)) {
      throw new NotFoundException(
        `${file} has not been built. Run: npm run build -w @total-retest/recorder`,
      );
    }
    response.type(file.endsWith('.map') ? 'application/json' : 'application/javascript');
    createReadStream(path).pipe(response);
  }
}

function resolveBundleDir(): string {
  // In the container the recorder is built into the image next to the API; in
  // development it is a sibling workspace package.
  const candidates = [
    process.env.RECORDER_DIST_DIR,
    resolve(__dirname, '../../../recorder/dist'),
    resolve(process.cwd(), 'packages/recorder/dist'),
    resolve(process.cwd(), 'recorder'),
  ].filter((value): value is string => Boolean(value));

  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[1]!;
}
