'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Plus, RefreshCw } from 'lucide-react';
import { listScheduledPostCollectionsAction } from '@/services/posts/actions';
import { Button } from '@neup/components/ui/button';
import { Card, CardContent } from '@neup/components/ui/card';
import { Badge } from '@neup/components/ui/badge';
import { cn } from '@neup/core/utils';

type ScheduledPosts = Awaited<ReturnType<typeof listScheduledPostCollectionsAction>>;
type ScheduledPost = ScheduledPosts[number];

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Return a compact platform color for calendar markers and agenda labels.
function getPlatformColor(platform: string) {
  switch (platform.toLowerCase()) {
    case 'twitter': return 'bg-sky-500';
    case 'facebook': return 'bg-blue-600';
    case 'instagram': return 'bg-pink-500';
    case 'linkedin': return 'bg-blue-700';
    case 'whatsapp': return 'bg-emerald-500';
    default: return 'bg-muted-foreground';
  }
}

// Return the borderless grouped-card corner radius for an agenda item.
function getAgendaCardCorners(index: number, count: number) {
  if (count === 1) return 'rounded-[24px]';
  if (index === 0) return 'rounded-t-[24px] rounded-b-[6px]';
  if (index === count - 1) return 'rounded-t-[6px] rounded-b-[24px]';
  return 'rounded-[6px]';
}

// Render a matching placeholder while the calendar data is loading.
function SchedulePageSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading schedule" role="status">
      <div className="space-y-2"><div className="h-8 w-56 animate-pulse rounded-lg bg-muted" /><div className="h-4 w-80 max-w-full animate-pulse rounded bg-muted" /></div>
      <div className="grid gap-3 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => <div key={index} className="h-24 animate-pulse rounded-[24px] bg-card" />)}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-h-[600px] animate-pulse rounded-[24px] bg-card" />
        <div className="min-h-[360px] animate-pulse rounded-[24px] bg-card" />
      </div>
    </div>
  );
}

// Render a scheduled post as an agenda card with platform and time details.
function ScheduledPostCard({ post, index, count }: { post: ScheduledPost; index: number; count: number }) {
  return (
    <Link
      href={`/feed/collection/${post.id}`}
      className={cn(
        'block bg-card p-4 text-card-foreground transition-[border-radius,background-color] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
        getAgendaCardCorners(index, count),
        index > 0 && 'mt-1',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', getPlatformColor(post.platforms[0] ?? ''))} />
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {post.platforms.map((platform) => (
              <Badge key={platform} variant="secondary" className="h-5 px-2 text-[11px]">{platform}</Badge>
            ))}
          </div>
        </div>
        <time dateTime={post.scheduledAt} className="flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
          <Clock3 className="h-3.5 w-3.5" />{format(new Date(post.scheduledAt), 'p')}
        </time>
      </div>
      <p className="mt-3 line-clamp-3 whitespace-pre-wrap text-sm leading-6">{post.content || 'Untitled post'}</p>
      <span className="mt-3 inline-flex text-xs font-medium text-primary">View scheduled post <span aria-hidden="true" className="ml-1">→</span></span>
    </Link>
  );
}

export default function SchedulePage() {
  const [currentDate, setCurrentDate] = React.useState(() => new Date());
  const [selectedDate, setSelectedDate] = React.useState(() => new Date());
  const [scheduledPosts, setScheduledPosts] = React.useState<ScheduledPosts>([]);
  const [loadState, setLoadState] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const loadRequestId = React.useRef(0);

  const monthStart = startOfMonth(currentDate);
  const rangeStartDate = startOfWeek(monthStart);
  const rangeEndDate = endOfWeek(endOfMonth(currentDate));
  const calendarDays = eachDayOfInterval({ start: rangeStartDate, end: rangeEndDate });
  const rangeStart = rangeStartDate.toISOString();
  const rangeEnd = addDays(rangeEndDate, 1).toISOString();

  // Fetch scheduled posts for the visible month.
  const loadScheduledPosts = React.useCallback(async () => {
    const requestId = ++loadRequestId.current;
    setLoadState('loading');
    try {
      const posts = await listScheduledPostCollectionsAction(rangeStart, rangeEnd);
      if (requestId !== loadRequestId.current) return;
      setScheduledPosts(posts);
      setLoadState('ready');
    } catch (error) {
      if (requestId !== loadRequestId.current) return;
      console.error('Failed to load scheduled posts', error);
      setLoadState('error');
    }
  }, [rangeStart, rangeEnd]);

  React.useEffect(() => {
    void loadScheduledPosts();
  }, [loadScheduledPosts]);

  // Return the scheduled posts that belong to one calendar day.
  const getPostsForDate = (date: Date) => scheduledPosts.filter((post) => isSameDay(new Date(post.scheduledAt), date));
  const selectedDatePosts = getPostsForDate(selectedDate);
  const currentMonthPosts = scheduledPosts.filter((post) => isSameMonth(new Date(post.scheduledAt), currentDate));
  const uniquePlatforms = new Set(currentMonthPosts.flatMap((post) => post.platforms.map((platform) => platform.toLowerCase()))).size;
  const scheduledDays = new Set(currentMonthPosts.map((post) => format(new Date(post.scheduledAt), 'yyyy-MM-dd'))).size;

  // Navigate to another month and keep the selected day in sync.
  const changeMonth = (offset: number) => {
    const nextMonth = addMonths(monthStart, offset);
    setCurrentDate(nextMonth);
    setSelectedDate(nextMonth);
  };

  // Move the calendar back to the current month and select today.
  const selectToday = () => {
    const today = new Date();
    setCurrentDate(today);
    setSelectedDate(today);
  };

  // Select a date and change months when an adjacent-month day is clicked.
  const selectCalendarDate = (date: Date) => {
    setSelectedDate(date);
    if (!isSameMonth(date, currentDate)) setCurrentDate(date);
  };

  if (loadState === 'loading' && scheduledPosts.length === 0) return <SchedulePageSkeleton />;

  return (
    <div className="space-y-6">
      <header>
        <div>
          <p className="text-sm font-semibold text-primary">Publishing</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">Schedule</h1>
          <p className="mt-1 text-sm text-muted-foreground">Plan your posts and see what’s going out next.</p>
        </div>
      </header>

      <Link href="/feed/create" className="group block rounded-[24px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Card className="rounded-[24px] border-0 bg-card shadow-none transition-colors hover:bg-muted/40">
          <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-center gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Plus className="h-5 w-5" /></div>
              <div><h2 className="font-semibold">Schedule a post</h2><p className="mt-1 text-sm text-muted-foreground">Create content and choose when it goes live.</p></div>
            </div>
            <Button tabIndex={-1}>Create scheduled post</Button>
          </CardContent>
        </Card>
      </Link>

      <section className="grid gap-3 sm:grid-cols-3" aria-label="Schedule summary">
        <Card className="rounded-[24px] border-0 bg-card shadow-none"><CardContent className="p-4"><p className="text-sm text-muted-foreground">Scheduled this month</p><p className="mt-2 text-3xl font-semibold tracking-tight">{currentMonthPosts.length}</p></CardContent></Card>
        <Card className="rounded-[24px] border-0 bg-card shadow-none"><CardContent className="p-4"><p className="text-sm text-muted-foreground">Active platforms</p><p className="mt-2 text-3xl font-semibold tracking-tight">{uniquePlatforms}</p></CardContent></Card>
        <Card className="rounded-[24px] border-0 bg-card shadow-none"><CardContent className="flex items-end justify-between p-4"><div><p className="text-sm text-muted-foreground">Days with posts</p><p className="mt-2 text-3xl font-semibold tracking-tight">{scheduledDays}</p></div><CalendarDays className="mb-1 h-5 w-5 text-muted-foreground" /></CardContent></Card>
      </section>

      {loadState === 'error' ? (
        <div role="alert" className="flex flex-col gap-3 rounded-[24px] bg-destructive/10 p-4 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
          <span>Couldn’t load scheduled posts for this month.</span>
          <Button type="outlined" variant="tertiary" size="sm" onClick={() => void loadScheduledPosts()}><RefreshCw className="mr-2 h-4 w-4" />Try again</Button>
        </div>
      ) : null}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-label="Monthly calendar" className="min-w-0 rounded-[24px] bg-card p-4 sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-xl font-semibold tracking-tight">{format(currentDate, 'MMMM yyyy')}</h2><p className="mt-1 text-sm text-muted-foreground">Select a day to see its scheduled posts.</p></div>
            <div className="flex items-center gap-2">
              <Button type="outlined" variant="tertiary" size="sm" onClick={selectToday}>Today</Button>
              <div className="flex items-center rounded-xl bg-muted/60 p-1">
                <Button type="ghost" variant="tertiary" size="icon" aria-label="Previous month" className="h-9 w-9 rounded-lg" onClick={() => changeMonth(-1)}><ChevronLeft className="h-4 w-4" /></Button>
                <Button type="ghost" variant="tertiary" size="icon" aria-label="Next month" className="h-9 w-9 rounded-lg" onClick={() => changeMonth(1)}><ChevronRight className="h-4 w-4" /></Button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-border/70 pb-2">
            {weekdays.map((weekday) => <div key={weekday} className="py-2 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">{weekday}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-px overflow-hidden rounded-b-2xl bg-border/60">
            {calendarDays.map((day) => {
              const dayPosts = getPostsForDate(day);
              const selected = isSameDay(day, selectedDate);
              const today = isToday(day);
              const currentMonthDay = isSameMonth(day, currentDate);

              return (
                <button
                  key={format(day, 'yyyy-MM-dd')}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`${format(day, 'EEEE, MMMM d')}${dayPosts.length ? `, ${dayPosts.length} scheduled posts` : ''}`}
                  onClick={() => selectCalendarDate(day)}
                  className={cn(
                    'group flex min-h-[76px] flex-col items-stretch bg-card p-1.5 text-left transition-colors sm:min-h-[112px] sm:p-2.5',
                    'hover:bg-muted/50 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                    !currentMonthDay && 'bg-muted/20 text-muted-foreground/60',
                    selected && 'bg-primary/5 ring-1 ring-inset ring-primary/50',
                  )}
                >
                  <span className={cn('flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium sm:text-sm', today && 'bg-primary text-primary-foreground', selected && !today && 'bg-primary/15 font-semibold text-primary', !currentMonthDay && 'opacity-60')}>
                    {format(day, 'd')}
                  </span>
                  <div className="mt-1 flex min-h-2 flex-wrap items-center gap-1">
                    {dayPosts.slice(0, 3).map((post) => <span key={post.id} aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full sm:h-2 sm:w-2', getPlatformColor(post.platforms[0] ?? ''))} />)}
                    {dayPosts.length > 3 ? <span className="text-[10px] font-medium text-muted-foreground">+{dayPosts.length - 3}</span> : null}
                  </div>
                  <div className="mt-1 hidden space-y-1 sm:block">
                    {dayPosts.slice(0, 2).map((post) => <span key={post.id} className="block truncate rounded-md bg-muted/70 px-1.5 py-0.5 text-[10px] leading-4 text-muted-foreground">{post.content || post.platforms[0] || 'Scheduled post'}</span>)}
                    {dayPosts.length > 2 ? <span className="block px-1 text-[10px] text-muted-foreground">+{dayPosts.length - 2} more</span> : null}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-border/60 pt-4">
            {['Facebook', 'Instagram', 'LinkedIn', 'Twitter', 'WhatsApp'].map((platform) => (
              <span key={platform} className="inline-flex items-center gap-2 text-xs text-muted-foreground"><span className={cn('h-2 w-2 rounded-full', getPlatformColor(platform))} />{platform}</span>
            ))}
          </div>
        </section>

        <aside className="rounded-[24px] bg-card p-4 sm:p-5" aria-label="Selected day agenda">
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-sm font-medium text-muted-foreground">Daily agenda</p><h2 className="mt-1 text-xl font-semibold">{format(selectedDate, 'EEEE, MMM d')}</h2></div>
            <Badge variant="secondary">{selectedDatePosts.length} {selectedDatePosts.length === 1 ? 'post' : 'posts'}</Badge>
          </div>
          <div className="mt-5">
            {loadState === 'loading' ? (
              <div className="space-y-2" aria-label="Loading daily agenda">{Array.from({ length: 2 }, (_, index) => <div key={index} className="h-28 animate-pulse rounded-[24px] bg-muted/70" />)}</div>
            ) : loadState === 'error' ? (
              <p className="rounded-2xl bg-muted/50 p-4 text-sm text-muted-foreground">Daily agenda is unavailable until the calendar reloads.</p>
            ) : selectedDatePosts.length === 0 ? (
              <div className="rounded-2xl bg-muted/40 px-5 py-8 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-background text-muted-foreground"><CalendarDays className="h-5 w-5" /></div>
                <p className="mt-3 font-medium">Nothing scheduled</p>
                <p className="mt-1 text-sm text-muted-foreground">This day is open for new content.</p>
                <Button asChild type="outlined" variant="tertiary" size="sm" className="mt-4"><Link href="/feed/create"><Plus className="mr-2 h-4 w-4" />Create a post</Link></Button>
              </div>
            ) : (
              <div className="space-y-1">
                {selectedDatePosts.map((post, index) => <ScheduledPostCard key={post.id} post={post} index={index} count={selectedDatePosts.length} />)}
              </div>
            )}
          </div>
          <div className="mt-5 border-t border-border/60 pt-4">
            <p className="text-xs leading-5 text-muted-foreground">Times are shown in your local timezone. Select a scheduled post to view its details.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
