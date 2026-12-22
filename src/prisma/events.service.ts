import { Injectable, Logger } from '@nestjs/common';
import { EventType } from '../common/constants';
import { PrismaService } from './prisma.service';

/** Append-only telemetry log that powers the Hub Ops "Live Call & Tool Telemetry" feed. */
@Injectable()
export class EventsService {
  private readonly logger = new Logger('Telemetry');

  constructor(private readonly prisma: PrismaService) {}

  async log(type: EventType, message: string, metadata?: Record<string, unknown>): Promise<void> {
    this.logger.log(`[${type}] ${message}`);
    try {
      await this.prisma.eventLog.create({
        data: { type, message, metadata: metadata ? JSON.stringify(metadata) : null },
      });
    } catch (err) {
      this.logger.warn(`Failed to persist event: ${(err as Error).message}`);
    }
  }
}

