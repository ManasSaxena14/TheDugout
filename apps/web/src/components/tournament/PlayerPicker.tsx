import { guestName, guestRef, playerRoleLabels, type SquadMember } from '@thedugout/shared';
import { useState } from 'react';
import { SelectField, TextField } from '../ui/Field';

const SOMEONE_ELSE = '__someone_else__';

// Picks a player from a squad. Local leagues often field someone who was not in the auction, so
// the scorer can also type a name.
export function PlayerPicker({
  label,
  squad,
  value,
  onChange,
  exclude = [],
  optional = false,
}: {
  label: string;
  squad: SquadMember[];
  value: string | null;
  onChange: (ref: string | null) => void;
  exclude?: readonly (string | null)[];
  optional?: boolean;
}) {
  const [typing, setTyping] = useState(value !== null && guestName(value) !== null);
  const [typed, setTyped] = useState(value ? (guestName(value) ?? '') : '');
  const options = squad.filter((member) => !exclude.includes(member.id));

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <SelectField
        label={label}
        value={typing ? SOMEONE_ELSE : (value ?? '')}
        onChange={(event) => {
          const next = event.target.value;
          if (next === SOMEONE_ELSE) {
            setTyping(true);
            onChange(typed.trim().length >= 2 ? guestRef(typed) : null);
          } else {
            setTyping(false);
            onChange(next === '' ? null : next);
          }
        }}
      >
        <option value="">{optional ? 'Not recorded' : 'Choose…'}</option>
        {options.map((member) => (
          <option key={member.id} value={member.id}>
            {member.name}
            {member.role in playerRoleLabels
              ? ` · ${playerRoleLabels[member.role as keyof typeof playerRoleLabels]}`
              : ''}
          </option>
        ))}
        <option value={SOMEONE_ELSE}>Someone else…</option>
      </SelectField>
      {typing && (
        <TextField
          label="Their name"
          value={typed}
          maxLength={40}
          autoComplete="off"
          onChange={(event) => {
            setTyped(event.target.value);
            const name = event.target.value.trim();
            const ref = name.length >= 2 ? guestRef(name) : null;
            onChange(ref && !exclude.includes(ref) ? ref : null);
          }}
        />
      )}
    </div>
  );
}
