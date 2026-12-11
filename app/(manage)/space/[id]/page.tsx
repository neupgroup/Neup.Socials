'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, PlusCircle } from 'lucide-react';
import { listAssignableAccountsAction, listSpacesAction, updateSpaceAssetsAction } from '@/services/space';
import { Button } from '@neup/components/ui/button';
import { Card, CardContent } from '@neup/components/ui/card';
import { Checkbox } from '@neup/components/ui/checkbox';
import { Badge } from '@neup/components/ui/badge';
import { useToast } from '@neup/core/hooks/useToast';

type Space = Awaited<ReturnType<typeof listSpacesAction>>[number];
type AssignableAccount = Awaited<ReturnType<typeof listAssignableAccountsAction>>[number];

const OWNER = 'neupkishor';

// Return the card guide's corner radius for an item in a grouped page list.
function getSpaceAssetCardCorners(index: number, count: number) {
  if (count === 1) return 'rounded-[24px]';
  if (index === 0) return 'rounded-t-[24px] rounded-b-[6px]';
  if (index === count - 1) return 'rounded-t-[6px] rounded-b-[24px]';
  return 'rounded-[6px]';
}

// Render assignable connected pages while the space details load.
function SpaceDetailsSkeleton() {
  return (
    <div className="space-y-1" aria-label="Loading space pages" role="status">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className={`animate-pulse bg-card p-4 ${getSpaceAssetCardCorners(index, 4)} ${index > 0 ? 'mt-1' : ''}`}>
          <div className="flex items-center gap-3"><div className="h-5 w-5 rounded bg-muted" /><div className="space-y-2"><div className="h-4 w-40 rounded bg-muted" /><div className="h-3 w-28 rounded bg-muted/70" /></div></div>
        </div>
      ))}
    </div>
  );
}

export default function SpaceDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useToast();
  const [space, setSpace] = React.useState<Space | null>(null);
  const [accounts, setAccounts] = React.useState<AssignableAccount[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = React.useState<Set<string>>(new Set());
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  // Load the selected space and the connected pages it can include.
  const fetchSpaceDetails = React.useCallback(async () => {
    setLoading(true);
    try {
      const [spaces, assignableAccounts] = await Promise.all([
        listSpacesAction(),
        listAssignableAccountsAction(OWNER),
      ]);
      const selectedSpace = spaces.find((item) => item.id === id) ?? null;
      setSpace(selectedSpace);
      setAccounts(assignableAccounts);
      setSelectedAccountIds(new Set(selectedSpace?.assets.map((asset) => asset.assetId) ?? []));
    } catch (error) {
      console.error('Failed to load space details', error);
      toast({ title: 'Failed to load space', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  React.useEffect(() => {
    void fetchSpaceDetails();
  }, [fetchSpaceDetails]);

  // Toggle a connected page or profile in the space selection.
  const handleAccountSelection = (accountId: string, checked: boolean) => {
    setSelectedAccountIds((current) => {
      const next = new Set(current);
      if (checked) next.add(accountId);
      else next.delete(accountId);
      return next;
    });
  };

  // Save the selected connected pages and profiles to this space.
  const handleSavePages = async () => {
    if (!space) return;
    setSaving(true);
    try {
      const selectedAssets = accounts
        .filter((account) => selectedAccountIds.has(account.id))
        .map((account) => ({ platform: account.platform, assetId: account.id }));
      const result = await updateSpaceAssetsAction(space.id, selectedAssets);
      if (!result.success) throw new Error(result.error);
      toast({ title: 'Space pages saved' });
      await fetchSpaceDetails();
    } catch (error) {
      console.error(error);
      toast({ title: 'Failed to save space pages', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (!loading && !space) {
    return <Card className="rounded-[24px] border-0 bg-card shadow-none"><CardContent className="space-y-4 p-6"><p className="text-sm text-muted-foreground">Space not found.</p><Button asChild variant="secondary"><Link href="/space">Back to Spaces</Link></Button></CardContent></Card>;
  }

  const selectedCount = accounts.filter((account) => selectedAccountIds.has(account.id)).length;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild type="outlined" size="icon" aria-label="Back to spaces"><Link href="/space"><ArrowLeft className="h-4 w-4" /></Link></Button>
          <div><h1 className="text-3xl font-bold">{loading ? 'Space' : space?.name}</h1><p className="text-muted-foreground">Manage connected pages and accounts in this space.</p></div>
        </div>
        <Button asChild variant="secondary"><Link href="/accounts/add"><PlusCircle className="mr-2 h-4 w-4" />Connect a page or account</Link></Button>
      </header>

      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div><h2 className="text-xl font-semibold">Pages and accounts</h2><p className="text-sm text-muted-foreground">Select the connected profiles this space should include.</p></div>
          {!loading ? <Badge variant="secondary">{selectedCount} selected</Badge> : null}
        </div>

        {loading ? <SpaceDetailsSkeleton /> : accounts.length === 0 ? (
          <Card className="rounded-[24px] border-0 bg-card shadow-none"><CardContent className="space-y-3 p-6"><p className="text-sm text-muted-foreground">No connected pages or accounts are available yet.</p><Button asChild variant="secondary"><Link href="/accounts/add"><PlusCircle className="mr-2 h-4 w-4" />Connect an account</Link></Button></CardContent></Card>
        ) : (
          <div className="space-y-1">
            {accounts.map((account, index) => (
              <label key={account.id} className={`mt-1 flex cursor-pointer items-center justify-between gap-4 bg-card p-4 text-card-foreground transition-[border-radius,background-color] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-muted/40 motion-reduce:transition-none ${getSpaceAssetCardCorners(index, accounts.length)}`}>
                <div className="min-w-0"><p className="truncate font-medium">{account.name ?? account.username ?? account.id}</p><p className="mt-1 text-sm text-muted-foreground">{account.platform}{account.username ? ` · @${account.username}` : ''}</p></div>
                <Checkbox checked={selectedAccountIds.has(account.id)} onCheckedChange={(value) => handleAccountSelection(account.id, Boolean(value))} aria-label={`Add ${account.name ?? account.username ?? account.platform} to this space`} />
              </label>
            ))}
          </div>
        )}
      </section>

      {!loading && space && accounts.length > 0 ? <div className="flex justify-end"><Button onClick={handleSavePages} disabled={saving}>{saving ? 'Saving...' : 'Save pages and accounts'}</Button></div> : null}
    </div>
  );
}
