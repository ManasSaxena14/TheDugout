import { Inject, Injectable } from '@nestjs/common';
import { Counter, collectDefaultMetrics, Gauge, Histogram, Registry } from 'prom-client';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';

// Labels are kept to small fixed sets (route templates, outcome codes), never IDs, so the number
// of series stays bounded however many auctions run
@Injectable()
export class MetricsService {
  readonly registry = new Registry();

  readonly httpDuration = new Histogram({
    name: 'dg_http_request_duration_seconds',
    help: 'HTTP request duration by route template, method and status class',
    labelNames: ['method', 'route', 'status'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [this.registry],
  });

  readonly bidDuration = new Histogram({
    name: 'dg_bid_duration_seconds',
    help: 'Time to judge a bid, from the socket message to the decision',
    labelNames: ['format', 'outcome'] as const,
    buckets: [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25],
    registers: [this.registry],
  });

  readonly bids = new Counter({
    name: 'dg_bids_total',
    help: 'Bids by format and outcome (accepted, or the rejection code)',
    labelNames: ['format', 'outcome'] as const,
    registers: [this.registry],
  });

  readonly autoBids = new Counter({
    name: 'dg_auto_bids_total',
    help: 'Bids placed by auto-bid ceilings',
    registers: [this.registry],
  });

  readonly lots = new Counter({
    name: 'dg_lots_closed_total',
    help: 'Lots closed, by result',
    labelNames: ['result'] as const,
    registers: [this.registry],
  });

  readonly eventsPersisted = new Counter({
    name: 'dg_events_persisted_total',
    help: 'Auction events copied from the Redis stream into PostgreSQL',
    registers: [this.registry],
  });

  readonly deadLetters = new Counter({
    name: 'dg_events_dead_lettered_total',
    help: 'Events set aside after repeated failures',
    registers: [this.registry],
  });

  readonly draining = new Gauge({
    name: 'dg_node_draining',
    help: '1 while this node is shutting down',
    registers: [this.registry],
  });

  constructor(@Inject(ENV) env: Env) {
    this.registry.setDefaultLabels({ node: env.NODE_ID });
    collectDefaultMetrics({ register: this.registry, prefix: 'dg_' });
  }

  // Adds a gauge whose value is read when Prometheus scrapes, such as the event backlog
  gaugeOnScrape(name: string, help: string, read: () => Promise<number> | number): void {
    new Gauge({
      name,
      help,
      registers: [this.registry],
      async collect() {
        this.set(await read());
      },
    });
  }
}
