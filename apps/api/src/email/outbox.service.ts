import { Inject, Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import type { Executor } from '../database/database.service.js';
import { emailOutbox } from '../database/schema.js';
import type { EmailContent } from './templates.js';

@Injectable()
export class OutboxService {
  // Wakes the worker after a commit instead of waiting for the next poll
  readonly enqueued = new Subject<void>();
  readonly enabled: boolean;

  constructor(@Inject(ENV) env: Env) {
    this.enabled = env.EMAIL_TRANSPORT !== 'off';
  }

  // Transactional outbox: the email is stored in the same transaction as the change that
  // caused it, so a rollback never sends mail and a crash after commit never loses it
  async enqueue(executor: Executor, recipient: string, content: EmailContent): Promise<void> {
    if (!this.enabled) return;
    await executor.insert(emailOutbox).values({
      recipient,
      subject: content.subject,
      bodyText: content.text,
      bodyHtml: content.html,
    });
  }

  notify(): void {
    this.enqueued.next();
  }
}
