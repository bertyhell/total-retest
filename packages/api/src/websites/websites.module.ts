import { Global, Module } from '@nestjs/common';
import { WebsitesController } from './websites.controller';
import { WebsitesService } from './websites.service';
import { OriginAllowlistService } from './origin-allowlist.service';

/**
 * Global because the allowlist is consulted from the CORS layer and the ingest
 * guard, both of which sit outside the normal module graph.
 */
@Global()
@Module({
  controllers: [WebsitesController],
  providers: [WebsitesService, OriginAllowlistService],
  exports: [WebsitesService, OriginAllowlistService],
})
export class WebsitesModule {}
