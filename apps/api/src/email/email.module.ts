import { Global, Module } from '@nestjs/common';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { OutboxService } from './outbox.service.js';
import { OutboxWorker } from './outbox.worker.js';
import { EmailTransport } from './transport.js';
import { LogTransport, MemoryTransport, OffTransport, SmtpTransport } from './transports.js';

@Global()
@Module({
  providers: [
    OutboxService,
    OutboxWorker,
    {
      provide: EmailTransport,
      inject: [ENV],
      useFactory: (env: Env): EmailTransport => {
        if (env.EMAIL_TRANSPORT === 'smtp') return new SmtpTransport(env.SMTP_URL!, env.EMAIL_FROM);
        if (env.EMAIL_TRANSPORT === 'memory') return new MemoryTransport();
        if (env.EMAIL_TRANSPORT === 'off') return new OffTransport();
        return new LogTransport();
      },
    },
  ],
  exports: [OutboxService, EmailTransport],
})
export class EmailModule {}
