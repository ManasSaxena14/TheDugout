import { guestName, guestRef, playerRoleLabels, type SquadMember } from '@thedugout/shared';
import { useContext, useId, useState } from 'react';
import { SelectField, TextField } from '../ui/Field';
import { GuestNames } from './guest-names';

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
  const known = useContext(GuestNames).filter((name) => !exclude.includes(guestRef(name)));
  const listId = useId();

  const type = (text: string) => {
    setTyped(text);
    const name = text.trim();
    const ref = name.length >= 2 ? guestRef(name) : null;
    onChange(ref && !exclude.includes(ref) ? ref : null);
  };
  const suggestions = known.length > 0 && (
    <datalist id={listId}>
      {known.map((name) => (
        <option key={name} value={name} />
      ))}
    </datalist>
  );

  // A side with no squad, such as one entered for a tournament without an auction: a name is all
  // there is to give
  if (squad.length === 0) {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <TextField
          label={label}
          value={typed}
          maxLength={40}
          autoComplete="off"
          list={known.length > 0 ? listId : undefined}
          placeholder={optional ? 'Not recorded' : 'Player name'}
          onChange={(event) => type(event.target.value)}
        />
        {suggestions}
      </div>
    );
  }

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
          list={known.length > 0 ? listId : undefined}
          onChange={(event) => type(event.target.value)}
        />
      )}
      {typing && suggestions}
    </div>
  );
}
