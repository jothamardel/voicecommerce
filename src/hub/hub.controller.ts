import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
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

