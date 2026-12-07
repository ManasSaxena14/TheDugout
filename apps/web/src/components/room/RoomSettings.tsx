import {
  bidClockOptions,
  breakOptions,
  type LiveSettings,
  type LiveSettingsInput,
  openClockOptions,
  type Pace,
  pacePresets,
} from '@thedugout/shared';
import { SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../../lib/cn';
import { paceLabels, paceOf, seconds, settingsSummary } from '../../lib/room-settings';
import { Switch } from '../auctions/SetupControls';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { Spinner } from '../ui/Spinner';
import { Choice } from '../tournament/Choice';

// The auctioneer's settings, changed while the auction runs. Each change goes to the server at
// once; what is shown selected is always what the server has, never a guess.
export function RoomSettings({
  settings,
  onChange,
}: {
  settings: LiveSettings;
  onChange: (change: LiveSettingsInput) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const pace = paceOf(settings);

  const change = (field: string, value: LiveSettingsInput) => {
    setSaving(field);
    void onChange(value).finally(() => setSaving(null));
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-14 w-full items-center justify-between gap-4 rounded-control bg-stand px-4 py-3 text-left shadow-[inset_0_0_0_1px_var(--color-rail)] transition-[background-color,scale] duration-150 ease-snap hover:bg-tier active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle"
      >
        <span className="flex min-w-0 items-center gap-3">
          <SlidersHorizontal aria-hidden className="size-5 shrink-0 text-chalk" />
          <span className="flex min-w-0 flex-col">
            <span className="text-body font-semibold text-chalk">Room settings</span>
            <span className="truncate text-small text-haze tabular">
              {settingsSummary(settings)}
            </span>
          </span>
        </span>
        <span className="shrink-0 text-body font-semibold text-ice">Change</span>
      </button>

      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Room settings"
        description="Changes reach every screen at once. New clocks start from the next bid and the next player; the player up now keeps the time left."
      >
        <div className="flex flex-col gap-7">
          <fieldset>
            <legend className="text-small font-semibold">Pace</legend>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
              {(Object.keys(pacePresets) as Pace[]).map((key) => {
                const preset = pacePresets[key];
                const selected = pace === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    disabled={saving !== null}
                    onClick={() => change('pace', preset)}
                    className={cn(
                      'flex min-h-11 flex-col items-start gap-0.5 rounded-control px-4 py-3 text-left transition-[background-color,color,scale] duration-150 ease-snap active:scale-[0.97] disabled:cursor-wait',
                      selected
                        ? 'bg-paddle text-paddle-ink'
                        : 'bg-stand text-chalk shadow-[inset_0_0_0_1px_var(--color-rail)] hover:bg-tier',
                    )}
                  >
                    <span className="flex items-center gap-2 text-body font-semibold">
                      {paceLabels[key].name}
                      {saving === 'pace' && !selected && <Spinner />}
                    </span>
                    <span
                      className={cn('text-caption', selected ? 'text-paddle-ink/80' : 'text-haze')}
                    >
                      {paceLabels[key].hint}
                    </span>
                    <span
                      className={cn(
                        'text-caption tabular',
                        selected ? 'text-paddle-ink/80' : 'text-haze',
                      )}
                    >
                      {preset.openSeconds}s to open · {preset.bidSeconds}s a bid ·{' '}
                      {preset.breakSeconds === 0 ? 'no break' : `${preset.breakSeconds}s break`}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <Choice
            legend="Time for the first bid"
            name="open-seconds"
            value={String(settings.openSeconds)}
            onChange={(value) => change('open', { openSeconds: Number(value) })}
            options={openClockOptions.map((value) => ({
              value: String(value),
              label: seconds(value),
              disabled: saving !== null,
            }))}
          />
          <Choice
            legend="Time per bid"
            name="bid-seconds"
            value={String(settings.bidSeconds)}
            onChange={(value) => change('bid', { bidSeconds: Number(value) })}
            options={bidClockOptions.map((value) => ({
              value: String(value),
              label: seconds(value),
              disabled: saving !== null,
            }))}
          />
          <Choice
            legend="Break between players"
            name="break-seconds"
            value={String(settings.breakSeconds)}
            onChange={(value) => change('break', { breakSeconds: Number(value) })}
            options={breakOptions.map((value) => ({
              value: String(value),
              label: seconds(value),
              disabled: saving !== null,
            }))}
          />

          <div className="flex flex-col gap-4 border-t border-rail pt-5">
            <Switch
              label="Hide the player list"
              hint="Teams stop seeing who is coming, and players come up in a random order. Organisers still see the list."
              checked={settings.hideUpcoming}
              onChange={(checked) => change('hide', { hideUpcoming: checked })}
            />
            <Switch
              label="Unsold players come back"
              hint="After the last player, the unsold ones go round again until a round sells nobody."
              checked={settings.unsoldReturn}
              onChange={(checked) => change('unsold', { unsoldReturn: checked })}
            />
          </div>

          <p role="status" className="min-h-5 text-caption text-haze">
            {saving ? 'Saving…' : ''}
          </p>
          <Button variant="secondary" className="w-fit" onClick={() => setOpen(false)}>
            Done
          </Button>
        </div>
      </Sheet>
    </>
  );
}
