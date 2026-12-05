import type { Advice } from '@leagueforge/shared';

// What a piece of advice is about, whatever the count in it: "No wicket-keepers yet: ..",
// "Only 1 wicket-keepers: .." and "2 wicket-keepers" are all about wicket-keepers
const topic = (text: string) => {
  const match = /^(?:No (.+?) yet|Only (?:\d+|one) (.+?)):/.exec(text) ?? /^\d+ (.+)$/.exec(text);
  return (match?.[1] ?? match?.[2] ?? text).replace(/s$/, '').trim();
};

// Reaching the minimum squad size is a gap every player fills, so it never counts
const minimum = (advice: Advice) => /to reach the minimum/.test(advice.text);

// The gaps a squad had before that it no longer has after, matched by topic, so a squad going
// from one bowler to two has not "filled" its bowling gap
export function filledGaps(before: Advice[], after: Advice[]): Advice[] {
  const stillMissing = new Set(after.filter((a) => a.tone === 'need').map((a) => topic(a.text)));
  return before.filter((a) => a.tone === 'need' && !minimum(a) && !stillMissing.has(topic(a.text)));
}

export const realGaps = (advice: Advice[]) =>
  advice.filter((a) => a.tone === 'need' && !minimum(a));

// The gaps a player makes smaller, even without closing them: a first bowler for a side that
// needs four helps with its bowling
export function helpedGaps(before: Advice[], after: Advice[]): Advice[] {
  const afterTexts = new Set(after.map((a) => a.text));
  return realGaps(before).filter((a) => !afterTexts.has(a.text));
}
