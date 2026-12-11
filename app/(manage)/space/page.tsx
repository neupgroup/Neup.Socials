'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpRight, PlusCircle } from 'lucide-react';
import { createSpaceAction, listSpacesAction } from '@/services/space';
import { Button } from '@neup/components/ui/button';
import { Card, CardContent } from '@neup/components/ui/card';
import { Input } from '@neup/components/ui/input';
import { Label } from '@neup/components/ui/label';
import { Badge } from '@neup/components/ui/badge';
import { useToast } from '@neup/core/hooks/useToast';

type Space = {
  id: string;
  name: string;
  assets: Array<{ id: string; spaceId: string; platform: string; assetId: string }>;
};

// Return the card guide's corner radius for an item in a grouped space list.
function getSpaceCardCorners(index: number, count: number) {
  if (count === 1) return 'rounded-[24px]';
  if (index === 0) return 'rounded-t-[24px] rounded-b-[6px]';
  if (index === count - 1) return 'rounded-t-[6px] rounded-b-[24px]';
  return 'rounded-[6px]';
}

// Render the spaces list while its data loads.
function SpacesPageSkeleton() {
  return (
    <div className="space-y-1" aria-label="Loading spaces" role="status">
      <Card className="animate-pulse rounded-t-[24px] rounded-b-[6px] border-0 bg-card shadow-none">
        <CardContent className="space-y-3 p-4">
          <div className="h-5 w-32 rounded bg-muted" />
          <div className="h-4 w-64 max-w-full rounded bg-muted/70" />
          <div className="h-10 w-full max-w-md rounded bg-muted/70" />
        </CardContent>
      </Card>
      {Array.from({ length: 3 }, (_, index) => (
        <Card key={index} className={`mt-1 animate-pulse border-0 bg-card shadow-none ${getSpaceCardCorners(index + 1, 4)}`}>
          <CardContent className="flex min-h-20 items-center justify-between p-4">
            <div className="space-y-2"><div className="h-5 w-40 rounded bg-muted" /><div className="h-4 w-24 rounded bg-muted/70" /></div>
            <div className="h-5 w-8 rounded bg-muted" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export default function SpacePage() {
  const { toast } = useToast();
  const router = useRouter();
  const [spaces, setSpaces] = React.useState<Space[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [creating, setCreating] = React.useState(false);
  const [newSpaceName, setNewSpaceName] = React.useState('');

  // Load the spaces available to the current workspace.
  const fetchSpaces = React.useCallback(async () => {
    setLoading(true);
    try {
      setSpaces(await listSpacesAction());
    } catch (error) {
      console.error('Failed to load spaces', error);
      toast({ title: 'Failed to load spaces', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  React.useEffect(() => {
    void fetchSpaces();
  }, [fetchSpaces]);

  // Create a space and open its page and account assignment view.
  const handleCreateSpace = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newSpaceName.trim()) {
      toast({ title: 'Space name is required', variant: 'destructive' });
      return;
    }

    setCreating(true);
    try {
      const result = await createSpaceAction(newSpaceName);
      if (!result.success) throw new Error(result.error);
      setNewSpaceName('');
      toast({ title: 'Space created' });
      router.push(`/space/${result.space.id}`);
    } catch (error) {
      console.error(error);
      toast({ title: 'Failed to create space', variant: 'destructive' });
    } finally {
      setCreating(false);
    }
  };

  const groupedCardCount = spaces.length + 1;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold">Spaces</h1>
        <p className="text-muted-foreground">Group connected pages and accounts, then manage them inside each space.</p>
      </header>

      {loading ? <SpacesPageSkeleton /> : (
        <div className="space-y-1">
          <Card className={`border-0 bg-card shadow-none transition-[border-radius,background-color] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${getSpaceCardCorners(0, groupedCardCount)}`}>
            <CardContent className="p-4">
              <div className="mb-4 flex items-center gap-3">
                <div className="rounded-full bg-muted p-2"><PlusCircle className="h-5 w-5 text-muted-foreground" /></div>
                <div><h2 className="font-semibold">Create a space</h2><p className="text-sm text-muted-foreground">Start a group for the pages and accounts you manage.</p></div>
              </div>
              <form onSubmit={handleCreateSpace} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="w-full space-y-2 sm:max-w-sm">
                  <Label htmlFor="space-name">Space name</Label>
                  <Input id="space-name" value={newSpaceName} onChange={(event) => setNewSpaceName(event.target.value)} placeholder="Marketing Team" />
                </div>
                <Button htmlType="submit" disabled={creating}>{creating ? 'Creating...' : 'Create Space'}</Button>
              </form>
            </CardContent>
          </Card>

          {spaces.length === 0 ? (
            <Card className="mt-1 rounded-[24px] border-0 bg-card shadow-none">
              <CardContent className="p-8 text-center text-sm text-muted-foreground">No spaces yet. Create one above to get started.</CardContent>
            </Card>
          ) : spaces.map((space, index) => (
            <button
              key={space.id}
              type="button"
              onClick={() => router.push(`/space/${space.id}`)}
              className={`mt-1 block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${getSpaceCardCorners(index + 1, groupedCardCount)}`}
            >
              <Card className={`border-0 bg-card text-card-foreground shadow-none transition-[border-radius,background-color] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-muted/40 motion-reduce:transition-none ${getSpaceCardCorners(index + 1, groupedCardCount)}`}>
                <CardContent className="flex min-h-20 items-center justify-between gap-4 p-4">
                  <div className="min-w-0"><h2 className="truncate font-semibold">{space.name}</h2><p className="mt-1 text-sm text-muted-foreground">Manage connected pages and accounts</p></div>
                  <div className="flex shrink-0 items-center gap-3"><Badge variant="secondary">{space.assets.length} connected</Badge><ArrowUpRight className="h-4 w-4 text-muted-foreground" /></div>
                </CardContent>
              </Card>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
