import type { LiveResult } from '@thedugout/shared';
import { describe, expect, it } from 'vitest';
import { saleRecord } from './auction-record';

const sale = (price: number, playerId = 'p9'): LiveResult => ({
  type: 'sold',
  playerId,
  name: 'Player',
  franchiseId: 't1',
  price,
  seq: 9,
});

describe('saleRecord', () => {
  const earlier = [
    { id: 'p1', price: 500 },
    { id: 'p2', price: 300 },
  ];

  it('calls a sale above every earlier price a record', () => {
    expect(saleRecord(sale(600), earlier)).toEqual({ previous: 500 });
  });

  it('does not call a sale that only matches the top price a record', () => {
    expect(saleRecord(sale(500), earlier)).toBeNull();
  });

  it('ignores the sale itself when the report already holds it', () => {
    expect(saleRecord(sale(600, 'p1'), [{ id: 'p1', price: 600 }, ...earlier.slice(1)])).toEqual({
      previous: 300,
    });
  });

  it('never calls the first sale or an unsold player a record', () => {
    expect(saleRecord(sale(600), [])).toBeNull();
    expect(saleRecord({ ...sale(0), type: 'unsold', price: null }, earlier)).toBeNull();
    expect(saleRecord(sale(600), undefined)).toBeNull();
  });
});
