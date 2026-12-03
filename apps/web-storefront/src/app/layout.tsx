import type { ReactNode } from 'react';
import '@hone/ui/neumorphism.css';

export const metadata = {
  title: 'H One Destination OS — Online Ticket Storefront',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
