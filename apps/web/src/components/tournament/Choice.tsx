import { cn } from '../../lib/cn';

export interface ChoiceOption {
  value: string;
  label: string;
  disabled?: boolean;
}

// A row of pill-shaped radio buttons
export function Choice({
  legend,
  name,
  value,
  options,
  onChange,
  size = 'md',
}: {
  legend: string;
  name: string;
  value: string | null;
  options: ChoiceOption[];
  onChange: (value: string) => void;
  size?: 'md' | 'lg';
}) {
  return (
    <fieldset>
      <legend className="text-small font-semibold">{legend}</legend>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              'flex cursor-pointer items-center rounded-control px-4 text-small font-semibold',
              size === 'lg' ? 'h-12' : 'h-11',
              'transition-[background-color,color,box-shadow,transform,translate,scale,rotate] duration-150 ease-snap active:scale-95',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-paddle',
              'has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40',
              value === option.value
                ? 'bg-paddle text-paddle-ink'
                : 'bg-stand text-mist shadow-[inset_0_0_0_1px_var(--color-rail)] hover:text-chalk',
            )}
          >
            <input
              type="radio"
              name={name}
              checked={value === option.value}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
