import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import {
  EmailSmtpAdapter,
  createWhatsAppAdapter,
  type NotificationAdapter,
  type TicketDeliveryPayload,
  type WhatsAppProviderType,
} from '@hone/integrations';
import { CapacityService } from '../capacity/capacity.service.ts';

/**
 * Background Worker Service (BullMQ + Redis when REDIS_URL is set,
 * or graceful in-process timer/dispatcher when running locally without Redis).
 *
 * Manages:
 * 1. `hold-expiry`: 1-minute sweep releasing expired capacity holds.
 * 2. `ticket-delivery`: Async Email SMTP + pluggable WhatsApp delivery with retries.
 */
@Injectable()
export class WorkersService implements OnModuleInit, OnModuleDestroy {
  private holdQueue: Queue | null = null;
  private holdWorker: Worker | null = null;
  private deliveryQueue: Queue | null = null;
  private deliveryWorker: Worker | null = null;
  private localHoldTimer: NodeJS.Timeout | null = null;

  private readonly emailAdapter: EmailSmtpAdapter | null;
  private readonly whatsappAdapter: NotificationAdapter;

  constructor(private readonly capacityService: CapacityService) {
    this.emailAdapter = process.env.SMTP_HOST
      ? new EmailSmtpAdapter({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT ?? 1025),
          user: process.env.SMTP_USER || undefined,
          pass: process.env.SMTP_PASS || undefined,
          from: process.env.SMTP_FROM ?? 'H One Destination OS <tickets@localhost>',
        })
      : null;

    this.whatsappAdapter = createWhatsAppAdapter({
      provider: (process.env.WHATSAPP_PROVIDER as WhatsAppProviderType) ?? 'noop',
      apiUrl: process.env.WHATSAPP_API_URL || undefined,
      apiToken: process.env.WHATSAPP_API_TOKEN || undefined,
      wabaPhoneNumberId: process.env.WABA_PHONE_NUMBER_ID || undefined,
    });
  }

  async onModuleInit(): Promise<void> {
    const redisUrl = process.env.REDIS_URL;
    if (redisUrl && process.env.ENABLE_BULLMQ === 'true') {
      const parsed = new URL(redisUrl);
      const connection = {
        host: parsed.hostname,
        port: Number(parsed.port || 6379),
        password: parsed.password || undefined,
      };

      this.holdQueue = new Queue('hone-hold-expiry', { connection });
      this.holdWorker = new Worker(
        'hone-hold-expiry',
        async () => {
          this.capacityService.releaseExpiredHolds();
        },
        { connection },
      );

      await this.holdQueue.add(
        'release-expired-holds',
        {},
        { repeat: { every: 60_000 }, jobId: 'hold-expiry-1m' },
      );

      this.deliveryQueue = new Queue('hone-ticket-delivery', { connection });
      this.deliveryWorker = new Worker<TicketDeliveryPayload>(
        'hone-ticket-delivery',
        async (job) => {
          await this.deliverTicketNow(job.data);
        },
        { connection },
      );
      return;
    }

    // Lightweight local fallback sweep (unref so Node tests exit cleanly!)
    this.localHoldTimer = setInterval(() => {
      this.capacityService.releaseExpiredHolds();
    }, 60_000);
    this.localHoldTimer.unref();
  }

  async enqueueTicketDelivery(payload: TicketDeliveryPayload): Promise<void> {
    if (this.deliveryQueue) {
      await this.deliveryQueue.add('deliver-ticket', payload, {
        attempts: 5,
        backoff: { type: 'exponential', delay: 3000 },
      });
      return;
    }
    await this.deliverTicketNow(payload);
  }

  private async deliverTicketNow(payload: TicketDeliveryPayload): Promise<void> {
    if (this.emailAdapter && payload.recipientEmail) {
      await this.emailAdapter.sendTicketPass(payload).catch(() => {});
    }
    if (payload.recipientWhatsApp) {
      await this.whatsappAdapter.sendTicketPass(payload).catch(() => {});
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.localHoldTimer) clearInterval(this.localHoldTimer);
    await Promise.all([
      this.holdWorker?.close(),
      this.holdQueue?.close(),
      this.deliveryWorker?.close(),
      this.deliveryQueue?.close(),
    ]);
  }
}
