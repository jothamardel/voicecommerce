import { Module } from '@nestjs/common';
import { CallsModule } from '../calls/calls.module';
import { HubController } from './hub.controller';
import { HubService } from './hub.service';
import { ListingsService } from './listings.service';

@Module({
  imports: [CallsModule],
  controllers: [HubController],
  providers: [HubService, ListingsService],
  exports: [HubService, ListingsService],
})
export class HubModule {}

