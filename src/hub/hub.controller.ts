import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { HubService } from './hub.service';
import { ListingsService, UpdateFarmerDetailsInput } from './listings.service';

@Controller('api')
export class HubController {
  constructor(
    private readonly hub: HubService,
    private readonly listings: ListingsService,
  ) {}

  @Get('health')
  health() {
    return { ok: true, service: 'voicecommerce', time: new Date().toISOString() };
  }

  @Get('state')
  state() {
    return this.hub.getState();
  }

  @Post('auth/phone')
  @HttpCode(200)
  loginWithPhone(@Body() body: { phone?: string }) {
    return this.hub.getAccountByPhone(body?.phone ?? '');
  }

  @Get('account')
  getAccount(@Query('phone') phone: string) {
    return this.hub.getAccountByPhone(phone ?? '');
  }

  @Patch('listings/:listingId/farmer')
  updateFarmerDetails(@Param('listingId') listingId: string, @Body() body: UpdateFarmerDetailsInput) {
    return this.listings.updateFarmerDetails(listingId, body ?? {}, 'hub');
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

