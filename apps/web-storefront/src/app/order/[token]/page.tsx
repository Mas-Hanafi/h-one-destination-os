import { OrderPassClient } from './order-pass-client';

export default async function GuestOrderPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <OrderPassClient token={decodeURIComponent(token)} />;
}
