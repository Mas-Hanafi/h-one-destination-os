export interface TicketDeliveryPayload {
  orderNumber: string;
  guestName: string;
  destinationName: string;
  visitDate: string;
  magicOrderUrl: string;
  qrImageBase64?: string;
  recipientEmail?: string;
  recipientWhatsApp?: string;
}

export interface NotificationAdapter {
  readonly channel: 'EMAIL_SMTP' | 'EMAIL_RESEND' | 'WHATSAPP';
  sendTicketPass(payload: TicketDeliveryPayload): Promise<{ externalMessageId?: string }>;
}

export type WhatsAppProviderType = 'noop' | 'waba' | 'fonnte' | 'wablas';

export interface ThermalPrinterAdapter {
  readonly transport: 'BROWSER_PRINT' | 'WEB_USB' | 'LOCAL_BRIDGE';
  printEscPos(payload: Uint8Array): Promise<void>;
}
