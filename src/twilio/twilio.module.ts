import { Module } from '@nestjs/common';
import { CallsModule } from '../calls/calls.module';
import { HubModule } from '../hub/hub.module';
import { OrdersModule } from '../orders/orders.module';
import { TwilioController } from './twilio.controller';
import { VoiceAgentService } from './voice-agent.service';
import { VoiceToolsService } from './voice-tools.service';
import { VoiceWsServer } from './voice-ws.server';

@Module({
  imports: [CallsModule, HubModule, OrdersModule],
  controllers: [TwilioController],
  providers: [VoiceToolsService, VoiceAgentService, VoiceWsServer],
  exports: [VoiceWsServer],
})
export class TwilioModule {}

