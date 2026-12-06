import type { RoomAssist, RoomPlan } from '@thedugout/shared';
import { useMutation } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useId, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { Button } from '../ui/Button';
import { LotTagIcon } from '../ui/icons';

// Setting a room up by describing it: the sentence is read into settings, which fill the form
// below for the organiser to check. Nothing is created until they press Create themselves.
export function DescribeRoom({
  presetId,
  placeholder,
  onPlan,
}: {
  presetId?: string;
  placeholder: string;
  onPlan: (plan: RoomPlan) => void;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [understood, setUnderstood] = useState<string[] | null>(null);
  const read = useMutation({
    mutationFn: () =>
      api<RoomAssist>('POST', '/api/assist/room', { text, ...(presetId ? { presetId } : {}) }),
    onSuccess: (answer) => {
      onPlan(answer.plan);
      setUnderstood(answer.understood);
    },
  });

  const submit = () => {
    if (text.trim().length >= 3 && !read.isPending) read.mutate();
  };

  return (
    <section
      aria-labelledby={`${id}-label`}
      className="flex flex-col gap-3 rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)] sm:p-5"
    >
      <div className="flex flex-col gap-1">
        <label id={`${id}-label`} htmlFor={id} className="flex items-center gap-2 font-semibold">
          <LotTagIcon aria-hidden className="size-4 text-ice" />
          Describe your room <span className="font-normal text-haze">(optional)</span>
        </label>
        <p id={`${id}-hint`} className="text-small text-haze">
          A shortcut: write it in a sentence and the settings below fill in. Skip it to set them
          yourself.
        </p>
      </div>
      {/* Not a form of its own: it sits inside the page's form, and Enter must not create the room */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <textarea
          id={id}
          aria-describedby={`${id}-hint`}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          rows={2}
          maxLength={600}
          placeholder={placeholder}
          className="min-h-12 flex-1 resize-none rounded-control bg-pit px-3 py-2.5 text-body text-chalk shadow-[inset_0_0_0_1.5px_var(--color-rail-strong)] placeholder:text-smoke focus-visible:shadow-[inset_0_0_0_2px_var(--color-paddle)] focus-visible:outline-none"
        />
        <Button
          type="button"
          variant="ice"
          disabled={text.trim().length < 3}
          loading={read.isPending}
          className="sm:h-12"
          onClick={submit}
        >
          Fill the form
        </Button>
      </div>
      {read.isError && (
        <p className="text-small text-paddle" role="alert">
          {read.error instanceof ApiError ? read.error.message : 'Could not read that. Try again.'}
        </p>
      )}
      {understood && (
        <div role="status" className="flex flex-col gap-2">
          {understood.length === 0 ? (
            <p className="text-small text-haze">
              Nothing in that changed the form. Try numbers, like “8 teams, 18 players each”.
            </p>
          ) : (
            <>
              <p className="text-small text-haze">Filled in below. Check it before you create:</p>
              <ul className="flex flex-wrap gap-1.5">
                {understood.map((item) => (
                  <li
                    key={item}
                    className="flex items-center gap-1.5 rounded-full bg-ice/10 px-2.5 py-1 text-small text-ice motion-safe:animate-[pop_var(--duration-state)_var(--ease-spring)]"
                  >
                    <Check aria-hidden className="size-3.5" />
                    {item}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
