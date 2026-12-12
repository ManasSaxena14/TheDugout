import { Logger } from '@nestjs/common';
import type { Transporter } from 'nodemailer';
import { EmailTransport, type OutgoingEmail } from './transport.js';

// Development: prints the message so links can be followed without a mail server
export class LogTransport extends EmailTransport {
  private readonly logger = new Logger('Email');

  send(email: OutgoingEmail): Promise<void> {
    this.logger.log(`To: ${email.to}\nSubject: ${email.subject}\n\n${email.text}`);
    return Promise.resolve();
  }
}

// Tests: keeps messages in memory to read the links they contain
export class MemoryTransport extends EmailTransport {
  readonly sent: OutgoingEmail[] = [];

  send(email: OutgoingEmail): Promise<void> {
    this.sent.push(email);
    return Promise.resolve();
  }
}

// Production without a mail server: nothing is queued, so this is never asked to send
export class OffTransport extends EmailTransport {
  send(): Promise<void> {
    return Promise.resolve();
  }
}

export class SmtpTransport extends EmailTransport {
  private transporter: Promise<Transporter> | undefined;

  constructor(
    private readonly url: string,
    private readonly from: string,
  ) {
    super();
  }

  // The mail library is large and most starts never send a message, so it loads on first use
  private connect(): Promise<Transporter> {
    this.transporter ??= import('nodemailer').then(({ default: nodemailer }) =>
      nodemailer.createTransport(this.url),
    );
    return this.transporter;
  }

  async send(email: OutgoingEmail): Promise<void> {
    await (await this.connect()).sendMail({ from: this.from, ...email });
  }

  override async close(): Promise<void> {
    if (this.transporter) (await this.transporter).close();
  }
}
