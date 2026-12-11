import type { ReactNode } from 'react';
import LayoutClient from './layout.client';
import { loadManagementLayout } from './layout.server';

// Combine the server-loaded account data with the client navigation shell.
export default async function ManageLayout({ children }: Readonly<{ children: ReactNode }>) {
  const layoutData = await loadManagementLayout();

  return <LayoutClient {...layoutData}>{children}</LayoutClient>;
}
