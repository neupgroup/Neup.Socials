import { Suspense } from 'react';
import InboxPageClient from './page.client';

export default function InboxPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
      <InboxPageClient />
    </Suspense>
  );
}
