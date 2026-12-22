import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Listing } from '@prisma/client';
import { ActionSource, EVENT_TYPE, LISTING_STATUS } from '../common/constants';
import { formatNaira, formatQty, toNumber } from '../common/format';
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
}

function titleCase(s: string): string {
  return s
    .trim()
    .split(/\s+/)
    .map((w) => (w.length ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

