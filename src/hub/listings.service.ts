import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Listing } from '@prisma/client';
import { ActionSource, EVENT_TYPE, LISTING_STATUS } from '../common/constants';
import { formatNaira, formatQty, maskPhone, toNumber } from '../common/format';
import { EventsService } from '../prisma/events.service';
import { PrismaService } from '../prisma/prisma.service';

export interface CreateListingInput {
  produce: string;
  quantity: number;
  unit: string;
  pricePerUnit: number;
  location: string;
  availability: string;
  farmerName: string;
  farmerPhone: string;
}

export interface UpdateListingInput {
  quantity?: number;
  pricePerUnit?: number;
  status?: string;
}

export interface UpdateFarmerDetailsInput {
  farmerName?: string;
  farmerPhone?: string;
  location?: string;
  availability?: string;
  applyToAllFarmerListings?: boolean;
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/(es|s)$/, ''));

@Injectable()
export class ListingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
  ) {}

  routes() {
    return this.prisma.deliveryRoute.findMany({ orderBy: { fixedFee: 'asc' } });
  }

  async create(input: CreateListingInput, source: ActionSource): Promise<Listing> {
    const quantity = toNumber(input.quantity);
    const pricePerUnit = toNumber(input.pricePerUnit);
    const required = ['produce', 'unit', 'location', 'farmerName', 'farmerPhone'] as const;
    for (const key of required) {
      if (!String(input[key] ?? '').trim()) throw new BadRequestException(`${key} is required`);
    }
    if (!(quantity > 0)) throw new BadRequestException('quantity must be greater than 0');
    if (!(pricePerUnit > 0)) throw new BadRequestException('pricePerUnit must be greater than 0');

    const listing = await this.prisma.listing.create({
      data: {
        produce: titleCase(input.produce),
        quantity,
        unit: input.unit.trim().toLowerCase(),
        pricePerUnit,
        location: titleCase(input.location),
        availability: input.availability?.trim() || 'Ready now',
        farmerName: titleCase(input.farmerName),
        farmerPhone: input.farmerPhone.trim(),
      },
    });
    await this.events.log(
      EVENT_TYPE.STATUS_CHANGE,
      `New listing · ${formatQty(quantity)} ${listing.unit} ${listing.produce} @ ${formatNaira(pricePerUnit)} · ${listing.location} (${listing.farmerName})`,
      { listingId: listing.id, source },
    );
    return listing;
  }

  async search(produce?: string, location?: string): Promise<Listing[]> {
    const active = await this.prisma.listing.findMany({
      where: { status: LISTING_STATUS.ACTIVE, quantity: { gt: 0 } },
      orderBy: { createdAt: 'desc' },
    });
    const produceTerms = produce ? normalize(produce) : [];
    const locationTerms = location ? normalize(location) : [];
    const matches = (text: string, terms: string[]) => {
      if (terms.length === 0) return true;
      const words = normalize(text);
      return terms.some((t) => words.some((w) => w.startsWith(t) || t.startsWith(w)));
    };
    return active.filter((l) => matches(l.produce, produceTerms) && matches(l.location, locationTerms));
  }

  async update(listingId: string, input: UpdateListingInput, source: ActionSource): Promise<Listing> {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new NotFoundException(`Listing ${listingId} not found`);

    const data: { quantity?: number; pricePerUnit?: number; status?: string } = {};
    if (input.quantity !== undefined && input.quantity !== null) {
      const q = toNumber(input.quantity);
      if (!(q >= 0)) throw new BadRequestException('quantity must be 0 or more');
      data.quantity = q;
    }
    if (input.pricePerUnit !== undefined && input.pricePerUnit !== null) {
      const p = toNumber(input.pricePerUnit);
      if (!(p > 0)) throw new BadRequestException('pricePerUnit must be greater than 0');
      data.pricePerUnit = p;
    }
    if (input.status) {
      const s = String(input.status).toUpperCase();
      if (s !== LISTING_STATUS.ACTIVE && s !== LISTING_STATUS.SOLD_OUT) {
        throw new BadRequestException('status must be ACTIVE or SOLD_OUT');
      }
      data.status = s;
    }
    const nextQty = data.quantity ?? listing.quantity;
    if (nextQty <= 0) data.status = LISTING_STATUS.SOLD_OUT;
    else if (!input.status && listing.status === LISTING_STATUS.SOLD_OUT) data.status = LISTING_STATUS.ACTIVE;

    const updated = await this.prisma.listing.update({ where: { id: listingId }, data });
    const changes = [
      data.quantity !== undefined && `stock ${formatQty(listing.quantity)} → ${formatQty(updated.quantity)} ${updated.unit}`,
      data.pricePerUnit !== undefined &&
        data.pricePerUnit !== listing.pricePerUnit &&
        `price ${formatNaira(listing.pricePerUnit)} → ${formatNaira(updated.pricePerUnit)}`,
      updated.status !== listing.status && `status ${updated.status}`,
    ].filter(Boolean);
    await this.events.log(
      EVENT_TYPE.STATUS_CHANGE,
      `Stock check · ${updated.produce} (${updated.farmerName}): ${changes.join(', ') || 'no change'}`,
      { listingId, source },
    );
    return updated;
  }

  /**
   * Updates farmer details on a listing. When `applyToAllFarmerListings` is true,
   * changes to farmerName or farmerPhone also propagate to all other listings owned
   * by the same farmer (matched by original name + phone so shared demo numbers stay distinct),
   * while location and availability always remain per-listing.
   */
  async updateFarmerDetails(
    listingId: string,
    input: UpdateFarmerDetailsInput,
    source: ActionSource,
  ): Promise<{ listing: Listing; updatedCount: number }> {
    const existing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!existing) throw new NotFoundException(`Listing ${listingId} not found`);

    const listingData: {
      farmerName?: string;
      farmerPhone?: string;
      location?: string;
      availability?: string;
    } = {};

    if (input.farmerName !== undefined) {
      const name = String(input.farmerName).trim();
      if (name.length < 2) throw new BadRequestException('farmerName must be at least 2 characters');
      listingData.farmerName = name;
    }
    if (input.farmerPhone !== undefined) {
      const phone = String(input.farmerPhone).trim().replace(/[\s()-]+/g, '');
      const digitCount = phone.replace(/\D/g, '').length;
      if (digitCount < 7 || !/^\+?\d{7,16}$/.test(phone)) {
        throw new BadRequestException('farmerPhone must be a valid phone number (e.g. +2348030001122)');
      }
      listingData.farmerPhone = phone;
    }
    if (input.location !== undefined) {
      const loc = String(input.location).trim();
      if (loc.length < 2) throw new BadRequestException('location must be at least 2 characters');
      listingData.location = loc;
    }
    if (input.availability !== undefined) {
      const avail = String(input.availability).trim();
      if (avail.length < 1) throw new BadRequestException('availability is required');
      listingData.availability = avail;
    }

    if (Object.keys(listingData).length === 0) {
      throw new BadRequestException('Provide at least one farmer detail to update');
    }

    const farmerWideData: { farmerName?: string; farmerPhone?: string } = {};
    if (listingData.farmerName !== undefined && listingData.farmerName !== existing.farmerName) {
      farmerWideData.farmerName = listingData.farmerName;
    }
    if (listingData.farmerPhone !== undefined && listingData.farmerPhone !== existing.farmerPhone) {
      farmerWideData.farmerPhone = listingData.farmerPhone;
    }

    const { listing, updatedCount } = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.listing.update({ where: { id: listingId }, data: listingData });
      let count = 1;

      if (input.applyToAllFarmerListings && Object.keys(farmerWideData).length > 0) {
        const candidates = await tx.listing.findMany({
          where: { id: { not: listingId }, farmerPhone: existing.farmerPhone },
          select: { id: true, farmerName: true },
        });
        const targetNormName = existing.farmerName.trim().toLowerCase();
        const siblingIds = candidates
          .filter((c) => c.farmerName.trim().toLowerCase() === targetNormName)
          .map((c) => c.id);

        if (siblingIds.length > 0) {
          const res = await tx.listing.updateMany({
            where: { id: { in: siblingIds } },
            data: farmerWideData,
          });
          count += res.count;
        }
      }
      return { listing: updated, updatedCount: count };
    });

    const changes = [
      listingData.farmerName && listingData.farmerName !== existing.farmerName && `name "${existing.farmerName}" → "${listing.farmerName}"`,
      listingData.farmerPhone && listingData.farmerPhone !== existing.farmerPhone && `phone → ${maskPhone(listing.farmerPhone)}`,
      listingData.location && listingData.location !== existing.location && `location → ${listing.location}`,
      listingData.availability && listingData.availability !== existing.availability && `availability → "${listing.availability}"`,
    ].filter(Boolean);

    const scopeNote = updatedCount > 1 ? ` (applied across ${updatedCount} listings)` : '';
    await this.events.log(
      EVENT_TYPE.STATUS_CHANGE,
      `Farmer updated · ${listing.produce} (${listing.farmerName}): ${changes.join(', ') || 'saved'}${scopeNote}`,
      { listingId, updatedCount, source },
    );

    return { listing, updatedCount };
  }
}

function titleCase(s: string): string {
  return s
    .trim()
    .split(/\s+/)
    .map((w) => (w.length ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

