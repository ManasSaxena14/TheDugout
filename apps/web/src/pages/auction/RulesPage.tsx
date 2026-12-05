import {
  bidClockOptions,
  type AuctionFormat,
  type AuctionDetail,
  type AuctionRules,
  auctionRulesSchema,
  moneyUnits,
  type Currency,
  nextBid,
} from '@leagueforge/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, RotateCcw, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Switch } from '../../components/auctions/ControlRoom';
import { Button } from '../../components/ui/Button';
import { SelectField, TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { useToast } from '../../components/ui/toast-context';
import { useFieldErrors } from '../../components/ui/useForm';
import { api, ApiError } from '../../lib/api';
import { auctionPath, storeAuction, useAuctionContext } from '../../lib/auctions';
import { useMoney } from '../../lib/money';
import { keys } from '../../lib/query';

// The form edits amounts as text in the currency's units (crores and lakhs for rupees, millions
// for the rest); the API takes whole units
interface Draft {
  purse: string;
  squadMin: string;
  squadMax: string;
  overseasMax: string;
  homeCountry: string;
  format: AuctionFormat;
  currency: Currency;
  bands: { upTo: string; step: string }[];
  // Empty for the server's default clock
  bidSeconds: string;
  unsoldReturn: boolean;
  hideUpcoming: boolean;
}

const toDraft = (rules: AuctionRules): Draft => {
  const { large, small } = moneyUnits(rules.currency);
  return {
    purse: String(rules.purse / large.value),
    squadMin: String(rules.squadMin),
    squadMax: String(rules.squadMax),
    overseasMax: String(rules.overseasMax),
    homeCountry: rules.homeCountry,
    format: rules.format,
    currency: rules.currency,
    bands: rules.increments.map((band) => ({
      upTo: band.upTo === null ? '' : String(band.upTo / large.value),
      step: String(band.step / small.value),
    })),
    bidSeconds: rules.bidSeconds === null ? '' : String(rules.bidSeconds),
    unsoldReturn: rules.unsoldReturn,
    hideUpcoming: rules.hideUpcoming,
  };
};

const amount = (value: string, unit: number) => {
  const number = Number(value);
  return value.trim() && Number.isFinite(number) ? Math.round(number * unit) : Number.NaN;
};

const fromDraft = (draft: Draft) => {
  const { large, small } = moneyUnits(draft.currency);
  return {
    purse: amount(draft.purse, large.value),
    squadMin: Number(draft.squadMin),
    squadMax: Number(draft.squadMax),
    overseasMax: Number(draft.overseasMax),
    homeCountry: draft.homeCountry,
    format: draft.format,
    increments: draft.bands.map((band, index) => ({
      upTo: index === draft.bands.length - 1 ? null : amount(band.upTo, large.value),
      step: amount(band.step, small.value),
    })),
    currency: draft.currency,
    bidSeconds: draft.bidSeconds ? Number(draft.bidSeconds) : null,
    unsoldReturn: draft.unsoldReturn,
    hideUpcoming: draft.hideUpcoming,
  };
};

export function RulesPage() {
  const { orgId, auction, canManage } = useAuctionContext();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { fields, formError, validate, fromError, setFormError } = useFieldErrors();
  const [draft, setDraft] = useState(() => toDraft(auction.rules));
  const { format: money } = useMoney();
  const units = moneyUnits(draft.currency);
  const unitWord =
    draft.currency === 'INR'
      ? { large: 'crore', small: 'lakh' }
      : { large: 'million', small: 'million' };
  const [conflict, setConflict] = useState(false);
  const editable = canManage && auction.status === 'draft';

  const save = useMutation({
    mutationFn: (rules: AuctionRules) =>
      api<{ auction: AuctionDetail }>('PATCH', auctionPath(orgId, auction.id), {
        expectedVersion: auction.version,
        rules,
      }),
    onSuccess: ({ auction: updated }) => {
      storeAuction(queryClient, orgId, updated);
      setDraft(toDraft(updated.rules));
      notify('Rules saved');
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setConflict(true);
        setFormError(error.message);
        return;
      }
      // Server field paths start with "rules."
      if (error instanceof ApiError) {
        fromError(
          new ApiError(
            error.status,
            error.code,
            error.message,
            Object.fromEntries(
              Object.entries(error.fields).map(([key, value]) => [
                key.replace(/^rules\./, ''),
                value,
              ]),
            ),
          ),
        );
        return;
      }
      fromError(error);
    },
  });

  function reload() {
    void queryClient
      .fetchQuery({
        queryKey: keys.auction(orgId, auction.id),
        queryFn: async () =>
          (await api<{ auction: AuctionDetail }>('GET', auctionPath(orgId, auction.id))).auction,
      })
      .then((fresh) => {
        setDraft(toDraft(fresh.rules));
        setConflict(false);
        setFormError(null);
      });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const rules = validate(auctionRulesSchema, fromDraft(draft));
    if (rules) save.mutate(rules);
  }

  const set = (key: Exclude<keyof Draft, 'bands'>) => (value: string) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const setBand = (index: number, key: 'upTo' | 'step', value: string) =>
    setDraft((current) => ({
      ...current,
      bands: current.bands.map((band, i) => (i === index ? { ...band, [key]: value } : band)),
    }));

  // A worked example so organisers can sanity-check the bands before saving
  const preview = (() => {
    const parsed = auctionRulesSchema.safeParse(fromDraft(draft));
    if (!parsed.success) return null;
    // Starts at the first step and samples just below each band's ceiling, in any currency
    const bands = parsed.data.increments;
    const ladder = [bands[0]!.step * 4];
    while (ladder.length < 6) ladder.push(nextBid(ladder.at(-1)!, bands));
    const ceilings = bands.flatMap((band) => (band.upTo === null ? [] : [band.upTo]));
    const samples = ceilings.length
      ? [...ceilings.map((upTo) => upTo * 0.97), ceilings.at(-1)! * 2.4]
      : [units.large.value * 2];
    const big = samples.slice(0, 3).map((price) => [price, nextBid(price, parsed.data.increments)]);
    return { ladder, big };
  })();

  return (
    <form
      noValidate
      onSubmit={submit}
      className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
    >
      <fieldset disabled={!editable} className="flex flex-col gap-8">
        {!editable && (
          <Notice>
            {canManage
              ? 'Rules are locked while the auction is ready. Move it back to draft to change them.'
              : 'Only owners and organisers can change the rules.'}
          </Notice>
        )}
        <section className="glass flex flex-col gap-5 rounded-card p-6">
          <h2 className="shout text-h3">Purse and squads</h2>
          <TextField
            label={`Purse per team (${unitWord.large})`}
            type="number"
            inputMode="decimal"
            step="any"
            value={draft.purse}
            onChange={(e) => set('purse')(e.target.value)}
            hint={
              Number.isFinite(amount(draft.purse, units.large.value))
                ? money(amount(draft.purse, units.large.value))
                : undefined
            }
            error={fields.purse}
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField
              label="Min squad"
              type="number"
              value={draft.squadMin}
              onChange={(e) => set('squadMin')(e.target.value)}
              error={fields.squadMin}
            />
            <TextField
              label="Max squad"
              type="number"
              value={draft.squadMax}
              onChange={(e) => set('squadMax')(e.target.value)}
              error={fields.squadMax}
            />
            <TextField
              label="Max overseas"
              type="number"
              value={draft.overseasMax}
              onChange={(e) => set('overseasMax')(e.target.value)}
              error={fields.overseasMax}
            />
          </div>
          <TextField
            label="Home country"
            value={draft.homeCountry}
            onChange={(e) => set('homeCountry')(e.target.value)}
            hint="Players from anywhere else count as overseas"
            error={fields.homeCountry}
          />
          <SelectField
            label="Bidding format"
            value={draft.format}
            onChange={(e) => set('format')(e.target.value)}
            hint={
              draft.format === 'sealed'
                ? 'Each team puts in one hidden bid per player and may change it until the clock runs out. The highest bid wins at its own price.'
                : 'Teams raise the price in turn; every bid adds time to the clock. Teams can set an auto-bid ceiling.'
            }
            error={fields.format}
          >
            <option value="open">Open bidding</option>
            <option value="sealed">Sealed bids</option>
          </SelectField>
          <SelectField
            label="Time per bid"
            value={draft.bidSeconds}
            onChange={(e) => set('bidSeconds')(e.target.value)}
            hint="Every bid restarts the clock at this many seconds"
            error={fields.bidSeconds}
          >
            <option value="">Server default</option>
            {bidClockOptions.map((seconds) => (
              <option key={seconds} value={String(seconds)}>
                {seconds} seconds
              </option>
            ))}
          </SelectField>
          <Switch
            label="Unsold come back"
            hint="Unsold players return for another round once the list runs out."
            checked={draft.unsoldReturn}
            onChange={(unsoldReturn) => setDraft((current) => ({ ...current, unsoldReturn }))}
          />
          <Switch
            label="Hide upcoming players"
            hint="Players are called at random; bidders see only who has been called."
            checked={draft.hideUpcoming}
            onChange={(hideUpcoming) => setDraft((current) => ({ ...current, hideUpcoming }))}
          />
          <SelectField
            label="Currency"
            value={draft.currency}
            onChange={(e) => {
              // The typed numbers stay as they are and are read in the new currency's units
              const next = e.target.value as Currency;
              setDraft((current) => ({ ...current, currency: next }));
            }}
            hint="Purses and bids are counted in whole units of this currency"
            error={fields.currency}
          >
            <option value="INR">Indian rupee (₹)</option>
            <option value="EUR">Euro (€)</option>
            <option value="GBP">Pound sterling (£)</option>
            <option value="USD">US dollar ($)</option>
            <option value="AUD">Australian dollar (A$)</option>
          </SelectField>
        </section>

        <section className="glass flex flex-col gap-4 rounded-card p-6">
          <div>
            <h2 className="shout text-h3">Bid increments</h2>
            <p className="mt-1 text-small text-haze">
              Below each ceiling, bids rise by that band&apos;s step. The last band has no ceiling.
            </p>
          </div>
          <ol className="flex flex-col gap-3">
            {draft.bands.map((band, index) => {
              const last = index === draft.bands.length - 1;
              return (
                <li
                  key={index}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.5rem] items-start gap-3"
                >
                  {last ? (
                    <div className="flex flex-col gap-2">
                      <span className="tag text-mist">Up to ({unitWord.large})</span>
                      <span className="flex h-13 items-center rounded-control px-4 text-body text-haze shadow-[inset_0_0_0_1.5px_var(--color-rail)]">
                        No ceiling
                      </span>
                    </div>
                  ) : (
                    <TextField
                      label={`Up to (${unitWord.large})`}
                      type="number"
                      step="any"
                      value={band.upTo}
                      onChange={(e) => setBand(index, 'upTo', e.target.value)}
                      error={fields[`increments.${index}.upTo`]}
                    />
                  )}
                  <TextField
                    label={`Step (${unitWord.small})`}
                    type="number"
                    step="any"
                    value={band.step}
                    onChange={(e) => setBand(index, 'step', e.target.value)}
                    error={fields[`increments.${index}.step`]}
                  />
                  <button
                    type="button"
                    aria-label={`Remove band ${index + 1}`}
                    disabled={draft.bands.length === 1}
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        bands: current.bands.filter((_, i) => i !== index),
                      }))
                    }
                    className="mt-[30px] flex size-10 items-center justify-center rounded-full text-haze transition-colors hover:bg-stand hover:text-chalk disabled:opacity-30"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ol>
          {fields.increments && <p className="text-small text-flare">{fields.increments}</p>}
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            disabled={draft.bands.length >= 8}
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() =>
              setDraft((current) => ({
                ...current,
                bands: [
                  ...current.bands.slice(0, -1),
                  { upTo: '', step: '' },
                  current.bands.at(-1)!,
                ],
              }))
            }
          >
            Add band
          </Button>
        </section>

        {editable && (
          <div className="flex flex-col gap-3">
            {formError && (
              <Notice tone="danger">
                <span className="flex flex-wrap items-center justify-between gap-3">
                  {formError}
                  {conflict && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={reload}
                      icon={<RotateCcw className="size-4" aria-hidden />}
                    >
                      Load latest
                    </Button>
                  )}
                </span>
              </Notice>
            )}
            <Button type="submit" size="lg" loading={save.isPending} className="sm:self-start">
              Save rules
            </Button>
          </div>
        )}
      </fieldset>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-28 lg:self-start">
        <div className="rounded-card bg-paddle p-6 text-paddle-ink">
          <p className="tag">How bidding climbs</p>
          {preview ? (
            <>
              <p className="shout mt-3 text-h3 leading-snug">
                {preview.ladder.map((price) => money(price)).join(' → ')}
              </p>
              <ul className="mt-5 flex flex-col gap-1.5 text-small font-semibold">
                {preview.big.map(([from, to]) => (
                  <li
                    key={from}
                    className="flex justify-between gap-4 border-t border-paddle-ink/15 pt-1.5 tabular"
                  >
                    <span>After {money(from!)}</span>
                    <span>next {money(to!)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-3 text-body font-semibold">Fix the highlighted fields to see it.</p>
          )}
        </div>
        <p className="text-small text-haze">
          Version {auction.version}. If someone else saves first, you will be asked to load their
          changes rather than overwrite them.
        </p>
      </aside>
    </form>
  );
}
