import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { HubService } from './hub.service';

@Controller('api')
export class HubController {
  constructor(private readonly hub: HubService) {}

  @Get('health')
  health() {
    return { ok: true, service: 'voicecommerce', time: new Date().toISOString() };
  }

  @Get('state')
  state() {
    return this.hub.getState();
  }

  @Post('checkin/:listingId')
  @HttpCode(200)
  checkIn(@Param('listingId') listingId: string) {
    return this.hub.checkIn(listingId);
  }

  @Post('reset')
  @HttpCode(200)
  async reset() {
    await this.hub.reset();
    return { ok: true };
  }
}

