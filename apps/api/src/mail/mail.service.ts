import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

const RETRY_DELAYS_MS = [1_000, 10_000];

@Injectable()
export class MailService implements OnApplicationShutdown {
  private readonly logger = new Logger(MailService.name);
  private readonly transport: Transporter;
  private readonly from: string;
  private readonly sending = new Set<Promise<void>>();

  constructor(@Inject(ENV) env: Env) {
    this.from = env.MAIL_FROM;
    this.transport = createTransport(env.SMTP_URL, {
      requireTLS: env.NODE_ENV === 'production',
      connectionTimeout: 10_000,
      socketTimeout: 20_000,
      disableFileAccess: true,
      disableUrlAccess: true,
    } as object);
  }

  /**
   * Sends in the background. Waiting for it would make a response slower exactly when an
   * address is known, which tells the caller that it is.
   */
  send(mail: Mail): void {
    const job = this.deliver(mail).finally(() => this.sending.delete(job));
    this.sending.add(job);
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all(this.sending);
    this.transport.close();
  }

  private async deliver(mail: Mail): Promise<void> {
    for (const delay of [...RETRY_DELAYS_MS, null]) {
      try {
        await this.transport.sendMail({ from: this.from, ...mail });
        return;
      } catch (error) {
        // The subject says which mail. The address and the code stay out of the log.
        this.logger.error(`Could not send "${mail.subject}": ${describe(error)}`);
        if (delay !== null) await sleep(delay);
      }
    }
  }
}

/** The kind of failure only: SMTP servers quote the recipient in their messages. */
function describe(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown error';
  const code = 'code' in error ? String(error.code) : error.name;
  const response = 'responseCode' in error ? ` ${String(error.responseCode)}` : '';
  return code + response;
}
