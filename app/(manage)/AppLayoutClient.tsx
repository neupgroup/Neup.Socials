'use client';

import * as React from 'react';
import Link from 'next/link';
import { Calendar, Inbox, LayoutGrid, Settings, Users, PlusSquare, FileText, Upload, ArrowRightLeft, Boxes, Activity } from 'lucide-react';
import { usePathname, notFound } from 'next/navigation';
import { Userbar } from '@neup/components/elements/userbar';
import { cn } from '@neup/core/utils';

const navItems = [
  { href: '/home', icon: LayoutGrid, label: 'Dashboard' }, { href: '/analytics', icon: LayoutGrid, label: 'Analytics' },
  { href: '/schedule', icon: Calendar, label: 'Schedule' }, { href: '/feed', icon: PlusSquare, label: 'Feed' },
  { href: '/content', icon: FileText, label: 'Content' }, { href: '/interactions', icon: Activity, label: 'Interactions' }, { href: '/inbox', icon: Inbox, label: 'Inbox' },
  { href: '/uploads', icon: Upload, label: 'Uploads' }, { href: '/accounts', icon: Users, label: 'Accounts' },
  { href: '/space', icon: Boxes, label: 'Spaces' }, { href: '/switch', icon: ArrowRightLeft, label: 'Switch' },
  { href: '/settings', icon: Settings, label: 'Settings' },
];

const additionalAllowedPaths = ['/manage/accounts'];

type AccountSnapshot = { displayName: string | null; displayImage: string | null; neupId: string | null } | null;

export default function AppLayoutClient({ children, appName, appImage, account }: { children: React.ReactNode; appName: string; appImage: string; account: AccountSnapshot }) {
  const pathname = usePathname();
  if (!navItems.some((item) => pathname.startsWith(item.href)) && !additionalAllowedPaths.some((path) => pathname.startsWith(path))) notFound();
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const renderNavLink = (item: typeof navItems[number]) => <Link key={item.href} href={item.href} className={cn('flex h-11 items-center gap-3 rounded-lg px-4 text-[13px] font-medium transition-colors', isActive(item.href) ? 'bg-primary/10 font-semibold text-primary' : 'text-foreground/80 hover:bg-secondary')}><item.icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} /><span>{item.label}</span></Link>;
  const displayName = account?.displayName ?? '';
  const neupId = account?.neupId ?? '';

  return <div className="min-h-screen bg-background text-foreground">
    <header className="fixed inset-x-0 top-0 z-10 h-[70px] bg-background shadow-configured"><div className="mx-auto flex h-full w-full max-w-[1440px] items-center justify-between px-6 lg:px-8"><Link href="/home" className="flex items-center gap-2.5" aria-label={`${appName} home`}><img src={appImage} alt={appName} className="max-h-8 max-w-[180px] object-contain" /><span className="text-[19px] font-bold tracking-[-0.04em] text-primary">{appName}</span></Link><Userbar displayName={displayName} displayImage={account?.displayImage} neupid={neupId} /></div></header>
    <main className="mx-auto grid min-h-[calc(100vh-70px)] w-full max-w-[1440px] grid-cols-1 pt-[70px] lg:grid-cols-[345px_minmax(0,1fr)]"><aside className="hidden lg:block"><nav className="fixed bottom-0 left-[max(0px,calc((100vw-1440px)/2))] top-[70px] z-[5] w-[345px] overflow-y-auto overscroll-contain border-r border-border bg-background px-5 py-7" aria-label="Primary navigation"><p className="mb-5 px-4 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{neupId}</p><div className="space-y-1">{navItems.slice(0, 1).map(renderNavLink)}<p className="mb-2 mt-8 px-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Root</p>{navItems.slice(1, 10).map(renderNavLink)}<p className="mb-2 mt-8 px-4 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Account</p>{navItems.slice(10).map(renderNavLink)}</div></nav></aside><section className="min-w-0 px-6 py-8 lg:px-9 lg:py-9">{children}</section></main>
  </div>;
}
