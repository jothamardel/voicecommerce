import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { CreateOrderInput, OrdersService } from './orders.service';

@Controller('api/orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  create(@Body() body: CreateOrderInput) {
    return this.orders.create(body ?? ({} as CreateOrderInput), 'web');
  }

  @Post(':orderId/notify-farmer')
  @HttpCode(200)
  notifyFarmer(@Param('orderId') orderId: string) {
    return this.orders.notifyFarmer(orderId);
  }

  /** Demo affordance: hub staff mark the farmer as confirmed if the prep call fails live. */
  @Post(':orderId/confirm-farmer')
  @HttpCode(200)
  confirmFarmer(@Param('orderId') orderId: string, @Body() body: { dropoffWindow?: string }) {
    return this.orders.confirmFarmerPrep(orderId, body?.dropoffWindow ?? 'Confirmed by hub staff', 'hub');
  }

  @Post(':orderId/pass-qa')
  @HttpCode(200)
  passQa(@Param('orderId') orderId: string) {
    return this.orders.passQa(orderId);
  }
}
