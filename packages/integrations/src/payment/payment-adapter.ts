export type PaymentProviderCode = 'DOKU';

export interface CheckoutLineItemInput {
  name: string;
  priceMinor: number;
  quantity: number;
}

export interface CreateCheckoutInput {
  invoiceNumber: string;
  amountMinor: number;
  currencyCode: 'IDR';
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  callbackReturnUrl: string;
  expiryMinutes: number;
  lineItems?: CheckoutLineItemInput[];
  paymentMethodTypes?: string[];
}

export interface CheckoutSessionResult {
  provider: PaymentProviderCode;
  providerInvoiceId: string;
  checkoutUrl: string;
  expiresAtIso: string;
}

export interface CreateDynamicQrisInput {
  invoiceNumber: string;
  amountMinor: number;
  expiryMinutes: number;
}

export interface DynamicQrisResult {
  provider: PaymentProviderCode;
  providerInvoiceId: string;
  qrisPayload: string;
  expiresAtIso: string;
}

export interface VerifiedWebhookEvent {
  provider: PaymentProviderCode;
  providerInvoiceId: string;
  providerReferenceId: string;
  status: 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED';
  amountMinor: number;
  paidAtIso?: string;
}

export interface PaymentProviderAdapter {
  readonly provider: PaymentProviderCode;
  createCheckoutSession(input: CreateCheckoutInput): Promise<CheckoutSessionResult>;
  createDynamicQris(input: CreateDynamicQrisInput): Promise<DynamicQrisResult>;
  verifyWebhook(
    headers: Record<string, string | undefined>,
    rawBody: string,
    requestTargetPath: string,
  ): boolean;
}
