import { Module } from '@nestjs/common';
import { CallsModule } from './calls/calls.module';
import { HubModule } from './hub/hub.module';
import { OrdersModule } from './orders/orders.module';
import { PrismaModule } from './prisma/prisma.module';
import { TwilioModule } from './twilio/twilio.module';

@Module({
  imports: [PrismaModule, CallsModule, HubModule, OrdersModule, TwilioModule],
})
export class AppModule {}

