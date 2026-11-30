'use client';

import * as React from 'react';
import { Button } from '@neup/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@neup/components/ui/card';
import Link from 'next/link';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { addMonths, format, startOfMonth, endOfMonth, eachDayOfInterval, isToday, isSameDay } from 'date-fns';
import { cn } from '@neup/core/utils';
import { Badge } from '@neup/components/ui/badge';
import { listScheduledPostCollectionsAction } from '@/services/posts/actions';

const getPlatformColor = (platform: string) => {
  switch (platform.toLowerCase()) {
    case 'twitter': return 'bg-blue-500';
    case 'facebook': return 'bg-blue-600';
    case 'instagram': return 'bg-pink-500';
    case 'linkedin': return 'bg-blue-700';
    default: return 'bg-gray-500';
  }
};

export default function SchedulePage() {
  const [currentDate, setCurrentDate] = React.useState(new Date());
  const [selectedDate, setSelectedDate] = React.useState<Date | undefined>(new Date());
  const [scheduledPosts, setScheduledPosts] = React.useState<Awaited<ReturnType<typeof listScheduledPostCollectionsAction>>>([]);
  const [loadState, setLoadState] = React.useState<'loading' | 'ready' | 'error'>('loading');

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(currentDate);
  const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });

  const rangeStart = monthStart.toISOString();
  const rangeEnd = addMonths(monthStart, 1).toISOString();

  React.useEffect(() => {
    let active = true;
    listScheduledPostCollectionsAction(rangeStart, rangeEnd).then((posts) => {
      if (!active) return;
      setScheduledPosts(posts);
      setLoadState('ready');
    }).catch(() => {
      if (active) setLoadState('error');
    });
    return () => { active = false; };
  }, [rangeStart, rangeEnd]);

  const getPostsForDate = (date: Date) =>
    scheduledPosts.filter((post) => isSameDay(new Date(post.scheduledAt), date));

  const changeMonth = (offset: number) => {
    const month = addMonths(monthStart, offset);
    setScheduledPosts([]);
    setLoadState('loading');
    setCurrentDate(month);
    setSelectedDate(month);
  };

  const selectedDatePosts = selectedDate ? getPostsForDate(selectedDate) : [];

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Content Calendar</h1>
        <Button asChild>
          <Link href="/feed/create">
            <Plus className="mr-2 h-4 w-4" />
            Schedule Post
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Calendar */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>{format(currentDate, 'MMMM yyyy')}</CardTitle>
              <div className="flex gap-2">
                <Button type="outlined" size="icon" aria-label="Previous month" onClick={() => changeMonth(-1)}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button type="outlined" size="icon" aria-label="Next month" onClick={() => changeMonth(1)}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {/* Calendar Grid */}
            <div className="space-y-2">
              {/* Day headers */}
              <div className="grid grid-cols-7 gap-2 mb-2">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                  <div key={day} className="text-center text-sm font-medium text-muted-foreground py-2">
                    {day}
                  </div>
                ))}
              </div>

              {/* Calendar days */}
              <div className="grid grid-cols-7 gap-2">
                {/* Empty cells for days before month starts */}
                {Array.from({ length: monthStart.getDay() }).map((_, index) => (
                  <div key={`empty-${index}`} className="aspect-square" />
                ))}

                {/* Actual days */}
                {daysInMonth.map((day) => {
                  const posts = getPostsForDate(day);
                  const isSelected = selectedDate && isSameDay(day, selectedDate);
                  const isCurrentDay = isToday(day);

                  return (
                    <button
                      key={day.toISOString()}
                      onClick={() => setSelectedDate(day)}
                      className={cn(
                        "aspect-square p-2 rounded-lg border-2 transition-all hover:border-primary/50",
                        "flex flex-col items-start justify-start",
                        isSelected && "border-primary bg-primary/5",
                        !isSelected && "border-transparent hover:bg-accent",
                        isCurrentDay && "bg-primary/10"
                      )}
                    >
                      <span className={cn(
                        "text-sm font-medium mb-1",
                        isCurrentDay && "text-primary font-bold"
                      )}>
                        {format(day, 'd')}
                      </span>
                      <div className="flex flex-wrap gap-1 w-full">
                        {posts.slice(0, 2).map((post) => (
                          <div
                            key={post.id}
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              getPlatformColor(post.platforms[0] ?? '')
                            )}
                          />
                        ))}
                        {posts.length > 2 && (
                          <span className="text-xs text-muted-foreground">+{posts.length - 2}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Scheduled Posts Sidebar */}
        <Card>
          <CardHeader>
            <CardTitle>
              {selectedDate ? format(selectedDate, 'MMM d, yyyy') : 'Select a date'}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loadState === 'loading' ? (
              <p role="status">Loading scheduled posts…</p>
            ) : loadState === 'error' ? (
              <p role="alert">Unable to load scheduled posts.</p>
            ) : selectedDatePosts.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <CalendarIcon className="h-12 w-12 mx-auto mb-2 opacity-50" />
                <p>No posts scheduled for this day</p>
              </div>
            ) : (
              <div className="space-y-3">
                {selectedDatePosts.map((post) => (
                  <Link
                    key={post.id}
                    href={`/feed/collection/${post.id}`}
                    className="block p-3 rounded-lg border bg-card hover:bg-accent/50 transition-colors"
                  >
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      {post.platforms.map((platform) => (
                        <Badge key={platform} variant="outline" className={cn("text-white", getPlatformColor(platform))}>
                          {platform}
                        </Badge>
                      ))}
                      <time dateTime={post.scheduledAt} className="text-xs text-muted-foreground">
                        {format(new Date(post.scheduledAt), 'p')}
                      </time>
                    </div>
                    <p className="text-sm">{post.content}</p>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Legend */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-wrap gap-4">
            <div className="flex items-center gap-2">
              <div className="h-3 w-3 rounded-full bg-blue-500" />
              <span className="text-sm text-muted-foreground">Twitter</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-3 w-3 rounded-full bg-blue-600" />
              <span className="text-sm text-muted-foreground">Facebook</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-3 w-3 rounded-full bg-pink-500" />
              <span className="text-sm text-muted-foreground">Instagram</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-3 w-3 rounded-full bg-blue-700" />
              <span className="text-sm text-muted-foreground">LinkedIn</span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
