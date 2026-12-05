import type { FranchiseSummary } from '@thedugout/shared';

// Who bids for a team in the room: its owner, a bot, or the auctioneer calling bids for it
export const runBy = (team: Pick<FranchiseSummary, 'owner' | 'bot'>) =>
  team.owner ? team.owner.displayName : team.bot ? 'Bot' : 'Auctioneer calls';
