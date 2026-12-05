import { Injectable } from '@nestjs/common';
import {
  type Currency,
  formatMoney,
  playerRoleLabels,
  type PlayerRole,
  rolesBySport,
  type Sport,
  type TidyChange,
  type TidyResult,
} from '@leagueforge/shared';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor } from '../auctions/auctions.service.js';
import { columnFor, parseCsv, parsePrice, roleFor } from '../auctions/player-csv.js';
import { notFound } from '../common/app-error.js';
import { DatabaseService } from '../database/database.service.js';
import { auctions } from '../database/schema.js';
import { GroqClient } from './groq.client.js';

// The header the import reads for each field
const headerFor: Record<string, string> = {
  name: 'Name',
  role: 'Role',
  country: 'Country',
  capped: 'Capped',
  basePrice: 'Base Price',
  setName: 'Set',
  overseas: 'Overseas',
  ref: 'Ref',
  imageUrl: 'Image',
};
const fields = Object.keys(headerFor) as [string, ...string[]];
const REQUIRED = ['name', 'role', 'country', 'basePrice'];
// Enough of a column to recognise it, without sending a whole sheet away
const SAMPLES = 25;

const columnsAnswer = z.object({
  columns: z.array(z.object({ header: z.string(), field: z.enum(fields).nullable() })).max(60),
});
const valuesAnswer = z.object({
  roles: z.array(z.object({ value: z.string(), role: z.string().nullable() })).max(200),
  prices: z
    .array(z.object({ value: z.string(), amount: z.number().positive().nullable() }))
    .max(200),
});
export type TidyMapping = z.infer<typeof columnsAnswer> & z.infer<typeof valuesAnswer>;

// Two short questions rather than one long one: which column is which, then what the role and
// price cells in those columns mean. The second can only be asked once the first is answered.
const COLUMNS_TASK = `Match the columns of a messy player sheet to the fields an auction import reads.
Return {"columns": [{"header": string, "field": string|null}]}, one entry for each unknownHeaders entry.
field is one of the fields listed, judged from the header and its sample values, or null if none fits. Never give two headers the same field. A tier, group or pot column is setName.`;

const VALUES_TASK = `Translate cells of a player sheet into what an auction import reads.
Return {"roles": [{"value": string, "role": string|null}], "prices": [{"value": string, "amount": number|null}]}.
roles: one entry for each roleValues entry, with the id of the matching role from allowedRoles (a manager or head coach is coach), or null.
prices: one entry for each priceValues entry, with the amount as a whole number in units of the currency (1 crore = 10000000, 1 lakh = 100000, 1m or 1 million = 1000000, 1k = 1000), or null.`;

const quote = (cell: string) => (/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);

// Renames the headers the mapping recognises, never giving two columns the same field
export function matchColumns(
  header: string[],
  columns: TidyMapping['columns'],
  rows: number,
): { newHeader: string[]; fieldOf: (string | null)[]; changes: TidyChange[] } {
  const fieldOf = header.map((cell) => columnFor(cell));
  const taken = new Set(fieldOf.filter(Boolean));
  const changes: TidyChange[] = [];
  const newHeader = header.map((cell, i) => {
    if (fieldOf[i]) return cell;
    const field = columns.find((c) => c.header === cell)?.field ?? null;
    if (!field || taken.has(field)) return cell;
    taken.add(field);
    fieldOf[i] = field;
    changes.push({ kind: 'column', from: cell, to: headerFor[field]!, count: rows });
    return headerFor[field]!;
  });
  return { newHeader, fieldOf, changes };
}

// Applies a mapping to the sheet. Only what the mapping names is touched, and only into values
// the import already understands, so the organiser sees every change before anything is saved.
export function applyTidy(
  rows: string[][],
  sport: Sport,
  map: TidyMapping,
  currency: Currency = 'INR',
): TidyResult {
  const [header = [], ...body] = rows;
  const unmatched: string[] = [];
  const { newHeader, fieldOf, changes } = matchColumns(header, map.columns, body.length);
  const taken = new Set(fieldOf.filter(Boolean));

  const allowed = new Set<string>(rolesBySport[sport]);
  const roleMap = new Map(
    map.roles
      .filter((r) => r.role && allowed.has(r.role))
      .map((r) => [r.value.trim(), r.role as PlayerRole]),
  );
  const priceMap = new Map(
    map.prices
      .filter((p) => p.amount && Number.isFinite(p.amount))
      .map((p) => [p.value.trim(), Math.round(p.amount!)]),
  );
  const tally = new Map<string, TidyChange>();
  const note = (kind: TidyChange['kind'], from: string, to: string) => {
    const key = `${kind}:${from}`;
    const known = tally.get(key);
    if (known) known.count++;
    else tally.set(key, { kind, from, to, count: 1 });
  };

  const roleAt = fieldOf.indexOf('role');
  const priceAt = fieldOf.indexOf('basePrice');
  const newBody = body.map((cells) => {
    const next = [...cells];
    const role = next[roleAt]?.trim();
    if (roleAt >= 0 && role && !roleFor(role, sport)) {
      const fixed = roleMap.get(role);
      if (fixed) {
        next[roleAt] = fixed;
        note('role', role, playerRoleLabels[fixed]);
      } else if (!unmatched.includes(`Role "${role}"`)) unmatched.push(`Role "${role}"`);
    }
    const price = next[priceAt]?.trim();
    if (priceAt >= 0 && price && !parsePrice(price)) {
      const fixed = priceMap.get(price);
      if (fixed) {
        next[priceAt] = String(fixed);
        note('price', price, formatMoney(fixed, currency));
      } else if (!unmatched.includes(`Price "${price}"`)) unmatched.push(`Price "${price}"`);
    }
    return next;
  });

  for (const field of REQUIRED) {
    if (!taken.has(field)) unmatched.unshift(`No column for ${headerFor[field]}`);
  }
  return {
    csv: [newHeader, ...newBody].map((cells) => cells.map(quote).join(',')).join('\n'),
    changes: [...changes, ...tally.values()],
    unmatched: unmatched.slice(0, 20),
    source: 'groq',
  };
}

// Tidies a messy player sheet before it is imported: odd column names, roles written a dozen ways
// and prices like "1.5 crore". Groq only suggests what each thing means; the server checks every
// suggestion against what the import accepts, and nothing is imported until the organiser says so.
@Injectable()
export class TidyService {
  constructor(
    private readonly database: DatabaseService,
    private readonly groq: GroqClient,
  ) {}

  async tidy(actor: Actor, auctionId: string, csv: string): Promise<TidyResult> {
    const auction = await this.database.withTenant(
      { userId: actor.userId, orgId: actor.orgId },
      async (tx) =>
        (
          await tx
            .select({ sport: auctions.sport, currency: auctions.currency })
            .from(auctions)
            .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, actor.orgId)))
        )[0],
    );
    if (!auction) throw notFound('Auction');

    const rows = parseCsv(csv.replace(/^\uFEFF/, ''));
    const [header = [], ...body] = rows;
    const distinct = (i: number, keep: (value: string) => boolean = () => true) => [
      ...new Set(body.map((cells) => cells[i]?.trim() ?? '').filter((v) => v && keep(v))),
    ];
    const unknownHeaders = header
      .map((cell, i) => ({ header: cell, i }))
      .filter(({ header: cell }) => cell.trim() && !columnFor(cell))
      .map(({ header: cell, i }) => ({ header: cell, samples: distinct(i).slice(0, SAMPLES) }));
    const failed = (extra: string[]) => ({
      csv,
      changes: [],
      unmatched: extra.slice(0, 20),
      source: 'plain' as const,
    });

    let columns: TidyMapping['columns'] = [];
    if (unknownHeaders.length > 0) {
      const answer = await this.groq.json(columnsAnswer, {
        task: COLUMNS_TASK,
        timeoutMs: 15_000,
        maxTokens: 1200,
        facts: { sport: auction.sport, fields, unknownHeaders },
      });
      if (!answer) return failed(unknownHeaders.map((h) => `Column "${h.header}"`));
      columns = answer.columns;
    }

    // Where the role and price columns are once the columns are matched
    const { fieldOf } = matchColumns(header, columns, body.length);
    const roleAt = fieldOf.indexOf('role');
    const priceAt = fieldOf.indexOf('basePrice');
    const roleValues = roleAt >= 0 ? distinct(roleAt, (v) => !roleFor(v, auction.sport)) : [];
    const priceValues = priceAt >= 0 ? distinct(priceAt, (v) => !parsePrice(v)) : [];

    let values: z.infer<typeof valuesAnswer> = { roles: [], prices: [] };
    if (roleValues.length > 0 || priceValues.length > 0) {
      values =
        (await this.groq.json(valuesAnswer, {
          task: VALUES_TASK,
          timeoutMs: 15_000,
          maxTokens: 2000,
          facts: {
            sport: auction.sport,
            currency: auction.currency,
            allowedRoles: rolesBySport[auction.sport].map((id) => ({
              id,
              label: playerRoleLabels[id],
            })),
            roleValues: roleValues.slice(0, 100),
            priceValues: priceValues.slice(0, 100),
          },
        })) ?? values;
    }
    if (unknownHeaders.length === 0 && values.roles.length + values.prices.length === 0) {
      if (roleValues.length + priceValues.length === 0) {
        return { csv, changes: [], unmatched: [], source: 'plain' };
      }
      return failed([
        ...roleValues.map((v) => `Role "${v}"`),
        ...priceValues.map((v) => `Price "${v}"`),
      ]);
    }
    return applyTidy(rows, auction.sport, { columns, ...values }, auction.currency);
  }
}
