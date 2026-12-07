import { Injectable, Logger } from '@nestjs/common';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { apiPath } from '../common/paths.js';
import {
  type AuctionPreset,
  auctionRulesSchema,
  type PresetCatalogue,
  type ShowcasePlayer,
  sports,
  type UpcomingAuction,
  franchiseInputSchema,
  type AuctionRules,
  bowlingStyles,
  type PlayerStats,
  auctionModes,
  type PresetMode,
  coachesFor,
  managerSeats,
  megaSquadRange,
  sideSizes,
  type Sport,
} from '@thedugout/shared';
import { z } from 'zod';
import { type PlayerRow, parsePlayers } from './player-csv.js';

// Presets ship with the repository; presets/local holds private ones that are never committed,
// such as a league using real team names, with logos placed in the web app's public/presets.
// Enough for every league to show its best two in the home page reel
const SHOWCASE_PER_LEAGUE = 2;
// Faces shown on a league's card
const STARS_PER_LEAGUE = 4;

const ROOTS = [`${apiPath('presets')}/`, `${apiPath('presets', 'local')}/`];

const upcomingSchema = z.array(
  z.object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    name: z.string().min(2).max(60),
    sport: z.string().min(2).max(30),
    tagline: z.string().min(2).max(120),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  }),
);

const showcaseSchema = z.array(z.object({ preset: z.string(), name: z.string() })).max(40);

const presetFileSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(300),
  featured: z
    .object({
      sport: z.string().min(2).max(30),
      tagline: z.string().min(2).max(120),
      accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      order: z.number().int().min(0).max(1000).optional(),
    })
    .optional(),
  // The competition's emblem: a file in the web app's public/presets/<id>/ folder, or a link
  logo: z
    .string()
    .regex(/^[A-Za-z0-9._-]+$/)
    .optional(),
  logoUrl: z
    .string()
    .regex(/^https:\/\/\S+$/)
    .max(300)
    .optional(),
  // An emblem drawn for this project, shipped in the web app's public/badges folder
  badge: z
    .string()
    .regex(/^[a-z0-9-]+\.svg$/)
    .optional(),
  // Players who are in every room of this league, however small the pool is drawn
  keep: z.array(z.string().min(2).max(80)).max(30).optional(),
  // The names whose portraits front the league on the home page, ahead of the best-rated
  faces: z.array(z.string().min(2).max(80)).max(8).optional(),
  // The ways to play this league; any mode left out gets a default worked out from the rules
  modes: z
    .array(
      z.object({
        mode: z.enum(auctionModes),
        label: z.string().min(2).max(40),
        purse: z.number().int().positive(),
        squadMin: z.number().int().min(1).max(40),
        squadMax: z.number().int().min(1).max(40),
        overseasMax: z.number().int().min(0).max(40),
        poolSize: z.number().int().min(2).max(2000).nullable(),
      }),
    )
    .max(3)
    .optional(),
  // A stand-in for a fresh clone: listed only while no other preset is installed
  fallback: z.boolean().optional(),
  sport: z.enum(sports).default('cricket'),
  rules: auctionRulesSchema,
  franchises: z
    .array(
      franchiseInputSchema.omit({ logoUrl: true }).extend({
        // A file in the web app's public/presets/<id>/ folder, used when it is there
        logo: z
          .string()
          .regex(/^[A-Za-z0-9._-]+$/)
          .optional(),
        // Otherwise a freely licensed image link, such as one on Wikimedia Commons
        logoUrl: z
          .string()
          .regex(/^https:\/\/\S+$/)
          .max(300)
          .optional(),
      }),
    )
    .min(2)
    .max(20),
});

// Photos dropped into the web app's public folder are picked up by name: <player-name>.jpg or
// <player-ref>.png, for example virat-kohli.jpg. The folder is git-ignored with the rest of a
// private preset.
const PHOTO_ROOT = `${apiPath('..', 'web', 'public', 'presets')}/`;
const PHOTO_TYPES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);

const nameSlug = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function photosFor(id: string): Map<string, string> {
  const files = new Map<string, string>();
  try {
    for (const file of readdirSync(`${PHOTO_ROOT}${id}/players/`)) {
      if (PHOTO_TYPES.has(extname(file).toLowerCase())) {
        files.set(basename(file, extname(file)).toLowerCase(), file);
      }
    }
  } catch {
    // No photo folder for this preset
  }
  return files;
}

export interface LoadedPreset extends AuctionPreset {
  fallback: boolean;
  keep: string[];
  rules: AuctionRules;
  franchises: (z.output<typeof franchiseInputSchema> & { logoUrl: string | null })[];
  players: PlayerRow[];
}

@Injectable()
export class PresetsService {
  private readonly logger = new Logger(PresetsService.name);
  private cache: Map<string, LoadedPreset> | null = null;

  // Every preset can still be created by id; the list only hides fallbacks once real ones exist
  list(): AuctionPreset[] {
    const all = [...this.load().values()];
    const shown = all.some((preset) => !preset.fallback)
      ? all.filter((preset) => !preset.fallback)
      : all;
    return shown.map(
      ({
        id,
        name,
        sport,
        rules,
        description,
        franchiseCount,
        playerCount,
        featured,
        crests,
        stars,
        logoUrl,
        teams,
        modes,
        homeCountry,
      }) => ({
        id,
        name,
        logoUrl,
        teams,
        modes,
        homeCountry,
        sport,
        currency: rules.currency,
        increments: rules.increments,
        description,
        franchiseCount,
        playerCount,
        crests,
        stars,
        ...(featured ? { featured } : {}),
      }),
    );
  }

  // Featured presets come first, then the rest; announced leagues follow separately
  catalogue(): PresetCatalogue {
    const rank = (preset: AuctionPreset) =>
      preset.featured ? (preset.featured.order ?? 500) : 10_000;
    const presets = this.list().sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    const upcoming: UpcomingAuction[] = [];
    for (const root of ROOTS) {
      try {
        upcoming.push(
          ...upcomingSchema.parse(JSON.parse(readFileSync(`${root}upcoming.json`, 'utf8'))),
        );
      } catch (error) {
        if ((error as { code?: string }).code !== 'ENOENT') {
          this.logger.warn(`Ignoring ${root}upcoming.json: ${(error as Error).message}`);
        }
      }
    }
    return { presets, upcoming, showcase: this.showcase(presets) };
  }

  // The two best-rated players with photos from each featured league, taken a round at a time
  // so the reel moves between leagues and sports instead of staying on one
  private showcase(presets: AuctionPreset[]): ShowcasePlayer[] {
    const chosen = this.chosenShowcase();
    if (chosen.length > 1) return chosen;
    const leagues = presets
      .filter((preset) => preset.featured)
      .map((preset) =>
        (this.get(preset.id)?.players ?? [])
          .map(({ input }) => input)
          .filter((player) => player.imageUrl && player.rating != null)
          .sort((a, b) => b.rating! - a.rating!)
          .slice(0, SHOWCASE_PER_LEAGUE)
          .map((player): ShowcasePlayer => ({
            presetId: preset.id,
            name: player.name,
            role: player.role,
            country: player.country,
            imageUrl: player.imageUrl!,
            rating: player.rating!,
            basePrice: player.basePrice,
          })),
      );
    const picked: ShowcasePlayer[] = [];
    for (let round = 0; round < SHOWCASE_PER_LEAGUE; round++) {
      for (const players of leagues) if (players[round]) picked.push(players[round]!);
    }
    return picked;
  }

  // The home page's running order when presets/showcase.json names it: each entry a league and a
  // player in it. Anyone missing, unrated or without a photo is skipped.
  private chosenShowcase(): ShowcasePlayer[] {
    let entries: z.infer<typeof showcaseSchema>;
    try {
      entries = showcaseSchema.parse(JSON.parse(readFileSync(`${ROOTS[0]}showcase.json`, 'utf8')));
    } catch (error) {
      if ((error as { code?: string }).code !== 'ENOENT') {
        this.logger.warn(`Ignoring showcase.json: ${(error as Error).message}`);
      }
      return [];
    }
    return entries.flatMap(({ preset, name }) => {
      const player = (this.get(preset)?.players ?? [])
        .map(({ input }) => input)
        .filter((row) => row.name === name && row.imageUrl && row.rating != null)
        // A name shared by two entries, such as a player and a coach, means the better-rated one
        .sort((a, b) => b.rating! - a.rating!)[0];
      return player
        ? [
            {
              presetId: preset,
              name: player.name,
              role: player.role,
              country: player.country,
              imageUrl: player.imageUrl!,
              rating: player.rating!,
              basePrice: player.basePrice,
            },
          ]
        : [];
    });
  }

  get(id: string): LoadedPreset | undefined {
    return this.load().get(id);
  }

  mode(id: string, mode: PresetMode['mode']): PresetMode | undefined {
    return this.get(id)?.modes.find((item) => item.mode === mode);
  }

  // Read once and kept in memory; a broken preset is logged and skipped, never fatal
  private load(): Map<string, LoadedPreset> {
    if (this.cache) return this.cache;
    const presets = new Map<string, LoadedPreset>();
    for (const root of ROOTS) {
      for (const id of safeList(root)) {
        if (id === 'local' || !/^[a-z0-9-]{1,60}$/.test(id)) continue;
        try {
          presets.set(id, this.read(root, id));
        } catch (error) {
          this.logger.warn(`Skipping preset ${id}: ${(error as Error).message}`);
        }
      }
    }
    this.cache = presets;
    return presets;
  }

  private read(root: string, id: string): LoadedPreset {
    const dir = `${root}${id}/`;
    const file = presetFileSchema.parse(JSON.parse(readFileSync(`${dir}preset.json`, 'utf8')));
    const { rows, errors } = parsePlayers(
      readFileSync(`${dir}players.csv`, 'utf8'),
      file.rules.homeCountry,
      `/presets/${id}/players/`,
      file.sport,
    );
    if (errors.length > 0) {
      throw new Error(`players.csv row ${errors[0]?.row}: ${errors[0]?.message}`);
    }
    // Ratings and career figures sit beside the player list, keyed by each player's reference
    const extras = readExtras(dir, this.logger);
    for (const row of rows) {
      const extra = extras.get(row.ref);
      if (!extra) continue;
      row.input.rating = extra.rating;
      row.input.style = extra.style;
      row.input.stats = extra.stats;
    }
    const photos = photosFor(id);
    for (const row of rows) {
      if (row.input.imageUrl) continue;
      const found = photos.get(row.ref) ?? photos.get(nameSlug(row.input.name));
      if (found) row.input.imageUrl = `/presets/${id}/players/${found}`;
    }
    // A file in the web app's folder wins; otherwise the linked one; otherwise none, and a team
    // shows its colours and code
    const imageOf = (logo?: string, logoUrl?: string) =>
      logo && existsSync(`${PHOTO_ROOT}${id}/${logo}`)
        ? `/presets/${id}/${logo}`
        : (logoUrl ?? null);
    const franchises = file.franchises.map(({ logo, logoUrl, ...franchise }) => ({
      ...franchise,
      logoUrl: imageOf(logo, logoUrl),
    }));
    return {
      id,
      name: file.name,
      description: file.description,
      sport: file.sport,
      currency: file.rules.currency,
      increments: file.rules.increments,
      logoUrl: file.badge ? `/badges/${file.badge}` : imageOf(file.logo, file.logoUrl),
      fallback: file.fallback ?? false,
      keep: file.keep ?? [],
      rules: file.rules,
      franchiseCount: file.franchises.length,
      playerCount: rows.length,
      ...(file.featured ? { featured: file.featured } : {}),
      franchises,
      crests: franchises.slice(0, 6).map(crestOf),
      stars: rows
        .map(({ input }) => input)
        .filter((player) => player.imageUrl && player.rating != null)
        .sort((a, b) => {
          const rank = (name: string) => {
            const at = (file.faces ?? []).indexOf(name);
            return at === -1 ? Number.MAX_SAFE_INTEGER : at;
          };
          return rank(a.name) - rank(b.name) || b.rating! - a.rating!;
        })
        .slice(0, STARS_PER_LEAGUE)
        .map((player) => ({
          name: player.name,
          role: player.role,
          imageUrl: player.imageUrl!,
          rating: player.rating!,
        })),
      teams: franchises.map(crestOf),
      modes: modesFor(
        file.sport,
        file.rules,
        file.modes ?? [],
        rows.length,
        file.franchises.length,
        rows.filter((row) => row.input.role === 'coach').length,
      ),
      homeCountry: file.rules.homeCountry,
      players: rows,
    };
  }
}

const crestOf = (team: {
  code: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl: string | null;
}) => ({
  code: team.code,
  name: team.name,
  primaryColor: team.primaryColor,
  secondaryColor: team.secondaryColor,
  logoUrl: team.logoUrl,
});

// The three modes of a league. A preset can spell each one out; otherwise mega is the preset's own
// rules with the whole list, mini is one playing side from a random 135, and small is five players
// from sixty. A pool never asks for more players than the list has. A football pool also holds a
// manager for every team and two more, bought on top of the squad.
type ModeRules = Omit<PresetMode, 'players' | 'coaches'>;

export function modesFor(
  sport: Sport,
  rules: AuctionRules,
  given: ModeRules[],
  listSize: number,
  teams = 0,
  listCoaches = 0,
): PresetMode[] {
  // A mini auction asks every team to buy one playing side
  const side = sideSizes[sport];
  const coaches = sport === 'football' ? Math.min(listCoaches, coachesFor(teams)) : 0;
  const outfield = listSize - (sport === 'football' ? listCoaches : 0);
  const defaults: Record<PresetMode['mode'], ModeRules> = {
    mega: {
      mode: 'mega',
      label: 'Mega auction',
      purse: rules.purse,
      squadMin: rules.squadMin,
      squadMax: rules.squadMax,
      overseasMax: rules.overseasMax,
      poolSize: null,
    },
    mini: {
      mode: 'mini',
      label: `${side + managerSeats(sport)}-player mini`,
      purse: Math.round(rules.purse * 0.8),
      squadMin: side,
      squadMax: side,
      overseasMax: Math.min(rules.overseasMax, Math.ceil(side / 3)),
      poolSize: 135,
    },
    small: {
      mode: 'small',
      label: '5-player sprint',
      purse: Math.round(rules.purse / 3),
      squadMin: 5,
      squadMax: 5,
      overseasMax: Math.min(rules.overseasMax, 2),
      poolSize: 60,
    },
  };
  return auctionModes.map((mode) => {
    const chosen = given.find((item) => item.mode === mode) ?? defaults[mode];
    const poolSize =
      chosen.poolSize !== null && chosen.poolSize < outfield + coaches ? chosen.poolSize : null;
    const players = poolSize === null ? outfield : poolSize - coaches;
    if (mode !== 'mega') return { ...chosen, poolSize, players, coaches };
    // A mega squad is a full side plus a bench: every team buys at least the smallest size the
    // sport allows (20 in cricket and football) and may go up to the largest (25)
    const sizes = megaSquadRange(sport, players, teams);
    const squadMin = sizes[0]!;
    const squadMax = sizes.at(-1)!;
    return {
      ...chosen,
      poolSize,
      players,
      coaches,
      squadMin,
      squadMax,
      overseasMax: Math.min(chosen.overseasMax, squadMax),
    };
  });
}

const extrasSchema = z.record(
  z.string(),
  z.object({
    rating: z.number().int().min(1).max(100),
    style: z.enum(bowlingStyles).nullable(),
    stats: z
      .object({
        matches: z.number().int().min(0),
        seasons: z.tuple([z.string(), z.string()]),
        catches: z.number().int().min(0),
        stumpings: z.number().int().min(0),
        bat: z.object({}).passthrough().optional(),
        bowl: z.object({}).passthrough().optional(),
      })
      .passthrough(),
  }),
);

function readExtras(dir: string, logger: Logger) {
  try {
    const parsed = extrasSchema.parse(JSON.parse(readFileSync(`${dir}stats.json`, 'utf8')));
    // References are compared without case, as the player list stores them
    return new Map(
      Object.entries(parsed).map(([ref, extra]) => [ref.toLowerCase(), extra]) as [
        string,
        { rating: number; style: 'pace' | 'spin' | null; stats: PlayerStats },
      ][],
    );
  } catch (error) {
    if ((error as { code?: string }).code !== 'ENOENT') {
      logger.warn(`Ignoring ${dir}stats.json: ${(error as Error).message}`);
    }
    return new Map<string, { rating: number; style: 'pace' | 'spin' | null; stats: PlayerStats }>();
  }
}

function safeList(dir: string): string[] {
  try {
    return readdirSync(dir).filter((entry) => statSync(`${dir}${entry}`).isDirectory());
  } catch {
    return [];
  }
}
