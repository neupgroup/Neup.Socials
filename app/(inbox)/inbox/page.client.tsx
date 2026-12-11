'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { MessageSquare, Inbox, Loader2, ArrowLeft } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import {
  listFacebookInboxFeedAction,
  getFacebookCommentInboxViewAction,
  type FacebookInboxItem,
} from '@/services/facebook/inbox';
import { sendReplyAction } from '@/services/inbox/sender';
import { Button } from '@neup/components/ui/button';
import { useToast } from '@neup/core/hooks/useToast';
import { Card, CardContent, CardHeader, CardTitle } from '@neup/components/ui/card';
import { Textarea } from '@neup/components/ui/textarea';
import { Badge } from '@neup/components/ui/badge';

// Return the card guide's corner radius for an item in its visual group.
function getInboxCardCorners(index: number, count: number) {
  if (count === 1) return 'rounded-[24px]';
  if (index === 0) return 'rounded-t-[24px] rounded-b-[6px]';
  if (index === count - 1) return 'rounded-t-[6px] rounded-b-[24px]';
  return 'rounded-[6px]';
}

// Show borderless grouped card surfaces while the Facebook inbox feed loads.
function FacebookInboxFeedSkeleton() {
  return (
    <div className="space-y-1" aria-label="Loading Facebook inbox feed" role="status">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className={`animate-pulse bg-card p-4 ${getInboxCardCorners(index, 4)} ${index > 0 ? 'mt-1' : ''}`}>
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 shrink-0 rounded-full bg-muted" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-48 max-w-full rounded bg-muted" />
              <div className="h-3 w-32 rounded bg-muted/70" />
            </div>
          </div>
          <div className="mt-4 h-4 w-full rounded bg-muted/70" />
          <div className="mt-2 h-4 w-2/3 rounded bg-muted/70" />
        </div>
      ))}
    </div>
  );
}

export default function InboxPageClient() {
  const searchParams = useSearchParams();
  const viewType = searchParams.get('type');
  const commentId = searchParams.get('comment') ?? '';
  const postId = searchParams.get('post') ?? '';
  const pageId = searchParams.get('page') ?? '';
  const [facebookItems, setFacebookItems] = React.useState<FacebookInboxItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [sendingTo, setSendingTo] = React.useState<string | null>(null);
  const [commentView, setCommentView] = React.useState<Awaited<ReturnType<typeof getFacebookCommentInboxViewAction>> | null>(
    null
  );
  const [replyText, setReplyText] = React.useState('');
  const [sendingReply, setSendingReply] = React.useState(false);
  const [sentReplies, setSentReplies] = React.useState<string[]>([]);
  const { toast } = useToast();

  const handleMessageCommenter = React.useCallback(
    async (item: FacebookInboxItem) => {
      const message = window.prompt(`Send a message to ${item.fromName}`);
      if (!message || !message.trim()) {
        return;
      }

      setSendingTo(item.id);
      try {
        const result = await sendReplyAction(
          'Facebook',
          item.accountId,
          item.fromId,
          message.trim(),
          item.fromName,
          item.commentId,
          item.pageId
        );
        if (!result.success) {
          throw new Error(result.error || 'Failed to send message.');
        }

        toast({
          title: 'Message sent',
          description: `Sent message to ${item.fromName}.`,
        });
      } catch (error) {
        const err = error as Error;
        toast({
          title: 'Send failed',
          description: err.message,
          variant: 'destructive',
        });
      } finally {
        setSendingTo(null);
      }
    },
    [toast]
  );

  React.useEffect(() => {
    if (viewType !== 'facebookComment') {
      return;
    }

    let active = true;

    const loadCommentView = async () => {
      if (!commentId || !postId) {
        setCommentView({ success: false, error: 'Missing comment or post id.' });
        return;
      }

      const result = await getFacebookCommentInboxViewAction({ commentId, postId });
      if (active) {
        setCommentView(result);
      }
    };

    loadCommentView();

    return () => {
      active = false;
    };
  }, [viewType, commentId, postId]);

  React.useEffect(() => {
    if (viewType === 'facebookComment') {
      return;
    }

    let active = true;

    const fetchFacebookInbox = async () => {
      try {
        const items = await listFacebookInboxFeedAction();
        if (active) {
          setFacebookItems(items);
          setLoading(false);
        }
      } catch (error) {
        console.error('Error fetching Facebook inbox feed:', error);
        if (active) {
          setLoading(false);
        }
      }
    };

    fetchFacebookInbox();
    const interval = window.setInterval(fetchFacebookInbox, 30000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [viewType]);

  const handleSendReply = React.useCallback(async () => {
    if (!commentView?.success || !commentView.accountId || !commentView.commenterId) {
      return;
    }
    const trimmed = replyText.trim();
    if (!trimmed) {
      return;
    }

    setSendingReply(true);
    try {
      const result = await sendReplyAction(
        'Facebook',
        commentView.accountId,
        commentView.commenterId,
        trimmed,
        commentView.commenterName,
        commentId,
        pageId || commentView.pageId
      );
      if (!result.success) {
        throw new Error(result.error || 'Failed to send reply.');
      }

      setSentReplies((prev) => [...prev, trimmed]);
      setReplyText('');
      toast({ title: 'Reply sent' });
    } catch (error) {
      const err = error as Error;
      toast({ title: 'Reply failed', description: err.message, variant: 'destructive' });
    } finally {
      setSendingReply(false);
    }
  }, [commentView, replyText, toast, commentId, pageId]);

  if (viewType === 'facebookComment') {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto max-w-3xl px-6 py-8 space-y-6">
          <div className="flex items-center gap-3">
            <Button asChild type="outlined" size="icon">
              <Link href="/inbox">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <div>
              <h2 className="text-2xl font-semibold">Facebook Comment</h2>
              <p className="text-sm text-muted-foreground">{commentView?.pageName || 'Facebook Page'}</p>
            </div>
          </div>

          {!commentView || (commentView && !commentView.success) ? (
            <Card className="rounded-[24px] border-0 bg-card shadow-none">
              <CardContent className="p-4 text-sm text-muted-foreground">
                {commentView?.error || 'Loading comment details...'}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              <div className="space-y-3">
                <div className="flex flex-col gap-3">
                  <div className="flex justify-end">
                    <div className="max-w-[80%] rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground shadow">
                      <div className="flex items-center gap-2 text-xs opacity-80">
                        <span>{commentView.pageName || 'Page'}</span>
                        <Badge variant="secondary" className="bg-primary-foreground/15 text-primary-foreground">
                          post
                        </Badge>
                      </div>
                      <div className="mt-2 whitespace-pre-wrap">
                        {commentView.postMessage || 'Post'}
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-start">
                    <div className="max-w-[80%] rounded-2xl border bg-card px-4 py-3 text-sm shadow">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>{commentView.commenterName || 'User'}</span>
                        <Badge variant="secondary">comment</Badge>
                      </div>
                      <div className="mt-2 whitespace-pre-wrap">
                        {commentView.commentText || 'No comment text available.'}
                      </div>
                    </div>
                  </div>

                  {sentReplies.map((reply, index) => (
                    <div key={`${reply}-${index}`} className="flex justify-end">
                      <div className="max-w-[80%] rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground shadow">
                        <div className="flex items-center gap-2 text-xs opacity-80">
                          <span>{commentView.pageName || 'Page'}</span>
                          <Badge variant="secondary" className="bg-primary-foreground/15 text-primary-foreground">
                            comment-to-private-message
                          </Badge>
                        </div>
                        <div className="mt-2 whitespace-pre-wrap">{reply}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <Card className="rounded-[24px] border-0 bg-card shadow-none">
                <CardHeader>
                  <CardTitle>Reply</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 p-4 pt-0">
                  {!commentView.canReply ? (
                    <p className="text-sm text-muted-foreground">Reply window expired for this comment.</p>
                  ) : (
                    <>
                      <Textarea
                        placeholder="Write your reply..."
                        value={replyText}
                        onChange={(event) => setReplyText(event.target.value)}
                        className="min-h-24"
                      />
                      <Button onClick={handleSendReply} disabled={sendingReply || !replyText.trim()}>
                        {sendingReply ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        Send reply
                      </Button>
                    </>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-6 py-8 space-y-8">
        <div className="text-center space-y-4 max-w-md mx-auto">
          <div className="flex justify-center">
            <div className="rounded-full bg-primary/10 p-6">
              <MessageSquare className="h-12 w-12 text-primary" />
            </div>
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-semibold">Select a conversation</h2>
            <p className="text-muted-foreground">
              Choose a conversation from the sidebar to view messages and start chatting.
            </p>
          </div>
          <div className="pt-4">
            <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Inbox className="h-4 w-4" />
              <span>Your messages will appear here</span>
            </div>
          </div>
        </div>

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold">Facebook messages and post comments</h3>
            <span className="text-xs text-muted-foreground">Auto-refresh every 30s</span>
          </div>

          {loading ? (
            <FacebookInboxFeedSkeleton />
          ) : facebookItems.length === 0 ? (
            <div className="rounded-[24px] bg-card p-4 text-sm text-muted-foreground">
              No Facebook page messages or comments found. Make sure page tokens include permissions for messages and
              comment access.
            </div>
          ) : (
            <div className="space-y-1">
              {facebookItems.map((item, index) => (
                <div key={item.id} className={`rounded-[24px] bg-card p-4 text-card-foreground transition-[border-radius,background-color] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${getInboxCardCorners(index, facebookItems.length)} ${index > 0 ? 'mt-1' : ''}`}>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      {item.fromProfilePic ? (
                        <img
                          src={item.fromProfilePic}
                          alt={item.fromName}
                          className="h-9 w-9 rounded-full object-cover border"
                        />
                      ) : (
                        <div className="h-9 w-9 rounded-full border bg-muted text-xs flex items-center justify-center">
                          {item.fromName
                            .split(' ')
                            .map((part) => part[0])
                            .join('')
                            .slice(0, 2)
                            .toUpperCase()}
                        </div>
                      )}
                      <div className="space-y-1 min-w-0">
                        <p className="text-sm font-medium truncate">
                          {item.type === 'comment' ? (
                            <Link
                              href={`/user/${encodeURIComponent(item.fromId)}?platform=facebook&accountId=${encodeURIComponent(item.accountId)}`}
                              className="underline-offset-4 hover:underline"
                            >
                              {item.fromName}
                            </Link>
                          ) : (
                            item.fromName
                          )}
                          <span className="ml-2 text-xs text-muted-foreground">on {item.pageName}</span>
                        </p>
                        <p className="text-sm text-muted-foreground">{item.type === 'comment' ? 'Post comment' : 'Message'}</p>
                      </div>
                    </div>
                    <span className="text-xs text-muted-foreground whitespace-nowrap">
                      {formatDistanceToNow(new Date(item.createdTime), { addSuffix: true })}
                    </span>
                  </div>

                  {item.type === 'comment' && item.postMessage ? (
                    <p className="mt-3 rounded bg-muted px-3 py-2 text-xs text-muted-foreground line-clamp-2">
                      Post: {item.postMessage}
                    </p>
                  ) : null}

                  <p className="mt-3 text-sm whitespace-pre-wrap break-words">{item.text}</p>

                  {item.type === 'comment' ? (
                    <div className="mt-3">
                      <div className="flex flex-wrap gap-2">
                        {item.commentId && item.postId ? (
                          <Button asChild htmlType="button" size="sm" variant="secondary">
                            <Link
                              href={`/inbox?type=facebookComment&comment=${encodeURIComponent(item.commentId)}&post=${encodeURIComponent(item.postId)}&page=${encodeURIComponent(item.pageId)}`}
                            >
                              Open thread
                            </Link>
                          </Button>
                        ) : null}
                        <Button
                          htmlType="button"
                          size="sm"
                          type="outlined"
                          disabled={sendingTo === item.id}
                          onClick={() => handleMessageCommenter(item)}
                        >
                          {sendingTo === item.id ? (
                            <>
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                              Sending...
                            </>
                          ) : (
                            'Message user'
                          )}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
