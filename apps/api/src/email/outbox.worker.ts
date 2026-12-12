import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Subscription } from 'rxjs';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { DatabaseService } from '../database/database.service.js';
import { emailOutbox } from '../database/schema.js';
import { OutboxService } from './outbox.service.js';
import { EmailTransport } from './transport.js';

const BATCH_SIZE = 10;
const LEASE_SECONDS = 60;
const MAX_ATTEMPTS = 8;

type ClaimedEmail = {
  id: number;
  recipient: string;
  subject: string;
  body_text: string;
  body_html: string;
  attempts: number;
};

@Injectable()
export class OutboxWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxWorker.name);
  private timer: NodeJS.Timeout | undefined;
  private subscription: Subscription | undefined;
  private running: Promise<void> | undefined;
  private rerun = false;
  private stopped = false;

  constructor(
    private readonly database: DatabaseService,
    private readonly outbox: OutboxService,
    private readonly transport: EmailTransport,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    // With email off nothing is ever queued, so the table is not polled
    if (!this.outbox.enabled) return;
    this.subscription = this.outbox.enqueued.subscribe(() => this.trigger());
    this.timer = setInterval(() => this.trigger(), this.env.EMAIL_POLL_INTERVAL_MS);
    this.timer.unref();
    this.trigger();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    this.subscription?.unsubscribe();
    clearInterval(this.timer);
    await this.running;
    await this.transport.close();
  }

  // One drain at a time per process; a trigger during a drain schedules one more pass
  private trigger(): void {
    if (this.stopped) return;
    if (this.running) {
      this.rerun = true;
      return;
    }
    this.running = this.drain().finally(() => {
      this.running = undefined;
      if (this.rerun && !this.stopped) {
        this.rerun = false;
        this.trigger();
      }
    });
  }

  private async drain(): Promise<void> {
    try {
      let claimed: ClaimedEmail[];
      do {
        claimed = await this.claim();
        for (const email of claimed) await this.deliver(email);
      } while (claimed.length === BATCH_SIZE && !this.stopped);
    } catch (error) {
      this.logger.warn(`Email outbox unavailable: ${(error as Error).message}`);
    }
  }

  // SKIP LOCKED lets any number of workers share the queue without sending a message twice;
  // the lease returns a message to the queue if its worker dies mid-send
  private async claim(): Promise<ClaimedEmail[]> {
    const { rows } = await this.database.db.execute<ClaimedEmail>(sql`
      UPDATE email_outbox SET status = 'sending', locked_until = now() + make_interval(secs => ${LEASE_SECONDS})
      WHERE id IN (
        SELECT id FROM email_outbox
        WHERE available_at <= now()
          AND (status = 'pending' OR (status = 'sending' AND locked_until < now()))
        ORDER BY available_at
        LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, recipient, subject, body_text, body_html, attempts
    `);
    return rows;
  }

  private async deliver(email: ClaimedEmail): Promise<void> {
    try {
      await this.transport.send({
        to: email.recipient,
        subject: email.subject,
        text: email.body_text,
        html: email.body_html,
      });
      // Bodies contain single-use links, so they are dropped once delivered
      await this.database.db
        .update(emailOutbox)
        .set({
          status: 'sent',
          sentAt: new Date(),
          bodyText: null,
          bodyHtml: null,
          lockedUntil: null,
        })
        .where(eq(emailOutbox.id, email.id));
    } catch (error) {
      const attempts = email.attempts + 1;
      const failed = attempts >= MAX_ATTEMPTS;
      const backoffSeconds = Math.min(2 ** attempts * 15, 3600);
      this.logger.warn(`Email ${email.id} attempt ${attempts} failed: ${(error as Error).message}`);
      await this.database.db
        .update(emailOutbox)
        .set({
          status: failed ? 'failed' : 'pending',
          attempts,
          lastError: (error as Error).message.slice(0, 500),
          lockedUntil: null,
          availableAt: sql`now() + make_interval(secs => ${backoffSeconds})`,
          ...(failed && { bodyText: null, bodyHtml: null }),
        })
        .where(eq(emailOutbox.id, email.id));
    }
  }
}
