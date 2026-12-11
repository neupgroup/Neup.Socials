import type { ReactNode } from 'react';
import LayoutClient from './layout.client';
import { loadInboxLayout } from './layout.server';

// Combine server account data with the client inbox shell.
export default async function InboxLayout({ children }: Readonly<{ children: ReactNode }>) {
  const layoutData = await loadInboxLayout();

  return <LayoutClient initialAccount={layoutData.account}>{children}</LayoutClient>;
}
