import { createContext } from 'react';

// Names the scorer has already typed in this match, offered again so a side with no auction squad
// is not spelt afresh on every ball
export const GuestNames = createContext<readonly string[]>([]);
