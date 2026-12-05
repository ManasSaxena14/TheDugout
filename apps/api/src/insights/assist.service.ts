import { Injectable } from '@nestjs/common';
import {
  CRORE,
  type Currency,
  formatMoney,
  LAKH,
  type RoomAssist,
  type RoomPlan,
  roomPlanSchema,
  sports,
} from '@leagueforge/shared';
import { z } from 'zod';
import { notFound } from '../common/app-error.js';
import { PresetsService } from '../auctions/presets.service.js';
import { GroqClient } from './groq.client.js';

const answer = z.object({ plan: z.record(z.string(), z.unknown()) });

const TASK = `Turn an organiser's description of an auction room into settings.
Return {"plan": {...}}.
plan holds only the settings the description mentions, from: name (string), sport (cricket|football|kabaddi|basketball|wrestling), teamCount (2-20), teamNames (string[]), currency (INR|EUR|GBP|USD|AUD), purse (whole units of the currency; for INR 1 crore = 10000000 and 1 lakh = 100000; 1 million = 1000000), squadMin, squadMax (1-40), overseasMax (0-40, or null for no limit), bidSeconds (3-60), format (open|sealed; sealed means blind bids), unsoldReturn (boolean), hideUpcoming (boolean, players come up in a random hidden order), mode and franchiseCode (only when a league is given: a mode id from its modes and a team code from its teams).
If one number of players per team is given, it is squadMax; set squadMin to the same number unless a minimum is also given.`;

const amount = (value: number, unit: string | undefined, currency: Currency) => {
  const u = unit?.toLowerCase() ?? '';
  if (/^(cr|crore)/.test(u)) return value * CRORE;
  if (/^(l|lakh|lac)/.test(u)) return value * LAKH;
  if (/^(m|million|mn)/.test(u)) return value * 1e6;
  if (/^(k|thousand)/.test(u)) return value * 1e3;
  return currency === 'INR' && value < 1000 ? value * CRORE : value;
};

// Reads the usual ways of describing a room without the model: "8 teams, ₹100 Cr purse, 18 players
// each, 15 second clock". Groq handles anything looser; this keeps the box useful without it.
export function plainPlan(text: string): RoomPlan {
  const t = text.toLowerCase();
  const plan: RoomPlan = {};
  const num = (pattern: RegExp) => {
    const match = pattern.exec(t);
    return match ? Number(match[1]) : undefined;
  };
  plan.sport =
    sports.find((sport) => t.includes(sport)) ?? (/\bnba\b/.test(t) ? 'basketball' : undefined);
  if (/[$]|\busd\b|dollar/.test(t)) plan.currency = /aud|australian/.test(t) ? 'AUD' : 'USD';
  else if (/€|\beur|euro/.test(t)) plan.currency = 'EUR';
  else if (/£|\bgbp\b|pound/.test(t)) plan.currency = 'GBP';
  else if (/₹|\binr\b|crore|\bcr\b|lakh|rupee/.test(t)) plan.currency = 'INR';
  plan.teamCount = num(/(\d{1,2})\s*(?:teams?|franchises?|clubs?|sides)/);
  const purse =
    /(?:₹|\$|€|£)?\s*(\d+(?:\.\d+)?)\s*(cr|crores?|l|lakhs?|lacs?|m|mn|million|k|thousand)?\b[^,.;]*?\bpurse|purse[^\d,.;]*(?:₹|\$|€|£)?\s*(\d+(?:\.\d+)?)\s*(cr|crores?|l|lakhs?|lacs?|m|mn|million|k|thousand)?/.exec(
      t,
    );
  if (purse) {
    const value = Number(purse[1] ?? purse[3]);
    plan.purse = Math.round(amount(value, purse[2] ?? purse[4], plan.currency ?? 'INR'));
  }
  const squad = num(/(\d{1,2})\s*(?:players?|-player)(?:\s*(?:each|per team|a team|squads?))?/);
  const least = num(/(?:at least|min(?:imum)?)\s*(\d{1,2})/);
  const most = num(/(?:at most|max(?:imum)?|up to)\s*(\d{1,2})\s*players?/);
  if (most ?? squad) plan.squadMax = most ?? squad;
  if (least ?? squad) plan.squadMin = least ?? squad;
  const overseas = num(/(\d{1,2})\s*(?:overseas|foreign)/);
  if (overseas !== undefined) plan.overseasMax = overseas;
  if (/no (?:overseas|foreign) (?:limit|cap)/.test(t)) plan.overseasMax = null;
  plan.bidSeconds = num(/(\d{1,2})\s*(?:s\b|secs?\b|seconds?)/);
  if (/sealed|blind/.test(t)) plan.format = 'sealed';
  if (/hide|hidden|random order|surprise/.test(t)) plan.hideUpcoming = true;
  if (/no (?:second round|unsold return)|unsold (?:stay|don.?t come back)/.test(t))
    plan.unsoldReturn = false;
  return Object.fromEntries(Object.entries(plan).filter(([, v]) => v !== undefined));
}

// Sets a room up from a sentence. Whatever is understood fills the form for the organiser to
// check; nothing is created until they press the button themselves.
@Injectable()
export class AssistService {
  constructor(
    private readonly presets: PresetsService,
    private readonly groq: GroqClient,
  ) {}

  async room(text: string, presetId: string | undefined): Promise<RoomAssist> {
    const preset = presetId ? this.presets.get(presetId) : undefined;
    if (presetId && !preset) throw notFound('Preset');
    const modes = preset?.modes ?? [];

    const written = await this.groq.json(answer, {
      task: TASK,
      timeoutMs: 10_000,
      maxTokens: 900,
      facts: {
        description: text,
        league: preset
          ? {
              name: preset.name,
              sport: preset.sport,
              currency: preset.rules.currency,
              modes: modes.map((m) => ({ id: m.mode, label: m.label, squadMax: m.squadMax })),
              teams: preset.franchises.map((team) => ({ code: team.code, name: team.name })),
            }
          : null,
      },
    });
    const parsed = written ? roomPlanSchema.safeParse(written.plan) : null;
    const source = parsed?.success ? 'groq' : 'plain';
    let plan: RoomPlan = parsed?.success ? parsed.data : plainPlan(text);

    // A ready-made league keeps its own sport, money and teams; a scratch room has no modes
    if (preset) {
      plan = {
        bidSeconds: plan.bidSeconds,
        unsoldReturn: plan.unsoldReturn,
        hideUpcoming: plan.hideUpcoming,
        overseasMax: plan.overseasMax,
        name: plan.name,
        mode: modes.some((m) => m.mode === plan.mode) ? plan.mode : undefined,
        franchiseCode: preset.franchises.some((t) => t.code === plan.franchiseCode)
          ? plan.franchiseCode
          : undefined,
      };
    } else {
      delete plan.mode;
      delete plan.franchiseCode;
      if (plan.squadMin && plan.squadMax && plan.squadMin > plan.squadMax) delete plan.squadMin;
      if (plan.teamNames && plan.teamCount && plan.teamNames.length !== plan.teamCount) {
        plan.teamNames = plan.teamNames.slice(0, plan.teamCount);
      }
    }
    plan = Object.fromEntries(Object.entries(plan).filter(([, v]) => v !== undefined));

    const currency = plan.currency ?? preset?.rules.currency ?? 'INR';
    // Written from the checked plan rather than taken from the model, so it always matches the form
    return { plan, understood: describe(plan, currency), source };
  }
}

function describe(plan: RoomPlan, currency: Currency): string[] {
  const out: string[] = [];
  if (plan.sport) out.push(`A ${plan.sport} auction`);
  if (plan.teamNames?.length) out.push(`Teams: ${plan.teamNames.join(', ')}`);
  else if (plan.teamCount) out.push(`${plan.teamCount} teams`);
  if (plan.purse) out.push(`${formatMoney(plan.purse, currency)} purse per team`);
  if (plan.squadMin && plan.squadMin === plan.squadMax) out.push(`${plan.squadMax} players a team`);
  else {
    if (plan.squadMin) out.push(`At least ${plan.squadMin} players a team`);
    if (plan.squadMax) out.push(`At most ${plan.squadMax} players a team`);
  }
  if (plan.overseasMax === null) out.push('No overseas limit');
  else if (plan.overseasMax !== undefined) out.push(`Up to ${plan.overseasMax} overseas players`);
  if (plan.bidSeconds) out.push(`${plan.bidSeconds} seconds on the clock`);
  if (plan.format === 'sealed') out.push('Sealed bids');
  if (plan.hideUpcoming) out.push('Upcoming players hidden');
  if (plan.unsoldReturn === false) out.push('Unsold players do not come back');
  return out;
}
