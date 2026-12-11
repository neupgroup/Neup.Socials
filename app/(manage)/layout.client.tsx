'use client';

import * as React from 'react';
import Link from 'next/link';
import { Calendar, Inbox, LayoutGrid, Settings, Users, PlusSquare, FileText, Upload, ArrowRightLeft, Boxes, Activity } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { HeaderAddSidebarFullScreenV1 } from '@neup/components/layout/header.addSidebar.fullScreen.v1';
import { cn } from '@neup/core/utils';
import applicationConfig from '@base/application.json';

const navItems = [
  { href: '/home', icon: LayoutGrid, label: 'Dashboard' }, { href: '/analytics', icon: LayoutGrid, label: 'Analytics' },
  { href: '/schedule', icon: Calendar, label: 'Schedule' }, { href: '/feed', icon: PlusSquare, label: 'Feed' },
  { href: '/content', icon: FileText, label: 'Content' }, { href: '/interactions', icon: Activity, label: 'Interactions' }, { href: '/inbox', icon: Inbox, label: 'Inbox' },
  { href: '/uploads', icon: Upload, label: 'Uploads' }, { href: '/accounts', icon: Users, label: 'Accounts' },
  { href: '/space', icon: Boxes, label: 'Spaces' }, { href: '/switch', icon: ArrowRightLeft, label: 'Switch' },
  { href: '/settings', icon: Settings, label: 'Settings' },
];

type AccountSnapshot = { displayName: string | null; displayImage: string | null; neupId: string | null } | null;

// Strip the configured deployment prefix before matching navigation routes.
function getApplicationPathname(pathname: string) {
  const basePath = applicationConfig.basepath.replace(/\/$/, '');
  if (!basePath || basePath === '/') return pathname;
  if (pathname === basePath) return '/';
  return pathname.startsWith(`${basePath}/`) ? pathname.slice(basePath.length) : pathname;
}

// Render the app navigation using the shared fullscreen header and sidebar layout.
function AppNavigation({ pathname, neupId }: { pathname: string; neupId: string }) {
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const renderNavLink = (item: typeof navItems[number]) => <Link key={item.href} href={item.href} aria-current={isActive(item.href) ? 'page' : undefined} className={cn('flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-[background-color,color,transform] duration-150 hover:bg-muted active:scale-[0.98] active:bg-primary/20 active:text-primary', isActive(item.href) && 'bg-primary/15 font-semibold text-primary')}><item.icon className="h-4 w-4 shrink-0" strokeWidth={1.8} /><span>{item.label}</span></Link>;
  const sectionHeadingClass = 'px-3 pt-4 text-xs font-semibold uppercase text-muted-foreground';

  return <nav className="space-y-1 py-4" aria-label="Primary navigation">
    <p className={sectionHeadingClass}>{neupId}</p>
    {navItems.slice(0, 1).map(renderNavLink)}
    <p className={sectionHeadingClass}>Root</p>
    {navItems.slice(1, 10).map(renderNavLink)}
    <p className={sectionHeadingClass}>Account</p>
    {navItems.slice(10).map(renderNavLink)}
  </nav>;
}

// Keep route access checks and app identity in the management shell.
export default function LayoutClient({ children, appName, appImage, account }: { children: React.ReactNode; appName: string; appImage: string; account: AccountSnapshot }) {
  const currentPathname = usePathname() ?? '/';
  const pathname = getApplicationPathname(currentPathname);
  const neupId = account?.neupId?.trim().replace(/^@/, '') ?? '';
  const brand = <Link href="/home" className="flex min-w-0 items-center gap-2 font-semibold text-foreground" aria-label={`${appName} home`}><img src={appImage} alt="" className="h-9 w-9 shrink-0 object-contain" /><span className="truncate">{appName}</span></Link>;

  return <HeaderAddSidebarFullScreenV1
    brand={brand}
    profileHref="/settings"
    profile={{ displayName: account?.displayName ?? 'My Account', displayImage: account?.displayImage ?? null, neupId: account?.neupId ?? null }}
    navigation={<AppNavigation pathname={pathname} neupId={neupId} />}
  >{children}</HeaderAddSidebarFullScreenV1>;
}
