'use client';

import * as React from 'react';
import Link from 'next/link';
import {
    MessageSquare,
    Send,
    Archive,
    Star,
    Trash2,
    Search,
    Hash,
    Bell,
    UserRound,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { NavButton } from '@neup/components/ui/navbutton';
import { Avatar, AvatarFallback } from '@neup/components/ui/avatar';
import { Input } from '@neup/components/ui/input';
import { Badge } from '@neup/components/ui/badge';
import { formatDistanceToNow } from 'date-fns';
import { listConversationsAction } from '@/services/conversations/actions';
import type { ConversationFilter } from '@/services/conversations';
import { listInstagramConversationsAction } from '@/services/conversations/actions';
import identityConfig from '@base/identity.json';
import assetsConfig from '@base/assets.json';
import { HeaderAddSidebarFullScreenV1 } from '@neup/components/layout/header.addSidebar.fullScreen.v1';
import { makeAppPath } from '@neup/core/appconfig';

const inboxNavItems = [
    { href: '/inbox', filter: undefined, icon: MessageSquare, label: 'All Messages' },
    { href: '/inbox?filter=unread', filter: 'unread' as const, icon: Bell, label: 'Unread' },
];

// Filter tags
const filterTags = [
    { href: '/inbox?filter=starred', filter: 'starred' as const, icon: Star, label: 'Starred' },
    { href: '/inbox?filter=sent', filter: 'sent' as const, icon: Send, label: 'Sent' },
    { href: '/inbox?filter=archived', filter: 'archived' as const, icon: Archive, label: 'Archived' },
    { href: '/inbox?filter=trash', filter: 'trash' as const, icon: Trash2, label: 'Trash' },
];

// Channel tags
const channelTags = [
    { href: '/inbox?platform=facebook', platform: 'facebook', icon: Hash, label: 'Facebook', color: 'bg-blue-500' },
    { href: '/inbox?platform=instagram', platform: 'instagram', icon: Hash, label: 'Instagram', color: 'bg-pink-500' },
    { href: '/inbox?platform=whatsapp', platform: 'whatsapp', icon: Hash, label: 'WhatsApp', color: 'bg-green-500' },
    { href: '/inbox?platform=twitter', platform: 'twitter', icon: Hash, label: 'Twitter', color: 'bg-sky-500' },
];

type Conversation = {
    id: string;
    contactName: string;
    contactId: string;
    channelId: string;
    platform: string;
    lastMessage: string;
    lastMessageAt: string | null;
    avatar: string;
    unread: boolean;
    moreDetails?: unknown;
};

type CurrentAccount = {
    displayName: string | null;
    displayImage: string | null;
    neupId: string | null;
} | null;

const getPlatformColor = (platform: string) => {
    const platformLower = platform.toLowerCase();
    if (platformLower === 'whatsapp') return 'bg-green-500';
    if (platformLower === 'instagram') return 'bg-pink-500';
    if (platformLower === 'facebook') return 'bg-blue-500';
    if (platformLower === 'twitter') return 'bg-sky-500';
    if (platformLower === 'linkedin') return 'bg-blue-700';
    return 'bg-gray-500';
};

function ConversationListSkeleton() {
    return (
        <div className="space-y-1 px-1" aria-label="Loading conversations">
            {Array.from({ length: 6 }, (_, index) => (
                <div key={index} className="flex items-start gap-3 rounded-lg px-3 py-2.5">
                    <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-muted" />
                    <div className="min-w-0 flex-1 space-y-2 pt-1">
                        <div className="flex justify-between gap-2">
                            <div className="h-3.5 w-28 animate-pulse rounded bg-muted" />
                            <div className="h-3 w-12 animate-pulse rounded bg-muted/70" />
                        </div>
                        <div className="h-3 w-40 animate-pulse rounded bg-muted/70" />
                    </div>
                </div>
            ))}
        </div>
    );
}

// Sidebar content component for reuse
function InboxSidebarContent({
    pathname,
    conversations,
    loading,
    loadingMore,
    hasMore,
    account,
    platform,
    filter,
    allMessagesCount,
    unreadCount,
    onLoadMore,
}: {
    pathname: string;
    conversations: Conversation[];
    loading: boolean;
    loadingMore: boolean;
    hasMore: boolean;
    account: CurrentAccount;
    platform?: string;
    filter?: ConversationFilter;
    allMessagesCount: number;
    unreadCount: number;
    onLoadMore: () => void;
}) {
    const router = useRouter();
    const scrollRef = React.useRef<HTMLDivElement>(null);

    const handleScroll = () => {
        const element = scrollRef.current;
        if (!element || loading || loadingMore || !hasMore) return;

        const scrollProgress =
            (element.scrollTop + element.clientHeight) / element.scrollHeight;

        if (scrollProgress >= 0.7) onLoadMore();
    };

    return (
        <div className="flex h-full flex-col bg-background">
            <div
                ref={scrollRef}
                onScroll={handleScroll}
                className="flex-1 overflow-y-auto p-3"
            >
                {/* Search Bar */}
                <div className="px-3 pt-2">
                    <div className="relative">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            type="search"
                            placeholder="Search conversations..."
                            className="pl-8 h-9"
                        />
                    </div>
                </div>

                {/* Navigation Items */}
                <section className="space-y-1 pt-4">
                    <p className="px-3 text-xs font-semibold uppercase text-muted-foreground">
                        Messages
                    </p>
                    <div className="space-y-1">
                        {inboxNavItems.map((item) => (
                            <li key={item.href}>
                                <NavButton
                                    type="ghost"
                                    active={
                                        item.filter
                                            ? filter === item.filter
                                            : pathname === item.href
                                    }
                                    variant="tertiary"
                                    className="w-full justify-start rounded-lg px-3 py-2 text-sm transition-[background-color,color,transform] duration-150 hover:!bg-muted hover:!text-foreground active:scale-[0.98] active:!bg-primary/20 active:!text-primary data-[active=true]:!bg-primary/15 data-[active=true]:!font-semibold data-[active=true]:!text-primary"
                                    onClick={() => router.push(item.href)}
                                >
                                    <item.icon className="h-4 w-4" />
                                    <span>{item.label}</span>

                                    {(item.label === 'All Messages' ||
                                        item.filter === 'unread') && (
                                        <Badge
                                            variant="secondary"
                                            className="ml-auto h-5 px-1.5 text-xs"
                                        >
                                            {item.label === 'All Messages'
                                                ? allMessagesCount
                                                : unreadCount}
                                        </Badge>
                                    )}
                                </NavButton>
                            </li>
                        ))}
                    </div>
                </section>

                {/* Filter Tags */}
                <section className="space-y-1 pt-4">
                    <p className="px-3 text-xs font-semibold uppercase text-muted-foreground">
                        Filters
                    </p>
                    <div>
                        <div className="flex flex-wrap gap-1.5 px-2">
                            {filterTags.map((tag) => (
                                <Link key={tag.filter} href={tag.href}>
                                    <Badge
                                        variant={filter === tag.filter ? "default" : "outline"}
                                        className="cursor-pointer hover:bg-accent transition-colors"
                                    >
                                        <tag.icon className="h-3 w-3 mr-1" />
                                        {tag.label}
                                    </Badge>
                                </Link>
                            ))}
                        </div>
                    </div>
                </section>

                {/* Channel Tags */}
                <section className="space-y-1 pt-4">
                    <p className="px-3 text-xs font-semibold uppercase text-muted-foreground">
                        Channels
                    </p>
                    <div>
                        <div className="flex flex-wrap gap-1.5 px-2">
                            {channelTags.map((tag) => (
                                <Link
                                    key={tag.platform}
                                    href={`/inbox?platform=${tag.platform}`}
                                >
                                    <Badge
                                        variant={
                                            platform === tag.platform
                                                ? "default"
                                                : "outline"
                                        }
                                        className="cursor-pointer hover:bg-accent transition-colors"
                                    >
                                        <div
                                            className={`h-2 w-2 rounded-full ${tag.color} mr-1.5`}
                                        />
                                        {tag.label}
                                    </Badge>
                                </Link>
                            ))}
                        </div>
                    </div>
                </section>

                {/* Conversations List */}
                <section className="space-y-1 pt-4">
                    <p className="px-3 text-xs font-semibold uppercase text-muted-foreground">
                        Conversations
                    </p>
                    <div>
                        {loading ? (
                            <ConversationListSkeleton />
                        ) : conversations.length === 0 ? (
                            <div className="px-3 py-4 text-center text-sm text-muted-foreground">
                                No conversations yet
                            </div>
                        ) : (
                            <div className="space-y-1">
                                {conversations.map((conversation) => {
                                    const conversationDetails = conversation.moreDetails as {
                                        platformInfo?: { username?: string };
                                        whatsappProfile?: { username?: string; manualUsername?: string };
                                    } | null | undefined;
                                    const isWhatsApp = conversation.platform.toLowerCase() === 'whatsapp';
                                    const manualWhatsAppUsername = isWhatsApp
                                        ? conversationDetails?.whatsappProfile?.manualUsername?.replace(/^@+/, '')
                                        : undefined;
                                    const profileWhatsAppUsername = isWhatsApp
                                        ? (conversationDetails?.whatsappProfile?.username || conversationDetails?.platformInfo?.username)?.replace(/^@+/, '')
                                        : undefined;
                                    const effectiveWhatsAppUsername = manualWhatsAppUsername || profileWhatsAppUsername;
                                    const whatsappNameFallback = conversation.contactName?.trim() ?? '';
                                    const whatsappAvatarSource = effectiveWhatsAppUsername || (
                                        whatsappNameFallback && !/^(?:WhatsApp User(?:\s+\d+)?|Unknown User|\+?[\d\s().-]+)$/i.test(whatsappNameFallback)
                                            ? whatsappNameFallback
                                            : ''
                                    );
                                    const whatsappAvatarInitial = isWhatsApp
                                        ? whatsappAvatarSource.replace(/^@+/, '').match(/[\p{L}\p{N}]/u)?.[0]?.toLocaleUpperCase()
                                        : undefined;
                                    const displayContactName = manualWhatsAppUsername
                                        ? `@${manualWhatsAppUsername}`
                                        : conversation.contactName;

                                    return (
                                    <Link
                                        key={conversation.id}
                                        href={
                                            platform || filter
                                                ? `/inbox/${conversation.id}?${new URLSearchParams({
                                                      ...(platform ? { platform } : {}),
                                                      ...(filter ? { filter } : {}),
                                                  }).toString()}`
                                                : `/inbox/${conversation.id}`
                                        }
                                        className="block"
                                    >
                                        <div
                                            className={`flex items-start gap-3 rounded-lg px-3 py-2.5 cursor-pointer transition-[background-color,color,transform] duration-150 active:scale-[0.99] active:bg-primary/20 active:text-primary ${
                                                pathname === `/inbox/${conversation.id}`
                                                    ? 'bg-primary/15 font-semibold text-primary'
                                                    : 'hover:bg-muted'
                                            }`}
                                        >
                                            <div className="relative flex-shrink-0">
                                                <Avatar className="h-10 w-10" role="img" aria-label={`${displayContactName} profile photo unavailable`}>
                                                    <AvatarFallback style={{ backgroundColor: 'hsl(var(--muted))', color: 'hsl(var(--muted-foreground))' }}>
                                                        {isWhatsApp
                                                            ? whatsappAvatarInitial || <UserRound className="h-5 w-5" aria-hidden="true" />
                                                            : conversation.avatar}
                                                    </AvatarFallback>
                                                </Avatar>

                                                <div
                                                    className={`absolute -top-1 -right-1 h-4 w-4 rounded-full ${getPlatformColor(
                                                        conversation.platform
                                                    )} border-2 border-background`}
                                                />
                                            </div>

                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center justify-between gap-2 mb-0.5">
                                                    <p className="text-sm font-semibold truncate">
                                                        {displayContactName}
                                                    </p>

                                                    <span className="text-xs text-muted-foreground flex-shrink-0">
                                                        {conversation.lastMessageAt
                                                            ? formatDistanceToNow(
                                                                  new Date(
                                                                      conversation.lastMessageAt
                                                                  ),
                                                                  { addSuffix: true }
                                                              )
                                                            : ''}
                                                    </span>
                                                </div>

                                                <div className="flex items-center justify-between gap-2">
                                                    <p className="text-xs text-muted-foreground truncate">
                                                        {conversation.lastMessage}
                                                    </p>

                                                    {conversation.unread && (
                                                        <div className="h-2 w-2 rounded-full bg-primary flex-shrink-0" />
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </Link>
                                    );
                                })}

                                {loadingMore && (
                                    <div className="px-3 py-3 text-center text-xs text-muted-foreground">
                                        Loading more...
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </section>
            </div>

        </div>
    );
}

// Load and render inbox navigation state around the active inbox page.
function InboxLayoutContent({
    children,
    initialAccount,
}: Readonly<{
    children: React.ReactNode;
    initialAccount: CurrentAccount;
}>) {
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const platform = searchParams.get('platform')?.toLowerCase() || undefined;
    const filter =
        (searchParams.get('filter') as ConversationFilter | null) || undefined;

    const [conversations, setConversations] = React.useState<Conversation[]>([]);
    const [loading, setLoading] = React.useState(true);
    const [loadingMore, setLoadingMore] = React.useState(false);
    const [hasMore, setHasMore] = React.useState(true);
    const [account] = React.useState<CurrentAccount>(initialAccount);
    const [allMessagesCount, setAllMessagesCount] = React.useState(0);
    const [unreadCount, setUnreadCount] = React.useState(0);
    const fetchRequestRef = React.useRef(0);

    const fetchConversations = React.useCallback(async () => {
        const requestId = ++fetchRequestRef.current;

        try {
            const result = await listConversationsAction({
                skip: 0,
                take: 10,
                platform,
                filter,
            });

            if (requestId === fetchRequestRef.current) {
                setConversations(result.items as Conversation[]);
                setHasMore(result.hasMore);
                setAllMessagesCount(result.total);
                setUnreadCount(result.unreadTotal);
            }
        } catch (error) {
            console.error('Error fetching conversations:', error);
        } finally {
            if (requestId === fetchRequestRef.current) {
                setLoading(false);
            }
        }
    }, [platform, filter]);

    const loadMoreConversations = React.useCallback(async () => {
        if (loadingMore || !hasMore) return;

        setLoadingMore(true);

        try {
            const result = await listConversationsAction({
                skip: conversations.length,
                take: 10,
                platform,
                filter,
            });

            setConversations((current) => [
                ...current,
                ...(result.items as Conversation[]),
            ]);

            setHasMore(result.hasMore);
        } catch (error) {
            console.error('Error loading more conversations:', error);
        } finally {
            setLoadingMore(false);
        }
    }, [conversations.length, hasMore, loadingMore, platform, filter]);

    React.useEffect(() => {
        const refreshInbox = () => void fetchConversations();
        window.addEventListener('neup:inbox-refresh', refreshInbox);
        return () => window.removeEventListener('neup:inbox-refresh', refreshInbox);
    }, [fetchConversations]);

    React.useEffect(() => {
        fetchRequestRef.current += 1;
        setConversations([]);
        setHasMore(true);
        setLoading(true);
        setLoadingMore(false);
    }, [platform, filter]);

    React.useEffect(() => {
        // Instagram must sync first so the initial list cannot race the database update.
        if (platform === 'instagram') return;

        void fetchConversations();

        const interval = window.setInterval(() => {
            void fetchConversations();
        }, 10000);

        return () => {
            window.clearInterval(interval);
        };
    }, [platform, filter, fetchConversations]);

    React.useEffect(() => {
        if (platform !== 'instagram') return;

        let active = true;

        const syncInstagramConversations = async () => {
            try {
                await listInstagramConversationsAction();
            } finally {
                // Refresh even when syncing fails, so existing local conversations remain visible.
                if (active) {
                    await fetchConversations();
                }
            }
        };

        void syncInstagramConversations();

        return () => {
            active = false;
        };
    }, [platform, filter, fetchConversations]);

    const brand = (
        <Link href="/home" className="flex min-w-0 items-center gap-2 font-semibold text-foreground" aria-label={`${identityConfig.name} home`}>
            <img src={makeAppPath(assetsConfig.logo.main)} alt="" className="h-9 w-9 shrink-0 object-contain" />
            <span className="truncate">{identityConfig.name}</span>
        </Link>
    );

    return (
        <HeaderAddSidebarFullScreenV1
            brand={brand}
            profileHref="/settings"
            profile={{ displayName: account?.displayName ?? 'My Account', displayImage: account?.displayImage ?? null, neupId: account?.neupId ?? null }}
            navigation={<InboxSidebarContent
                pathname={pathname}
                conversations={conversations}
                loading={loading}
                loadingMore={loadingMore}
                hasMore={hasMore}
                account={account}
                platform={platform}
                filter={filter}
                allMessagesCount={allMessagesCount}
                unreadCount={unreadCount}
                onLoadMore={() => void loadMoreConversations()}
            />}
        >
            {children}
        </HeaderAddSidebarFullScreenV1>
    );
}

export default function LayoutClient(
    props: Readonly<{
        children: React.ReactNode;
        initialAccount: CurrentAccount;
    }>
) {
    return (
        <React.Suspense fallback={null}>
            <InboxLayoutContent {...props} />
        </React.Suspense>
    );
}
