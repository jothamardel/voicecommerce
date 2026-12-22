import { Module } from '@nestjs/common';
import { CallRegistry } from './call-registry.service';
import { OutboundCallService } from './outbound-call.service';

@Module({
  providers: [CallRegistry, OutboundCallService],
  exports: [CallRegistry, OutboundCallService],
})
export class CallsModule {}

