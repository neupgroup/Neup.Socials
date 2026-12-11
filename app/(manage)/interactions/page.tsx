import { Suspense } from 'react';
import { MessageCircle, Send, Share2, ThumbsUp, Users } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@neup/components/ui/card';
import { getFacebookInteractions } from '@/services/facebook/interactions';

const cardGroupMotion = 'transition-[border-radius,margin] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none';

// Format an interaction timestamp as a short relative time label.
function getRelativeTime(value: string) {
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  const minutes = Math.floor(elapsed / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)} mins ago.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hours ago.`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} days ago.`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} months ago.`;
  return `${Math.floor(months / 12)} years ago.`;
}

// Render an application-token surface as a borderless card segment.
function InteractionCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <article className={`w-full rounded-[24px] bg-card p-4 text-card-foreground ${cardGroupMotion} ${className}`}>{children}</article>;
}

// Show the expected page structure while interaction data loads.
function InteractionsPageSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading interactions" role="status">
      <header>
        <div className="h-8 w-48 animate-pulse rounded-lg bg-muted" />
        <div className="mt-2 h-4 w-80 max-w-full animate-pulse rounded bg-muted" />
      </header>
      <div className="grid gap-1 sm:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => <div key={index} className="h-24 animate-pulse rounded-[24px] bg-card" />)}
      </div>
      <section className="space-y-3">
        <div className="h-6 w-44 animate-pulse rounded bg-muted" />
        <div className="space-y-1">
          {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-20 animate-pulse rounded-[24px] bg-card" />)}
        </div>
      </section>
    </div>
  );
}

// Render a summary metric in the shared card surface style.
function InteractionMetric({ title, value, icon: Icon }: { title: string; value: number; icon: typeof Users }) {
  return (
    <InteractionCard className="flex min-h-24 items-center justify-between gap-3">
      <div className="min-w-0">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <CardContent className="p-0 pt-2"><p className="text-3xl font-semibold tracking-tight">{value}</p></CardContent>
      </div>
      <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
    </InteractionCard>
  );
}

// Render the icon associated with an interaction type.
function InteractionTypeIcon({ type }: { type: string }) {
  if (type === 'comment') return <MessageCircle aria-hidden="true" className="h-4 w-4" />;
  if (type === 'like') return <ThumbsUp aria-hidden="true" className="h-4 w-4" />;
  if (type === 'message') return <Send aria-hidden="true" className="h-4 w-4" />;
  return <Share2 aria-hidden="true" className="h-4 w-4" />;
}

// Render an interaction with position-based card corners and group spacing.
function InteractionListItem({ item, index, count }: { item: Awaited<ReturnType<typeof getFacebookInteractions>>[number]; index: number; count: number }) {
  const isFirst = index === 0;
  const isLast = index === count - 1;
  const corners = count === 1 ? 'rounded-[24px]' : isFirst ? 'rounded-t-[24px] rounded-b-[6px]' : isLast ? 'rounded-t-[6px] rounded-b-[24px]' : 'rounded-[6px]';

  return (
    <InteractionCard className={`${corners} ${isFirst ? '' : 'mt-1'}`}>
      <div className="flex items-center gap-3">
        {item.image ? (
          <img src={item.image} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
        ) : (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><InteractionTypeIcon type={item.type} /></div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{item.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{item.content}</p>
          <p className="mt-2 text-xs text-muted-foreground">{getRelativeTime(item.occurredAt)}</p>
        </div>
      </div>
    </InteractionCard>
  );
}

// Load interaction data and render the dashboard once it is available.
async function InteractionsContent() {
  const interactions = await getFacebookInteractions();
  const counts = {
    people: new Set(interactions.map((item) => item.name)).size,
    comments: interactions.filter((item) => item.type === 'comment').length,
    likes: interactions.filter((item) => item.type === 'like').length,
    messages: interactions.filter((item) => item.type === 'message').length,
    shares: interactions.filter((item) => item.type === 'share').length,
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Interactions</h1>
        <p className="mt-1 text-sm text-muted-foreground">People who engaged with your Facebook Page through comments and reactions.</p>
      </header>

      <div className="grid gap-1 sm:grid-cols-2 xl:grid-cols-5">
        <InteractionMetric title="People reached" value={counts.people} icon={Users} />
        <InteractionMetric title="Comments" value={counts.comments} icon={MessageCircle} />
        <InteractionMetric title="Likes" value={counts.likes} icon={ThumbsUp} />
        <InteractionMetric title="Messages" value={counts.messages} icon={Send} />
        <InteractionMetric title="Shares" value={counts.shares} icon={Share2} />
      </div>

      <section className="space-y-4 !mt-16">
        <h2 className="text-xl font-semibold tracking-tight">Recent interactions</h2>
        {interactions.length === 0 ? (
          <InteractionCard className="py-10 text-center text-sm text-muted-foreground">No interactions have been recorded yet.</InteractionCard>
        ) : (
          <div className="space-y-1">
            {interactions.map((item, index) => <InteractionListItem key={item.id} item={item} index={index} count={interactions.length} />)}
          </div>
        )}
      </section>
    </div>
  );
}

// Stream the interactions page with a matching card skeleton fallback.
export default function InteractionsPage() {
  return <Suspense fallback={<InteractionsPageSkeleton />}><InteractionsContent /></Suspense>;
}
