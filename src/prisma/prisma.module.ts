import { Global, Module } from '@nestjs/common';
import { EventsService } from './events.service';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService, EventsService],
  exports: [PrismaService, EventsService],
})
export class PrismaModule {}

