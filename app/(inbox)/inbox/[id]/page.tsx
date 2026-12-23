'use client';

import * as React from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Avatar, AvatarFallback, AvatarImage } from '@neup/components/ui/avatar';
import { Input } from '@neup/components/ui/input';
import { Button } from '@neup/components/ui/button';
import { Send, Loader2, Twitter, Facebook, Linkedin, MoreVertical, Video, Info, ExternalLink, Play, Reply, Check, CheckCheck, AlertCircle, Paperclip, X, ListChecks, UserRound } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { sendReplyAction } from '@/services/inbox/sender';
import { useToast } from '@neup/core/hooks/useToast';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@neup/components/ui/dropdown-menu';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@neup/components/ui/alert-dialog';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@neup/components/ui/dialog';
import {
    getConversationAction,
    updateConversationInboxAction,
    updateWhatsAppUsernameAction,
    listConversationMessagesAction,
    listInstagramConversationMessagesAction,
    updateConversationFetchMetadataAction,
    getOlderFacebookMessages, getNewerFacebookMessages,
    getNewerInstagramMessages,
    getOlderMessagesFromDatabase, getNewerMessagesFromDatabase,
} from '@/services/conversations/actions';
import { recordOutgoingMessageAction } from '@/services/messages/actions';
import { normalizeInstagramAttachment } from '@/services/platform/instagram/attachments';
import { makeAppPath } from '@neup/core/appconfig';
import { WhatsAppVoiceCallButton } from './whatsapp-voice-call';

type WhatsAppTemplateOption = {
    id: string;
    name: string;
    language: string;
    category: string;
    status: string;
    supported: boolean;
    unsupportedReason?: string;
    requiredParameters: {
        header: string[];
        body: string[];
    };
    parameterExamples?: {
        header: string[];
        body: string[];
    };
    headerText?: string;
    bodyText: string;
    footerText?: string;
    buttons?: Array<{ type: string; text: string }>;
};

type Message = {
    id: string;
    text: string;
    sender: 'user' | 'agent';
    timestamp: string | null;
    status?: 'sent' | 'delivered' | 'read' | 'failed';
  attachments?: Array<{
        type?: string;
        url?: string;
        media_url?: string;
        thumbnail_url?: string;
        title?: string;
        storageKey?: string;
        mimeType?: string;
        fileName?: string;
        fileSize?: number;
        caption?: string;
        voice?: boolean;
        reason?: string;
        maxSize?: number;
    }>;
  interactive?: {
      type?: 'button' | 'list' | 'button_reply' | 'list_reply';
      body?: string;
      options?: string[];
      buttonText?: string;
      id?: string;
      title?: string;
      description?: string;
  };
  template?: {
      name?: string;
      language?: string;
      category?: string;
      headerText?: string;
      bodyText?: string;
      footerText?: string;
      buttons?: Array<{ type?: string; text?: string }>;
      parameters?: { header?: string[]; body?: string[] };
  };
  replyTo?: { id: string; text: string };
};

function getWhatsAppMessageStatus(message: {
    platform?: string;
    direction?: string;
    platformInfo?: unknown;
}): Message['status'] {
    if (message.platform !== 'WhatsApp' || message.direction !== 'sent') {
        return undefined;
    }

    const info = message.platformInfo as { status?: Message['status'] } | null;
    return info?.status ?? 'sent';
}

function MessageSkeletons({ count = 5 }: { count?: number }) {
    return <div className="space-y-4" aria-label="Loading messages">
        {Array.from({ length: count }, (_, index) => <div key={index} className={`flex items-end gap-3 ${index % 2 ? 'justify-end' : ''}`}>
            {index % 2 === 0 ? <div className="h-8 w-8 animate-pulse rounded-full bg-muted" /> : null}
            <div className={`space-y-2 ${index % 2 ? 'items-end' : ''}`}>
                <div className={`h-4 animate-pulse rounded bg-muted ${index % 2 ? 'w-40' : 'w-52'}`} />
                <div className={`h-3 animate-pulse rounded bg-muted/70 ${index % 2 ? 'w-24' : 'w-32'}`} />
            </div>
        </div>)}
    </div>;
}

function ConversationSkeleton() {
    return <div className="flex h-full flex-col" aria-label="Loading conversation">
        <div className="shrink-0 border-b bg-background p-4">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div className="h-10 w-10 animate-pulse rounded-full bg-muted" />
                    <div className="space-y-2">
                        <div className="h-4 w-36 animate-pulse rounded bg-muted" />
                        <div className="h-3 w-20 animate-pulse rounded bg-muted/70" />
                    </div>
                </div>
                <div className="flex gap-2">
                    <div className="h-9 w-9 animate-pulse rounded-md bg-muted" />
                    <div className="h-9 w-9 animate-pulse rounded-md bg-muted" />
                    <div className="h-9 w-9 animate-pulse rounded-md bg-muted" />
                </div>
            </div>
        </div>
        <div className="flex-1 overflow-hidden bg-muted/20 p-6">
            <MessageSkeletons />
        </div>
        <ConversationComposer disabled placeholder="Loading conversation..." />
    </div>;
}

function ConversationComposer({
    reply = '',
    onReplyChange,
    onSubmit,
    onSubmitMedia,
    onSubmitInteractive,
    onSubmitTemplate,
    sending = false,
    replyingTo,
    onCancelReply,
    disabled = false,
    placeholder = 'Type your message...',
    platform,
    conversationId,
    selectedFile,
    onFileChange,
}: {
    reply?: string;
    onReplyChange?: (value: string) => void;
    onSubmit?: () => void;
    onSubmitMedia?: () => void;
    onSubmitInteractive?: (draft: {
        type: 'button' | 'list';
        body: string;
        options: string[];
    }) => Promise<boolean>;
    onSubmitTemplate?: (draft: {
        name: string;
        language: string;
        parameters: { header: string[]; body: string[] };
    }) => Promise<boolean>;
    sending?: boolean;
    replyingTo?: Message | null;
    onCancelReply?: () => void;
    disabled?: boolean;
    placeholder?: string;
    platform?: string;
    conversationId?: string;
    selectedFile?: File | null;
    onFileChange?: (file: File | null) => void;
}) {
    const isWhatsApp = platform === 'WhatsApp';

    const [templateOpen, setTemplateOpen] = React.useState(false);
    const [templates, setTemplates] = React.useState<WhatsAppTemplateOption[]>([]);
    const [templateLoading, setTemplateLoading] = React.useState(false);
    const [templateError, setTemplateError] = React.useState<string | null>(null);
    const [selectedTemplateKey, setSelectedTemplateKey] = React.useState('');
    const [templateHeaderValues, setTemplateHeaderValues] = React.useState<string[]>([]);
    const [templateBodyValues, setTemplateBodyValues] = React.useState<string[]>([]);

    const getTemplateKey = (template: WhatsAppTemplateOption) =>
        `${template.id}::${template.name}::${template.language}`;

    const selectedTemplate = templates.find(
        (template) => getTemplateKey(template) === selectedTemplateKey
    );

    const loadTemplates = async () => {
        if (!conversationId) {
            setTemplateError('Open a WhatsApp conversation before loading templates.');
            return;
        }

        setTemplateLoading(true);
        setTemplateError(null);

        try {
            const response = await fetch(
                makeAppPath(`/api/inbox/${encodeURIComponent(conversationId)}/whatsapp/templates`),
                { method: 'GET', cache: 'no-store' }
            );
            const result = await response.json();

            if (!response.ok || !result.success || !Array.isArray(result.templates)) {
                throw new Error(result.error || 'Unable to load approved WhatsApp templates.');
            }

            setTemplates(result.templates as WhatsAppTemplateOption[]);
            setSelectedTemplateKey('');
            setTemplateHeaderValues([]);
            setTemplateBodyValues([]);
        } catch (error) {
            setTemplates([]);
            setSelectedTemplateKey('');
            setTemplateHeaderValues([]);
            setTemplateBodyValues([]);
            setTemplateError(
                error instanceof Error ? error.message : 'Unable to load WhatsApp templates.'
            );
        } finally {
            setTemplateLoading(false);
        }
    };

    const handleTemplateSelection = (key: string) => {
        setSelectedTemplateKey(key);
        const template = templates.find((item) => getTemplateKey(item) === key);
        setTemplateHeaderValues(
            template ? template.requiredParameters.header.map(() => '') : []
        );
        setTemplateBodyValues(
            template ? template.requiredParameters.body.map(() => '') : []
        );
    };

    const renderTemplatePreview = (text: string, values: string[]) =>
        text.replace(/{{\s*(\d+)\s*}}/g, (match, number: string) =>
            values[Number(number) - 1]?.trim() || match
        );

    const templatePreviewHeader = selectedTemplate?.headerText
        ? renderTemplatePreview(selectedTemplate.headerText, templateHeaderValues)
        : '';
    const templatePreviewBody = selectedTemplate
        ? renderTemplatePreview(selectedTemplate.bodyText, templateBodyValues)
        : '';

    const templateCanSubmit = Boolean(
        selectedTemplate &&
        selectedTemplate.supported &&
        onSubmitTemplate &&
        templateHeaderValues.every((value) => value.trim().length > 0) &&
        templateBodyValues.every((value) => value.trim().length > 0)
    );

    const submitTemplate = async () => {
        if (!templateCanSubmit || !selectedTemplate || sending || !onSubmitTemplate) return;

        await onSubmitTemplate({
            name: selectedTemplate.name,
            language: selectedTemplate.language,
            parameters: {
                header: templateHeaderValues.map((value) => value.trim()),
                body: templateBodyValues.map((value) => value.trim()),
            },
        });
    };

    type InteractiveDraft = {
        body: string;
        options: string[];
    };

    type InteractiveDraftCollection = Record<'button' | 'list', InteractiveDraft>;

    const createEmptyDrafts = (): InteractiveDraftCollection => ({
        button: { body: '', options: ['', ''] },
        list: { body: '', options: ['', ''] },
    });

    const [interactiveOpen, setInteractiveOpen] = React.useState(false);
    const [interactiveType, setInteractiveType] = React.useState<'button' | 'list'>('button');
    const [interactiveDrafts, setInteractiveDrafts] =
        React.useState<InteractiveDraftCollection>(createEmptyDrafts);
    const [loadedStorageKey, setLoadedStorageKey] = React.useState<string | null>(null);

    // Each WhatsApp conversation gets its own browser-persisted drafts.
    const storageKey =
        isWhatsApp && conversationId
            ? `neup.socials:whatsapp-interactive-drafts:v1:${conversationId}`
            : null;

    React.useEffect(() => {
        if (!storageKey) {
            setLoadedStorageKey(null);
            return;
        }

        // Prevent the previous conversation's drafts from being written
        // into the new conversation's storage key.
        setLoadedStorageKey(null);

        try {
            const saved = window.localStorage.getItem(storageKey);

            if (!saved) {
                setInteractiveDrafts(createEmptyDrafts());
                setInteractiveType('button');
                setInteractiveOpen(false);
            } else {
                const parsed: unknown = JSON.parse(saved);
                const record =
                    typeof parsed === 'object' &&
                    parsed !== null &&
                    !Array.isArray(parsed)
                        ? parsed as Record<string, unknown>
                        : {};

                const readDraft = (value: unknown): InteractiveDraft => {
                    if (
                        typeof value !== 'object' ||
                        value === null ||
                        Array.isArray(value)
                    ) {
                        return { body: '', options: ['', ''] };
                    }

                    const draft = value as Record<string, unknown>;
                    const options = Array.isArray(draft.options)
                        ? draft.options
                            .filter((item): item is string => typeof item === 'string')
                            .slice(0, 10)
                        : [];

                    return {
                        body: typeof draft.body === 'string'
                            ? draft.body.slice(0, 1024)
                            : '',
                        options: options.length ? options : ['', ''],
                    };
                };

                setInteractiveDrafts({
                    button: readDraft(record.button),
                    list: readDraft(record.list),
                });

                setInteractiveType(
                    record.activeType === 'list' ? 'list' : 'button'
                );

                setInteractiveOpen(record.interactiveOpen === true);
            }
        } catch (error) {
            console.warn(
                '[WhatsApp drafts] Unable to restore saved drafts from this browser.'
            );
            setInteractiveDrafts(createEmptyDrafts());
            setInteractiveType('button');
            setInteractiveOpen(false);
        }

        setLoadedStorageKey(storageKey);
    }, [storageKey]);

    React.useEffect(() => {
        if (!storageKey || loadedStorageKey !== storageKey) {
            return;
        }

        try {
            window.localStorage.setItem(
                storageKey,
                JSON.stringify({
                    version: 1,
                    activeType: interactiveType,
                    interactiveOpen,
                    button: interactiveDrafts.button,
                    list: interactiveDrafts.list,
                })
            );
        } catch (error) {
            console.warn(
                '[WhatsApp drafts] Unable to save drafts in this browser.'
            );
        }
    }, [
        storageKey,
        loadedStorageKey,
        interactiveDrafts,
        interactiveType,
        interactiveOpen,
    ]);

    const activeInteractiveDraft = interactiveDrafts[interactiveType];
    const interactiveBody = activeInteractiveDraft.body;
    const interactiveOptions = activeInteractiveDraft.options;

    const updateInteractiveDraft = (
        updater: (current: InteractiveDraft) => InteractiveDraft
    ) => {
        setInteractiveDrafts((current) => ({
            ...current,
            [interactiveType]: updater(current[interactiveType]),
        }));
    };

    const optionLimit = interactiveType === 'button' ? 3 : 10;
    const titleLimit = interactiveType === 'button' ? 20 : 24;
    const cleanedOptions = interactiveOptions.map((option) => option.trim());

    const interactiveCanSubmit =
        !!onSubmitInteractive &&
        !!interactiveBody.trim() &&
        Array.from(interactiveBody.trim()).length <= 1024 &&
        cleanedOptions.length >= 1 &&
        cleanedOptions.length <= optionLimit &&
        cleanedOptions.every((option) =>
            !!option && Array.from(option).length <= titleLimit
        ) &&
        new Set(cleanedOptions.map((option) => option.toLocaleLowerCase())).size === cleanedOptions.length;

    const submitInteractive = async () => {
        if (!interactiveCanSubmit || sending || !onSubmitInteractive) return;

        // Preserve the active draft after sending so it can be reused.
        // The user can explicitly clear it when they want a new message.
        await onSubmitInteractive({
            type: interactiveType,
            body: interactiveBody.trim(),
            options: cleanedOptions,
        });
    };

    return (
        <div className="sticky bottom-0 z-20 shrink-0 border-t bg-background p-4">
            {replyingTo ? (
                <div className="mb-2 flex items-center justify-between rounded-md border-l-2 border-primary bg-muted px-3 py-2 text-xs">
                    <span className="truncate">Replying to: {replyingTo.text || 'Unsupported message'}</span>
                    <Button htmlType="button" type="ghost" variant="tertiary" size="sm" onClick={onCancelReply}>
                        Cancel
                    </Button>
                </div>
            ) : null}

            {selectedFile && isWhatsApp ? (
                <div className="mb-2 flex items-center justify-between gap-2 rounded-md border bg-muted px-3 py-2 text-xs">
                    <span className="min-w-0 truncate">{selectedFile.name}</span>
                    <Button
                        htmlType="button"
                        type="ghost"
                        variant="tertiary"
                        size="icon"
                        onClick={() => onFileChange?.(null)}
                        disabled={sending}
                        aria-label="Remove selected attachment"
                    >
                        <X className="h-4 w-4" />
                    </Button>
                </div>
            ) : null}

            {isWhatsApp ? (
                <div className="mb-3 flex flex-wrap gap-2">
                    <button
                        type="button"
                        disabled={disabled || sending || !!selectedFile}
                        onClick={() => {
                            const nextOpen = !interactiveOpen;
                            setInteractiveOpen(nextOpen);
                            if (nextOpen) setTemplateOpen(false);
                        }}
                        className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50"
                    >
                        <ListChecks className="h-4 w-4" />
                        {interactiveOpen ? 'Close interactive builder' : 'Create buttons / list'}
                    </button>
                    <button
                        type="button"
                        disabled={disabled || sending || !!selectedFile}
                        onClick={() => {
                            const nextOpen = !templateOpen;
                            setTemplateOpen(nextOpen);
                            if (nextOpen) {
                                setInteractiveOpen(false);
                                void loadTemplates();
                            }
                        }}
                        className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50"
                    >
                        Templates
                    </button>
                </div>
            ) : null}

            {isWhatsApp && interactiveOpen ? (
                <div className="mb-3 space-y-3 rounded-lg border bg-muted/20 p-3">
                    <div className="flex items-center justify-between">
                        <p className="text-sm font-semibold">WhatsApp interactive message</p>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={sending}
                                onClick={() =>
                                    updateInteractiveDraft(() => ({
                                        body: '',
                                        options: ['', ''],
                                    }))
                                }
                                className="rounded px-2 py-1 text-sm text-muted-foreground hover:bg-muted"
                            >
                                Clear draft
                            </button>
                            <button
                                type="button"
                                disabled={sending}
                                onClick={() => setInteractiveOpen(false)}
                                className="rounded px-2 py-1 text-sm hover:bg-muted"
                            >
                                Close
                            </button>
                        </div>
                    </div>

                    <div className="flex gap-2">
                        <button
                            type="button"
                            disabled={sending}
                            aria-pressed={interactiveType === 'button'}
                            onClick={() => setInteractiveType('button')}
                            className={`rounded-md border px-3 py-2 text-sm ${
                                interactiveType === 'button'
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'hover:bg-muted'
                            }`}
                        >
                            Reply Buttons
                        </button>
                        <button
                            type="button"
                            disabled={sending}
                            aria-pressed={interactiveType === 'list'}
                            onClick={() => setInteractiveType('list')}
                            className={`rounded-md border px-3 py-2 text-sm ${
                                interactiveType === 'list'
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'hover:bg-muted'
                            }`}
                        >
                            List Message
                        </button>
                    </div>

                    <div className="space-y-1">
                        <label className="text-xs font-medium">Message body</label>
                        <textarea
                            rows={3}
                            value={interactiveBody}
                            maxLength={1024}
                            onChange={(event) =>
                                updateInteractiveDraft((current) => ({
                                    ...current,
                                    body: event.target.value,
                                }))
                            }
                            disabled={sending}
                            placeholder="What would you like the customer to choose?"
                            className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm"
                        />
                        <p className="text-right text-xs text-muted-foreground">
                            {Array.from(interactiveBody).length}/1024
                        </p>
                    </div>

                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-medium">
                                Options ({interactiveOptions.length}/{optionLimit})
                            </label>
                            <button
                                type="button"
                                disabled={sending || interactiveOptions.length >= optionLimit}
                                onClick={() =>
                                    updateInteractiveDraft((current) => ({
                                        ...current,
                                        options: [...current.options, ''],
                                    }))
                                }
                                className="text-xs font-medium text-primary disabled:opacity-40"
                            >
                                + Add option
                            </button>
                        </div>

                        {interactiveOptions.map((option, index) => (
                            <div key={index} className="flex items-center gap-2">
                                <input
                                    value={option}
                                    maxLength={titleLimit}
                                    disabled={sending}
                                    onChange={(event) => {
                                        const value = event.target.value;
                                        updateInteractiveDraft((current) => ({
                                            ...current,
                                            options: current.options.map((item, itemIndex) =>
                                                itemIndex === index ? value : item
                                            ),
                                        }));
                                    }}
                                    placeholder={`Option ${index + 1}`}
                                    className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm"
                                />
                                <button
                                    type="button"
                                    disabled={sending || interactiveOptions.length <= 1}
                                    onClick={() =>
                                        updateInteractiveDraft((current) => ({
                                            ...current,
                                            options: current.options.filter(
                                                (_, itemIndex) => itemIndex !== index
                                            ),
                                        }))
                                    }
                                    className="rounded-md border px-3 py-2 text-sm hover:bg-muted disabled:opacity-40"
                                    aria-label={`Remove option ${index + 1}`}
                                >
                                    ×
                                </button>
                            </div>
                        ))}
                    </div>

                    <p className="text-xs text-muted-foreground">
                        {interactiveType === 'button'
                            ? 'Up to 3 buttons. Each title can contain up to 20 characters.'
                            : 'Up to 10 list options. Each title can contain up to 24 characters.'}
                    </p>

                    <p className="text-xs text-muted-foreground">
                        Interactive messages can only be sent within 24 hours of the customer's latest message.
                    </p>

                    <button
                        type="button"
                        disabled={!interactiveCanSubmit || sending}
                        onClick={() => void submitInteractive()}
                        className="w-full rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {sending
                            ? 'Sending...'
                            : `Send ${interactiveType === 'button' ? 'reply buttons' : 'list message'}`}
                    </button>
                </div>
            ) : null}

            {isWhatsApp && templateOpen ? (
                <div className="mb-3 space-y-3 rounded-lg border bg-muted/20 p-3">
                    <div className="flex items-center justify-between gap-2">
                        <div>
                            <p className="text-sm font-semibold">Approved WhatsApp templates</p>
                            <p className="text-xs text-muted-foreground">
                                Approved templates can be used to start a conversation outside the 24-hour customer service window.
                            </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                            <button
                                type="button"
                                disabled={templateLoading || sending}
                                onClick={() => void loadTemplates()}
                                className="rounded px-2 py-1 text-xs text-primary hover:bg-muted disabled:opacity-50"
                            >
                                Refresh
                            </button>
                            <button
                                type="button"
                                disabled={sending}
                                onClick={() => setTemplateOpen(false)}
                                className="rounded px-2 py-1 text-xs hover:bg-muted"
                            >
                                Close
                            </button>
                        </div>
                    </div>

                    {templateLoading ? (
                        <p className="text-sm text-muted-foreground">Loading approved templates...</p>
                    ) : null}

                    {templateError ? (
                        <p role="alert" className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive">
                            {templateError}
                        </p>
                    ) : null}

                    {!templateLoading && !templateError && templates.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                            No approved templates were returned for this connected WhatsApp Business Account.
                        </p>
                    ) : null}

                    {templates.length > 0 ? (
                        <div className="space-y-3">
                            <div className="space-y-1">
                                <label className="text-xs font-medium" htmlFor="whatsapp-template-select">
                                    Choose a template
                                </label>
                                <select
                                    id="whatsapp-template-select"
                                    value={selectedTemplateKey}
                                    onChange={(event) => handleTemplateSelection(event.target.value)}
                                    disabled={templateLoading || sending}
                                    className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                                >
                                    <option value="">Select an approved template...</option>
                                    {templates.map((template) => (
                                        <option key={getTemplateKey(template)} value={getTemplateKey(template)}>
                                            {template.name} · {template.language} · {template.category}
                                            {!template.supported ? ' · Not supported in composer' : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {selectedTemplate ? (
                                <div className="space-y-3">
                                    <p className="text-xs text-muted-foreground">
                                        Category: {selectedTemplate.category} · Language: {selectedTemplate.language}
                                    </p>

                                    {!selectedTemplate.supported ? (
                                        <p role="alert" className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive">
                                            {selectedTemplate.unsupportedReason || 'This template format is not supported by the current composer.'}
                                        </p>
                                    ) : null}

                                    {selectedTemplate.requiredParameters.header.map((placeholder, index) => (
                                        <div key={`header-${index}`} className="space-y-1">
                                            <label className="text-xs font-medium">
                                                Header variable {index + 1} ({placeholder})
                                            </label>
                                            <input
                                                type="text"
                                                value={templateHeaderValues[index] ?? ''}
                                                maxLength={1024}
                                                disabled={sending || !selectedTemplate.supported}
                                                onChange={(event) => setTemplateHeaderValues((current) =>
                                                    current.map((value, itemIndex) => itemIndex === index ? event.target.value : value)
                                                )}
                                                placeholder={selectedTemplate.parameterExamples?.header?.[index]
                                                    ? `e.g. ${selectedTemplate.parameterExamples.header[index]}`
                                                    : `Enter value for {{${placeholder}}}`}
                                                className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                                            />
                                        </div>
                                    ))}

                                    {selectedTemplate.requiredParameters.body.map((placeholder, index) => (
                                        <div key={`body-${index}`} className="space-y-1">
                                            <label className="text-xs font-medium">
                                                Message variable {index + 1} ({placeholder})
                                            </label>
                                            <input
                                                type="text"
                                                value={templateBodyValues[index] ?? ''}
                                                maxLength={1024}
                                                disabled={sending || !selectedTemplate.supported}
                                                onChange={(event) => setTemplateBodyValues((current) =>
                                                    current.map((value, itemIndex) => itemIndex === index ? event.target.value : value)
                                                )}
                                                placeholder={selectedTemplate.parameterExamples?.body?.[index]
                                                    ? `e.g. ${selectedTemplate.parameterExamples.body[index]}`
                                                    : `Enter value for {{${placeholder}}}`}
                                                className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                                            />
                                        </div>
                                    ))}

                                    <div className="space-y-2 rounded-md border bg-background p-3">
                                        <p className="text-xs font-semibold text-muted-foreground">Message preview</p>
                                        {templatePreviewHeader ? (
                                            <p className="whitespace-pre-wrap break-words text-sm font-semibold">
                                                {templatePreviewHeader}
                                            </p>
                                        ) : null}
                                        <p className="whitespace-pre-wrap break-words text-sm">
                                            {templatePreviewBody}
                                        </p>
                                        {selectedTemplate.footerText ? (
                                            <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
                                                {selectedTemplate.footerText}
                                            </p>
                                        ) : null}
                                        {selectedTemplate.buttons?.length ? (
                                            <div className="space-y-1 border-t pt-2">
                                                {selectedTemplate.buttons.map((button, index) => (
                                                    <div
                                                        key={`${button.type}-${index}`}
                                                        className="rounded-md border px-3 py-2 text-center text-xs font-medium"
                                                    >
                                                        {button.text}
                                                    </div>
                                                ))}
                                            </div>
                                        ) : null}
                                    </div>

                                    <button
                                        type="button"
                                        disabled={!templateCanSubmit || sending}
                                        onClick={() => void submitTemplate()}
                                        className="w-full rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        {sending ? 'Sending...' : 'Send approved template'}
                                    </button>
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                </div>
            ) : null}

            <form
                onSubmit={(event) => {
                    event.preventDefault();

                    if (isWhatsApp && selectedFile) {
                        onSubmitMedia?.();
                    } else {
                        onSubmit?.();
                    }
                }}
                className="flex gap-2"
            >
                {isWhatsApp ? (
                    <label
                        className={`inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md border hover:bg-muted ${
                            disabled || sending ? 'pointer-events-none opacity-50' : ''
                        }`}
                        title="Attach WhatsApp media"
                    >
                        <Paperclip className="h-4 w-4" />
                        <input
                            type="file"
                            className="sr-only"
                            accept=".jpg,.jpeg,.png,.mp4,.aac,.m4a,.mp3,.amr,.ogg,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
                            disabled={disabled || sending}
                            onChange={(event) => {
                                onFileChange?.(event.target.files?.[0] ?? null);
                                event.currentTarget.value = '';
                            }}
                        />
                    </label>
                ) : null}

                <Input
                    placeholder={selectedFile ? 'Add an optional caption...' : placeholder}
                    value={reply}
                    onChange={(event) => onReplyChange?.(event.target.value)}
                    disabled={disabled || sending}
                    className="flex-1"
                />

                <Button
                    htmlType="submit"
                    disabled={
                        disabled ||
                        sending ||
                        (!reply.trim() && !(isWhatsApp && selectedFile))
                    }
                >
                    {sending
                        ? <Loader2 className="h-4 w-4 animate-spin" />
                        : <Send className="h-4 w-4" />}
                </Button>
            </form>
        </div>
    );
}

function MessageAttachments({
    attachments,
    platform,
    conversationId,
    messageId,
}: {
    attachments?: Message['attachments'];
    platform: string;
    conversationId: string;
    messageId: string;
}) {
    if (!attachments?.length) return null;

    return (
        <div className="mt-2 space-y-2">
            {attachments.map((attachment, index) => {
                const rawType = String(attachment.type ?? '').toLowerCase();

                if (platform === 'WhatsApp') {
                    if (attachment.reason === 'too_large') {
                        const maxMB = attachment.maxSize
                            ? Math.round(attachment.maxSize / (1024 * 1024) * 10) / 10
                            : null;
                        const actualMB = attachment.fileSize
                            ? Math.round(attachment.fileSize / (1024 * 1024) * 10) / 10
                            : null;
                        const mediaLabel =
                            rawType === 'video' ? 'video' :
                            rawType === 'image' ? 'image' :
                            rawType === 'audio' ? 'audio' :
                            rawType === 'sticker' ? 'sticker' :
                            'document';

                        return (
                            <div key={index} className="rounded-lg border border-dashed p-3 text-xs">
                                <p className="font-medium">
                                    {mediaLabel.charAt(0).toUpperCase() + mediaLabel.slice(1)} received, but too large to display.
                                </p>
                                <p className="mt-1 opacity-70">
                                    {actualMB !== null ? `File size: ${actualMB} MB. ` : ''}
                                    {maxMB !== null ? `WhatsApp limit: ${maxMB} MB. ` : ''}
                                    Ask the sender to share a smaller file or a download link.
                                </p>
                            </div>
                        );
                    }

                    if (!attachment.storageKey) {
                        return (
                            <div key={index} className="rounded-lg border border-dashed p-3 text-xs opacity-70">
                                WhatsApp attachment unavailable.
                            </div>
                        );
                    }

                    const mediaUrl = makeAppPath(
                        `/api/inbox/${encodeURIComponent(conversationId)}/whatsapp/media/${encodeURIComponent(messageId)}/${encodeURIComponent(attachment.storageKey)}`
                    );

                    const mimeType = attachment.mimeType || 'application/octet-stream';
                    const fileName = attachment.fileName || 'WhatsApp attachment';

                    if (rawType === 'image' || rawType === 'sticker') {
                        return (
                            <a
                                key={index}
                                href={mediaUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="block"
                            >
                                <img
                                    src={mediaUrl}
                                    alt={fileName}
                                    loading="lazy"
                                    className="max-h-72 max-w-full rounded-lg object-contain"
                                />
                            </a>
                        );
                    }

                    if (rawType === 'video') {
                        return (
                            <video
                                key={index}
                                controls
                                preload="metadata"
                                className="max-h-72 max-w-full rounded-lg"
                            >
                                <source src={mediaUrl} type={mimeType} />
                                Your browser does not support video playback.
                            </video>
                        );
                    }

                    if (rawType === 'audio') {
                        return (
                            <div key={index} className="rounded-lg border p-3">
                                <p className="mb-2 text-xs font-medium">
                                    {attachment.voice ? 'Voice message' : 'Audio message'}
                                </p>
                                <audio controls preload="metadata" className="max-w-full">
                                    <source src={mediaUrl} type={mimeType} />
                                    Your browser does not support audio playback.
                                </audio>
                            </div>
                        );
                    }

                    return (
                        <a
                            key={index}
                            href={mediaUrl}
                            className="flex items-center gap-2 rounded-lg border p-3 text-sm hover:bg-muted"
                        >
                            <ExternalLink className="h-4 w-4 shrink-0" />
                            <span className="break-all">{fileName}</span>
                        </a>
                    );
                }

                // Preserve the existing Instagram attachment behavior.
                const normalized = normalizeInstagramAttachment(
                    attachment as unknown as Record<string, unknown>
                );
                const mediaUrl = normalized.url;
                const isOneTime =
                    rawType.includes('ephemeral') ||
                    rawType.includes('one_time') ||
                    rawType.includes('view_once');

                if (isOneTime) {
                    return (
                        <div key={index} className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                            This one-time photo or video can’t be shown on this platform.
                        </div>
                    );
                }

                if (!mediaUrl && !normalized.permalink) {
                    return (
                        <div key={index} className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                            Instagram media
                        </div>
                    );
                }

                return (
                    <a
                        key={index}
                        href={normalized.permalink || mediaUrl || '#'}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2 rounded-lg border p-3 text-sm hover:bg-muted"
                    >
                        <ExternalLink className="h-4 w-4" />
                        {normalized.permalink
                            ? 'Open on Instagram'
                            : `Open Instagram ${normalized.type} attachment`}
                    </a>
                );
            })}
        </div>
    );
}

type Conversation = {
    id: string;
    contactName: string;
    contactId: string;
    channelId: string;
    moreDetails?: unknown;
    platform: string;
    lastMessage: string;
    lastMessageAt: string | null;
    createdAt?: string | null;
    avatar: string;
    unread: boolean;
};

function instagramRecipientId(conversation: Conversation): string {
    const details = conversation.moreDetails as { platformInfo?: { recipientId?: string } } | null;
    return details?.platformInfo?.recipientId || conversation.contactId;
}

function timestampValue(value?: string | null): number {
    if (!value) return 0;
    const normalized = value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
    const timestamp = Date.parse(normalized);
    return Number.isNaN(timestamp) ? 0 : timestamp;
}

const WhatsAppIcon = (props: React.SVGProps<SVGSVGElement>) => (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
        <path d="M.052 24l1.688-6.164a11.91 11.91 0 01-1.74-6.36C.002 5.075 5.373 0 12.002 0s11.998 5.074 11.998 11.474c0 6.4-5.372 11.475-11.998 11.475a11.859 11.859 0 01-5.94-1.542L.052 24zm6.65-3.666a9.888 9.888 0 0011.082-9.556c0-5.473-4.437-9.91-9.91-9.91-5.473 0-9.91 4.437-9.91 9.91a9.89 9.89 0 003.834 7.62l-1.12 4.09 4.2-1.074zM12.002 2.148c4.34 0 7.864 3.525 7.864 7.864s-3.524 7.864-7.864 7.864-7.864-3.525-7.864-7.864c0-2.12.842-4.045 2.215-5.48a7.765 7.765 0 015.65-2.384zm-3.097 2.922c-.15-.002-.325.042-.47.27-.144.228-.48.77-.582.92-.102.148-.204.168-.346.102-.143-.064-1.012-.468-1.928-1.19a6.685 6.685 0 01-1.39-1.623c-.144-.246-.072-.38.06-.504.12-.11.264-.288.396-.432.108-.12.144-.204.216-.348.072-.143.036-.264-.012-.348-.05-.084-.468-.996-.636-1.356-.156-.324-.312-.276-.432-.282-.11-.006-.24-.006-.372-.006-.131 0-.347.042-.522.282-.174.24-.66.636-.66 1.542 0 .906.672 1.782.768 1.902.096.12 1.32 2.016 3.204 2.82.42.18.768.288 1.032.372.432.144.828.12 1.14.072.36-.06.996-.528 1.14-1.032.143-.504.143-.924.108-1.008-.036-.084-.144-.132-.3-.216z" />
    </svg>
);

const PlatformIcon = ({ platform }: { platform: string }) => {
    const props = { className: "h-4 w-4" };
    if (platform === 'Twitter') return <Twitter {...props} className="text-blue-400" />;
    if (platform === 'Facebook') return <Facebook {...props} className="text-blue-600" />;
    if (platform === 'LinkedIn') return <Linkedin {...props} className="text-blue-700" />;
    if (platform === 'WhatsApp') return <WhatsAppIcon className="h-4 w-4 text-green-500" />;
    return null;
};

export default function ConversationPage() {
    const params = useParams();
    const router = useRouter();
    const conversationId = params.id as string;

    const [conversation, setConversation] = React.useState<Conversation | null>(null);
    const [messages, setMessages] = React.useState<Message[]>([]);
    const [reply, setReply] = React.useState('');
    const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
    const [replyingTo, setReplyingTo] = React.useState<Message | null>(null);
    const [loading, setLoading] = React.useState(true);
    const [messagesLoading, setMessagesLoading] = React.useState(true);
    const [sending, setSending] = React.useState(false);
    const [olderCursor, setOlderCursor] = React.useState<string | null>(null);
    const [newerCursor, setNewerCursor] = React.useState<string | null>(null);
    const [loadingOlder, setLoadingOlder] = React.useState(false);
    const [contactInfoOpen, setContactInfoOpen] = React.useState(false);
    const [trashConfirmationOpen, setTrashConfirmationOpen] = React.useState(false);
    const [conversationActionPending, setConversationActionPending] = React.useState(false);
    const [whatsappUsernameEditing, setWhatsappUsernameEditing] = React.useState(false);
    const [whatsappUsernameDraft, setWhatsappUsernameDraft] = React.useState('');
    const [whatsappUsernameSaving, setWhatsappUsernameSaving] = React.useState(false);

    const messagesContainerRef = React.useRef<HTMLDivElement>(null);
    const topSentinelRef = React.useRef<HTMLDivElement>(null);
    const loadingOlderRef = React.useRef(false);
    const topLoadArmedRef = React.useRef(true);
    const isAtBottomRef = React.useRef(true);
    const { toast } = useToast();

    const performInboxAction = async (
        action: 'archive' | 'unarchive' | 'markUnread' | 'moveToTrash' | 'restoreFromTrash',
        successTitle: string,
    ) => {
        if (!conversation) return;

        setConversationActionPending(true);
        try {
            const updated = await updateConversationInboxAction(conversation.id, action);
            setConversation(updated as Conversation);
            window.dispatchEvent(new Event('neup:inbox-refresh'));
            toast({ title: successTitle });

            if (action !== 'markUnread') {
                router.push('/inbox');
            }
        } catch (error) {
            toast({
                title: 'Could not update conversation',
                description: error instanceof Error ? error.message : 'Please try again.',
                variant: 'destructive',
            });
        } finally {
            setConversationActionPending(false);
        }
    };

    React.useEffect(() => {
        const fetchConversation = async () => {
            try {
                const conversationData = await getConversationAction(conversationId);
                if (conversationData) {
                    setConversation(conversationData as Conversation);
                }
                setLoading(false);
            } catch (error) {
                console.error('Error fetching conversation:', error);
                setLoading(false);
            }
        };

        fetchConversation();
    }, [conversationId]);

    React.useEffect(() => {
        if (conversationId && conversation) {
            let active = true;

            const fetchMessages = async () => {
                setMessagesLoading(true);
                if (conversation?.platform === 'Instagram') {
                    try {
                    const msgs = await listConversationMessagesAction(conversationId);
                    if (active) {
                        const sortedMessages = [...msgs]
                            .sort((a, b) => timestampValue(a.messageTime) - timestampValue(b.messageTime))
                            .map((message) => ({
                                id: message.id,
                                text: message.content ?? '',
                                sender: message.direction === 'sent' || message.direction === 'system' ? 'agent' as const : 'user' as const,
                                timestamp: message.messageTime ?? null,
                                status: getWhatsAppMessageStatus(message),
                            }));
                        setMessages(sortedMessages);
                        setOlderCursor((conversation.moreDetails as any)?.fetchState?.olderCursor ?? '');
                        setNewerCursor((conversation.moreDetails as any)?.fetchState?.newerCursor ?? '');
                        const timestamps = sortedMessages.map((message) => message.timestamp).filter(Boolean) as string[];
                        if (timestamps.length) {
                            void updateConversationFetchMetadataAction(conversationId, {
                                messageSince: timestamps[0],
                                messageUpto: timestamps[timestamps.length - 1],
                            });
                        }
                    }
                    } finally {
                        if (active) setMessagesLoading(false);
                    }
                    return;
                }

                try {
                    const msgs = await listConversationMessagesAction(conversationId);
                    if (active) {
                        setMessages(msgs.map((message) => ({
                            id: message.id,
                            text: message.content,
                            sender: message.direction === 'sent' || message.direction === 'system' ? 'agent' : 'user',
                            timestamp: message.messageTime,
                            status: getWhatsAppMessageStatus(message),
                            attachments: (message.platformInfo as { attachments?: Message['attachments'] } | null)?.attachments,
                            interactive: (message.platformInfo as { interactive?: Message['interactive'] } | null)?.interactive,
                            template: (message.platformInfo as { template?: Message['template'] } | null)?.template,
                        })));
                        setOlderCursor((conversation.moreDetails as any)?.fetchState?.olderCursor ?? '');
                        setNewerCursor((conversation.moreDetails as any)?.fetchState?.newerCursor ?? '');
                    }
                } finally {
                    if (active) setMessagesLoading(false);
                }
            };

            if (isAtBottomRef.current) void fetchMessages();
            const interval = window.setInterval(() => {
                if (isAtBottomRef.current) void fetchMessages();
            }, 5000);

            return () => {
                active = false;
                window.clearInterval(interval);
            };
        }
    }, [conversationId, conversation]);

    const handleMessagesScroll = async (event: React.UIEvent<HTMLDivElement>, preservePosition = false) => {
        const element = event.currentTarget;
        const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
        if (!preservePosition) {
            isAtBottomRef.current = atBottom;
            if (element.scrollTop > 48) topLoadArmedRef.current = true;
        }
        if (atBottom && newerCursor !== null && !loadingOlder) void handleMessagesEnd();
        if (element.scrollTop > 48 || loadingOlder || loadingOlderRef.current || !conversation) return;
        loadingOlderRef.current = true;

        const previousHeight = element.scrollHeight;
        setLoadingOlder(true);
        try {
            const oldestStored = messages[0]?.timestamp;
            if (conversation.platform !== 'Instagram' && oldestStored) {
                const dbMessages = await getOlderMessagesFromDatabase(conversationId, oldestStored);
                if (dbMessages.length) {
                    setMessages((current) => [...dbMessages.map((message) => ({ id: message.id, text: message.content, sender: message.direction === 'sent' || message.direction === 'system' ? 'agent' as const : 'user' as const, timestamp: message.messageTime, status: getWhatsAppMessageStatus(message), attachments: (message.platformInfo as any)?.attachments, interactive: (message.platformInfo as any)?.interactive, template: (message.platformInfo as any)?.template })), ...current]);
                    requestAnimationFrame(() => { element.scrollTop += element.scrollHeight - previousHeight; });
                    return;
                }
            }
            const result = conversation.platform === 'Instagram'
                ? await fetch(makeAppPath(`/api/inbox/${conversationId}/instagram/older?before=${encodeURIComponent(messages[0]?.timestamp ?? '')}&cursor=${encodeURIComponent(olderCursor ?? '')}`)).then((response) => response.json())
                : await getOlderFacebookMessages({ localConversationId: conversationId, cursor: olderCursor ?? undefined });
            const olderMessages = [...(result?.messages?.data ?? [])].sort((a: any, b: any) =>
                timestampValue(a.created_time ?? a.messageTime) - timestampValue(b.created_time ?? b.messageTime)
            );
            setMessages((current) => [
                ...olderMessages.map((message) => ({
                    id: message.id,
                    text: message.content ?? message.message ?? '',
                    sender: message.direction
                        ? (message.direction === 'sent' || message.direction === 'system' ? 'agent' as const : 'user' as const)
                        : (message.from?.id === conversation.channelId ? 'agent' as const : 'user' as const),
                    timestamp: message.messageTime ?? message.created_time ?? null,
                    attachments: message.platformInfo?.attachments ?? message.attachments?.data,
                    replyTo: message.reply_to ? { id: message.reply_to.id, text: message.reply_to.message ?? '' } : undefined,
                })),
                ...current.filter((currentMessage) => !olderMessages.some((message) => message.id === currentMessage.id)),
            ]);
            setOlderCursor(result?.messages?.paging?.next ?? null);
            const oldest = olderMessages[0]?.created_time ?? olderMessages[0]?.messageTime;
            if (oldest) {
                void updateConversationFetchMetadataAction(conversationId, {
                    messageSince: oldest,
                    ...(result?.messages?.paging?.next ? {} : { firstMessageOn: oldest }),
                });
            }
            requestAnimationFrame(() => {
                element.scrollTop += element.scrollHeight - previousHeight;
            });
        } finally {
            setLoadingOlder(false);
            loadingOlderRef.current = false;
        }
    };

    const handleMessagesEnd = async () => {
        if (!conversation || newerCursor === null || loadingOlder) return;
        setLoadingOlder(true);
        try {
            const newest = messages[messages.length - 1]?.timestamp;
            if (newest) {
                const dbMessages = await getNewerMessagesFromDatabase(conversationId, newest);
                if (dbMessages.length) {
                    setMessages((current) => [...current, ...dbMessages.map((message) => ({ id: message.id, text: message.content, sender: message.direction === 'sent' || message.direction === 'system' ? 'agent' as const : 'user' as const, timestamp: message.messageTime, status: getWhatsAppMessageStatus(message), attachments: (message.platformInfo as any)?.attachments, interactive: (message.platformInfo as any)?.interactive, template: (message.platformInfo as any)?.template }))]);
                    return;
                }
            }
            const result = conversation.platform === 'Facebook'
                ? await getNewerFacebookMessages({ localConversationId: conversationId, cursor: newerCursor })
                : await getNewerInstagramMessages({ localConversationId: conversationId, cursor: newerCursor });
            const newerMessages = result?.messages?.data ?? [];
            setMessages((current) => [...current, ...newerMessages.map((message: any) => ({
                id: message.id,
                text: message.message ?? '',
                sender: message.from?.id === conversation.channelId ? 'agent' as const : 'user' as const,
                timestamp: message.created_time ?? null,
                attachments: message.attachments?.data,
            })).filter((message: any) => !current.some((item) => item.id === message.id))]);
            setNewerCursor(result?.messages?.paging?.previous ?? null);
        } finally { setLoadingOlder(false); }
    };

    React.useEffect(() => {
        const sentinel = topSentinelRef.current;
        const container = messagesContainerRef.current;
        if (!sentinel || !container || !conversation) return;
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting && container.scrollTop <= 48 && topLoadArmedRef.current && !loadingOlder && !messagesLoading) {
                topLoadArmedRef.current = false;
                void handleMessagesScroll({ currentTarget: container } as React.UIEvent<HTMLDivElement>);
            }
        }, { root: container, threshold: 1 });
        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [conversation, loadingOlder, messagesLoading, olderCursor]);

    React.useEffect(() => {
        const element = messagesContainerRef.current;
        if (!element || messagesLoading || loadingOlder || !olderCursor || messages.length === 0) return;

        // A short conversation may not produce a scroll event at all. Keep pulling
        // older pages until the pane can scroll or the API reports its beginning.
        if (element.scrollHeight <= element.clientHeight + 1) {
            isAtBottomRef.current = false;
            void handleMessagesScroll({ currentTarget: element } as React.UIEvent<HTMLDivElement>, true);
        }
    }, [messages, messagesLoading, loadingOlder, olderCursor]);

    // Auto-scroll to bottom
    React.useEffect(() => {
        const element = messagesContainerRef.current;
        if (element && isAtBottomRef.current) {
            element.scrollTop = element.scrollHeight;
        }
    }, [messages]);

    const handleSendMedia = async () => {
        if (
            !conversation ||
            conversation.platform !== 'WhatsApp' ||
            !selectedFile
        ) {
            return;
        }

        const currentFile = selectedFile;
        const currentCaption = reply.trim();

        const formData = new FormData();
        formData.append('file', currentFile);
        formData.append('caption', currentCaption);

        setSending(true);

        try {
            const response = await fetch(
                makeAppPath(
                    `/api/inbox/${encodeURIComponent(conversationId)}/whatsapp/media/send`
                ),
                {
                    method: 'POST',
                    body: formData,
                },
            );

            const result = await response.json();

            if (!response.ok || !result.success || !result.message) {
                throw new Error(result.error || 'Failed to send WhatsApp media.');
            }

            const savedMessage = result.message;

            setMessages((current) => [
                ...current,
                {
                    id: savedMessage.id,
                    text: savedMessage.content || '',
                    sender: 'agent',
                    timestamp: savedMessage.messageTime,
                    status: 'sent',
                    attachments: savedMessage.platformInfo?.attachments,
                },
            ]);

            setConversation((current) => current
                ? {
                    ...current,
                    lastMessage: currentCaption || currentFile.name,
                    lastMessageAt: savedMessage.messageTime,
                    unread: false,
                }
                : current
            );

            setReply('');
            setSelectedFile(null);
            setReplyingTo(null);
        } catch (error) {
            toast({
                title: 'Failed to send media',
                description: error instanceof Error
                    ? error.message
                    : 'An unknown error occurred.',
                variant: 'destructive',
            });
        } finally {
            setSending(false);
        }
    };

    const handleSendTemplate = async (draft: {
        name: string;
        language: string;
        parameters: { header: string[]; body: string[] };
    }): Promise<boolean> => {
        if (!conversation || conversation.platform !== 'WhatsApp') return false;

        setSending(true);

        try {
            const response = await fetch(
                makeAppPath(`/api/inbox/${encodeURIComponent(conversationId)}/whatsapp/templates/send`),
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(draft),
                }
            );

            const result = await response.json();
            if (!response.ok || !result.success || !result.message) {
                throw new Error(result.error || 'Failed to send WhatsApp template.');
            }

            const savedMessage = result.message;
            const template = savedMessage.platformInfo?.template as Message['template'];
            const preview = savedMessage.content || template?.bodyText || `Template: ${draft.name}`;

            setMessages((current) => [
                ...current,
                {
                    id: savedMessage.id,
                    text: preview,
                    sender: 'agent',
                    timestamp: savedMessage.messageTime,
                    status: 'sent',
                    template,
                },
            ]);

            setConversation((current) => current
                ? {
                    ...current,
                    lastMessage: preview,
                    lastMessageAt: savedMessage.messageTime,
                    unread: false,
                }
                : current
            );

            setReplyingTo(null);
            return true;
        } catch (error) {
            toast({
                title: 'Failed to send WhatsApp template',
                description: error instanceof Error
                    ? error.message
                    : 'An unknown error occurred.',
                variant: 'destructive',
            });
            return false;
        } finally {
            setSending(false);
        }
    };

    const handleSendInteractive = async (draft: {
        type: 'button' | 'list';
        body: string;
        options: string[];
    }): Promise<boolean> => {
        if (!conversation || conversation.platform !== 'WhatsApp') return false;

        setSending(true);

        try {
            const response = await fetch(
                makeAppPath(
                    `/api/inbox/${encodeURIComponent(conversationId)}/whatsapp/interactive/send`
                ),
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(draft),
                }
            );

            const result = await response.json();

            if (!response.ok || !result.success || !result.message) {
                throw new Error(result.error || 'Failed to send interactive WhatsApp message.');
            }

            const savedMessage = result.message;

            setMessages((current) => [
                ...current,
                {
                    id: savedMessage.id,
                    text: savedMessage.content || draft.body,
                    sender: 'agent',
                    timestamp: savedMessage.messageTime,
                    status: 'sent',
                    interactive: savedMessage.platformInfo?.interactive as Message['interactive'],
                },
            ]);

            setConversation((current) => current
                ? {
                    ...current,
                    lastMessage: draft.body,
                    lastMessageAt: savedMessage.messageTime,
                    unread: false,
                }
                : current
            );

            setReplyingTo(null);
            return true;
        } catch (error) {
            toast({
                title: 'Failed to send interactive message',
                description: error instanceof Error
                    ? error.message
                    : 'An unknown error occurred.',
                variant: 'destructive',
            });
            return false;
        } finally {
            setSending(false);
        }
    };

    const handleSendReply = async () => {
        if (!reply.trim() || !conversation) return;

        setSending(true);

        // Optimistically add message to UI
        const tempId = `temp_${Date.now()}`;
        const newMessage: Message = {
            id: tempId,
            text: reply,
            sender: 'agent',
            timestamp: new Date().toISOString()
        };
        setMessages(prev => [...prev, newMessage]);
        const currentReply = reply;
        setReply('');

        const result = await sendReplyAction(
            conversation.platform,
            conversation.channelId,
            conversation.platform === 'Instagram' ? instagramRecipientId(conversation) : conversation.contactId,
            currentReply,
            undefined,
            undefined,
            undefined,
            replyingTo?.id,
            conversationId
        );

        setSending(false);
        setReplyingTo(null);

        if (result.success && result.messageId && conversation) {
            if (conversation.platform !== 'Facebook' && conversation.platform !== 'Instagram') {
                const saved = await recordOutgoingMessageAction({
                    conversationId,
                    channelId: conversation.channelId,
                    contactId: conversation.contactId,
                    contactName: conversation.contactName,
                    platform: conversation.platform,
                    text: currentReply,
                    avatar: conversation.avatar,
                    platformMessageId: result.messageId,
                });
                if (saved.conversation) {
                    setConversation(saved.conversation as Conversation);
                }
                if (saved.message) {
                    setMessages((prev) => prev.filter((message) => message.id !== tempId));
                }
            } else {
                setMessages((prev) => prev.filter((message) => message.id !== tempId));
            }
        } else {
            toast({
                title: 'Failed to send message',
                description: result.error || 'An unknown error occurred.',
                variant: 'destructive'
            });
            // Remove optimistic message on failure
            setMessages(prev => prev.filter(m => m.id !== tempId));
            setReply(currentReply);
        }
    };

    if (loading) {
        return <ConversationSkeleton />;
    }

    if (!conversation) {
        return (
            <div className="flex h-full min-h-0 flex-col">
                <div className="flex min-h-0 flex-1 items-center justify-center bg-muted/20 p-6">
                    <div className="text-center space-y-2">
                        <h2 className="text-xl font-semibold">Conversation not found</h2>
                        <p className="text-muted-foreground">This conversation may have been deleted.</p>
                    </div>
                </div>
                <ConversationComposer disabled placeholder="Conversation unavailable" />
            </div>
        );
    }

    const inboxFolder = (conversation.moreDetails as { inboxFilter?: string } | null)?.inboxFilter;
    const isArchived = inboxFolder === 'archived';
    const isTrashed = inboxFolder === 'trash';
    const folderAction = isTrashed ? 'restoreFromTrash' : isArchived ? 'unarchive' : 'archive';
    const folderActionLabel = isTrashed
        ? 'Restore from Trash'
        : isArchived
            ? 'Unarchive Conversation'
            : 'Archive Conversation';
    const conversationDetails = conversation.moreDetails as {
        platformInfo?: { username?: string; recipientId?: string; conversationId?: string };
        whatsappProfile?: { username?: string; manualUsername?: string; phoneNumber?: string; userId?: string };
    } | null;
    const platformInfo = conversationDetails?.platformInfo;
    const isWhatsApp = conversation.platform.toLowerCase() === 'whatsapp';
    const whatsappProfileUsername = isWhatsApp
        ? (conversationDetails?.whatsappProfile?.username || platformInfo?.username)?.replace(/^@+/, '')
        : undefined;
    const whatsappManualUsername = isWhatsApp
        ? conversationDetails?.whatsappProfile?.manualUsername?.replace(/^@+/, '')
        : undefined;
    const whatsappUsername = whatsappManualUsername || whatsappProfileUsername;
    const whatsappDisplayName = isWhatsApp && whatsappManualUsername
        ? `@${whatsappManualUsername}`
        : conversation.contactName;
    const headerWhatsAppUsername = whatsappManualUsername && whatsappProfileUsername &&
        whatsappManualUsername !== whatsappProfileUsername
        ? whatsappProfileUsername
        : whatsappUsername;
    const whatsappNameFallback = conversation.contactName?.trim() ?? '';
    const whatsappAvatarSource = whatsappUsername || (
        whatsappNameFallback && !/^(?:WhatsApp User(?:\s+\d+)?|Unknown User|\+?[\d\s().-]+)$/i.test(whatsappNameFallback)
            ? whatsappNameFallback
            : ''
    );
    const whatsappAvatarInitial = isWhatsApp
        ? whatsappAvatarSource.replace(/^@+/, '').match(/[\p{L}\p{N}]/u)?.[0]?.toLocaleUpperCase()
        : undefined;
    const whatsappPhoneNumber = isWhatsApp
        ? conversationDetails?.whatsappProfile?.phoneNumber || (/^\+?\d+$/.test(conversation.contactId) ? conversation.contactId : undefined)
        : undefined;
    const saveWhatsAppUsername = async () => {
        if (!conversation || whatsappUsernameSaving) return;
        const normalizedDraft = whatsappUsernameDraft.trim().replace(/^@+/, '');
        setWhatsappUsernameSaving(true);
        try {
            const updated = await updateWhatsAppUsernameAction(conversation.id, whatsappUsernameDraft);
            setConversation(updated as Conversation);
            setWhatsappUsernameEditing(false);
            window.dispatchEvent(new Event('neup:inbox-refresh'));
            toast({ title: normalizedDraft ? 'WhatsApp username saved' : 'WhatsApp username cleared' });
        } catch (error) {
            toast({
                title: 'Could not save WhatsApp username',
                description: error instanceof Error ? error.message : 'Please try again.',
                variant: 'destructive',
            });
        } finally {
            setWhatsappUsernameSaving(false);
        }
    };
    const lastActivity = conversation.lastMessageAt && !Number.isNaN(Date.parse(conversation.lastMessageAt))
        ? formatDistanceToNow(new Date(conversation.lastMessageAt), { addSuffix: true })
        : 'No activity recorded';
    const createdAt = conversation.createdAt && !Number.isNaN(Date.parse(conversation.createdAt))
        ? formatDistanceToNow(new Date(conversation.createdAt), { addSuffix: true })
        : 'Not available';

    return (
        <div className="flex h-full min-h-0 flex-col">
            {/* Header */}
            <div className="sticky top-16 z-20 shrink-0 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
                <div className="flex items-center justify-between p-4">
                    <div className="flex items-center gap-3">
                        <Avatar className="h-10 w-10" role="img" aria-label={`${conversation.contactName} profile photo unavailable`}>
                            <AvatarFallback style={{ backgroundColor: 'hsl(var(--muted))', color: 'hsl(var(--muted-foreground))' }}>
                                {isWhatsApp
                                    ? whatsappAvatarInitial || <UserRound className="h-5 w-5" aria-hidden="true" />
                                    : conversation.avatar}
                            </AvatarFallback>
                        </Avatar>
                        <div>
                            <h2 className="font-semibold">{whatsappDisplayName}</h2>
                            <div className="text-sm text-muted-foreground flex items-center gap-2">
                                <PlatformIcon platform={conversation.platform} />
                                <span>{conversation.platform}</span>
                                {headerWhatsAppUsername && whatsappDisplayName !== `@${headerWhatsAppUsername}` ? (
                                    <span className="truncate">· @{headerWhatsAppUsername}</span>
                                ) : null}
                            </div>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <WhatsAppVoiceCallButton
                            conversationId={conversation.id}
                            contactName={whatsappDisplayName}
                            disabled={!isWhatsApp}
                        />
                        <Button type="ghost" variant="tertiary" size="icon" disabled aria-label="Video calling is not available" title="Video calling is not available">
                            <Video className="h-4 w-4" />
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button type="ghost" variant="tertiary" size="icon" aria-label="Conversation options">
                                    <MoreVertical className="h-4 w-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => setContactInfoOpen(true)}>
                                    <Info className="h-4 w-4 mr-2" />
                                    Contact Info
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    disabled={conversationActionPending}
                                    onSelect={() => void performInboxAction(
                                        folderAction,
                                        isTrashed ? 'Conversation restored' : isArchived ? 'Conversation unarchived' : 'Conversation archived',
                                    )}
                                >
                                    {folderActionLabel}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    disabled={conversationActionPending}
                                    onSelect={() => void performInboxAction('markUnread', 'Conversation marked as unread')}
                                >
                                    Mark as Unread
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    className="text-destructive"
                                    disabled={conversationActionPending || isTrashed}
                                    onSelect={() => setTrashConfirmationOpen(true)}
                                >
                                    {isTrashed ? 'Already in Trash' : 'Delete Conversation'}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
            </div>

            <Dialog open={contactInfoOpen} onOpenChange={setContactInfoOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Contact Info</DialogTitle>
                        <DialogDescription>
                            {isWhatsApp
                                ? 'WhatsApp profile details and local display settings.'
                                : 'Profile and conversation details.'}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex items-center gap-3 rounded-xl border p-4">
                        <Avatar className="h-12 w-12" role="img" aria-label={`${conversation.contactName} profile photo unavailable`}>
                            <AvatarFallback style={{ backgroundColor: 'hsl(var(--muted))', color: 'hsl(var(--muted-foreground))' }}>
                                {isWhatsApp
                                    ? whatsappAvatarInitial || <UserRound className="h-6 w-6" aria-hidden="true" />
                                    : conversation.avatar}
                            </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                            <p className="truncate font-medium">{whatsappDisplayName}</p>
                            {isWhatsApp && whatsappManualUsername ? (
                                <p className="text-sm text-muted-foreground">Local display username</p>
                            ) : whatsappProfileUsername || platformInfo?.username ? (
                                <p className="truncate text-sm text-muted-foreground">
                                    @{whatsappProfileUsername || platformInfo?.username}
                                </p>
                            ) : (
                                <p className="text-sm text-muted-foreground">{conversation.platform} contact</p>
                            )}
                            {isWhatsApp ? (
                                <p className="text-xs text-muted-foreground">Profile photo unavailable</p>
                            ) : null}
                        </div>
                    </div>
                    <dl className="grid gap-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
                        <dt className="text-muted-foreground">{isWhatsApp ? (whatsappPhoneNumber ? 'Phone number' : 'WhatsApp ID') : 'Contact ID'}</dt>
                        <dd className="break-all font-medium">{whatsappPhoneNumber || conversation.contactId}</dd>
                        {isWhatsApp ? <>
                            <dt className="flex items-center justify-between gap-2 text-muted-foreground">
                                <span>WhatsApp username</span>
                                {!whatsappUsernameEditing ? (
                                    <Button
                                        type="ghost"
                                        variant="tertiary"
                                        size="sm"
                                        className="h-7 px-2"
                                        aria-label="Edit WhatsApp username"
                                        onClick={() => {
                                            setWhatsappUsernameDraft(whatsappManualUsername || '');
                                            setWhatsappUsernameEditing(true);
                                        }}
                                    >
                                        {whatsappManualUsername ? 'Edit' : 'Add'}
                                    </Button>
                                ) : null}
                            </dt>
                            <dd className="min-w-0 break-all">
                                {whatsappUsernameEditing ? (
                                    <div className="flex min-w-0 items-center gap-2">
                                        <Input
                                            value={whatsappUsernameDraft}
                                            onChange={(event) => setWhatsappUsernameDraft(event.target.value)}
                                            onKeyDown={(event) => {
                                                if (event.key === 'Enter') void saveWhatsAppUsername();
                                                if (event.key === 'Escape') setWhatsappUsernameEditing(false);
                                            }}
                                            placeholder="e.g. john_smith"
                                            aria-label="WhatsApp username"
                                            autoFocus
                                            className="h-8 min-w-0"
                                        />
                                        <Button
                                            type="ghost"
                                            variant="tertiary"
                                            size="icon"
                                            className="h-8 w-8 shrink-0"
                                            disabled={whatsappUsernameSaving}
                                            aria-label="Save WhatsApp username"
                                            onClick={() => void saveWhatsAppUsername()}
                                        >
                                            <Check className="h-4 w-4" />
                                        </Button>
                                        <Button
                                            type="ghost"
                                            variant="tertiary"
                                            size="icon"
                                            className="h-8 w-8 shrink-0"
                                            disabled={whatsappUsernameSaving}
                                            aria-label="Cancel editing username"
                                            onClick={() => setWhatsappUsernameEditing(false)}
                                        >
                                            <X className="h-4 w-4" />
                                        </Button>
                                    </div>
                                ) : whatsappUsername ? `@${whatsappUsername}` : 'Not set'}
                                {!whatsappUsernameEditing && whatsappManualUsername ? (
                                    <div className="mt-1 space-y-1 text-xs text-muted-foreground">
                                        <p>This is a local display value. It does not change the user’s WhatsApp account username.</p>
                                        {whatsappProfileUsername && whatsappProfileUsername !== whatsappManualUsername ? (
                                            <p>WhatsApp profile username: @{whatsappProfileUsername}</p>
                                        ) : null}
                                    </div>
                                ) : null}
                                {whatsappUsernameEditing ? (
                                    <p className="mt-1 text-xs text-muted-foreground">This saves a local display value only; it does not change the user’s WhatsApp account username. Enter the username with or without @.</p>
                                ) : null}
                            </dd>
                        </> : null}
                        {isWhatsApp && conversationDetails?.whatsappProfile?.userId ? <>
                            <dt className="text-muted-foreground">Business scoped user ID</dt>
                            <dd className="break-all">{conversationDetails.whatsappProfile.userId}</dd>
                        </> : null}
                        {platformInfo?.recipientId ? <>
                            <dt className="text-muted-foreground">Profile ID</dt>
                            <dd className="break-all">{platformInfo.recipientId}</dd>
                        </> : null}
                        {platformInfo?.conversationId ? <>
                            <dt className="text-muted-foreground">Platform conversation</dt>
                            <dd className="break-all">{platformInfo.conversationId}</dd>
                        </> : null}
                        <dt className="text-muted-foreground">Platform</dt>
                        <dd>{conversation.platform}</dd>
                        <dt className="text-muted-foreground">Last activity</dt>
                        <dd>{lastActivity}</dd>
                        <dt className="text-muted-foreground">Conversation started</dt>
                        <dd>{createdAt}</dd>
                        <dt className="text-muted-foreground">Conversation ID</dt>
                        <dd className="break-all">{conversation.id}</dd>
                    </dl>
                </DialogContent>
            </Dialog>

            <AlertDialog open={trashConfirmationOpen} onOpenChange={setTrashConfirmationOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Move conversation to Trash?</AlertDialogTitle>
                        <AlertDialogDescription>
                            “{conversation.contactName}” will leave the active inbox. You can still find it in Trash and restore it later.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={conversationActionPending}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            disabled={conversationActionPending}
                            onClick={() => void performInboxAction('moveToTrash', 'Conversation moved to Trash')}
                        >
                            Move to Trash
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Messages */}
            <div ref={messagesContainerRef} onScroll={handleMessagesScroll} className="relative min-h-0 flex-1 overflow-y-auto p-6 space-y-4 bg-muted/20">
                <div ref={topSentinelRef} className="h-px w-full" aria-hidden="true" />
                {loadingOlder ? <MessageSkeletons count={2} /> : null}
                {messagesLoading && messages.length === 0 ? <MessageSkeletons /> : messages.length === 0 ? (
                    <div className="flex items-center justify-center h-full">
                        <p className="text-muted-foreground">No messages yet. Start the conversation!</p>
                    </div>
                ) : (
                    messages.map((msg, index) => (
                        <div
                            key={`${msg.id}-${msg.timestamp ?? 'no-time'}-${index}`}
                            className={`flex items-end gap-3 ${msg.sender === 'agent' ? 'justify-end' : ''}`}
                        >
                            {msg.sender === 'user' && (
                                <Avatar className="h-8 w-8" role="img" aria-label={`${conversation.contactName} profile photo unavailable`}>
                                    <AvatarFallback style={{ backgroundColor: 'hsl(var(--muted))', color: 'hsl(var(--muted-foreground))' }}>
                                        {isWhatsApp
                                            ? whatsappAvatarInitial || <UserRound className="h-4 w-4" aria-hidden="true" />
                                            : conversation.avatar}
                                    </AvatarFallback>
                                </Avatar>
                            )}
                            <div
                                className={`group relative max-w-xs lg:max-w-md ${msg.sender === 'user'
                                        ? 'bg-background border rounded-2xl rounded-bl-sm'
                                        : 'bg-primary text-primary-foreground rounded-2xl rounded-br-sm'
                                    }`}
                            >
                                <div className="px-4 py-2.5">
                                    {msg.replyTo ? <div className="mb-2 border-l-2 border-current/40 pl-2 text-xs opacity-70">Replying to: {msg.replyTo.text || 'Unsupported message'}</div> : null}
                                    {msg.text ? <p className="text-sm whitespace-pre-wrap break-words">{msg.text}</p> : null}

                                    {msg.template ? (
                                        <div className="mt-3 space-y-2 rounded-md border border-current/20 p-3 text-xs">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="font-semibold">WhatsApp template</span>
                                                {msg.template.category ? (
                                                    <span className="rounded bg-current/10 px-2 py-0.5 uppercase">
                                                        {msg.template.category}
                                                    </span>
                                                ) : null}
                                            </div>
                                            <p className="opacity-75">
                                                {msg.template.name}{msg.template.language ? ` · ${msg.template.language}` : ''}
                                            </p>
                                            {msg.template.headerText ? (
                                                <p className="whitespace-pre-wrap break-words font-semibold">
                                                    {msg.template.headerText}
                                                </p>
                                            ) : null}
                                            {msg.template.footerText ? (
                                                <p className="whitespace-pre-wrap break-words opacity-75">
                                                    {msg.template.footerText}
                                                </p>
                                            ) : null}
                                            {msg.template.buttons?.length ? (
                                                <div className="space-y-1 border-t border-current/20 pt-2">
                                                    {msg.template.buttons.map((button, index) => (
                                                        <div key={`${button.type}-${index}`} className="rounded border border-current/20 px-2 py-1.5 text-center">
                                                            {button.text}
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : null}
                                        </div>
                                    ) : null}

                                    {msg.interactive?.type === 'button' || msg.interactive?.type === 'list' ? (
                                        <div className="mt-3 space-y-2">
                                            <p className="text-xs font-medium opacity-70">
                                                {msg.interactive.type === 'button' ? 'Reply buttons' : 'List options'}
                                            </p>
                                            {msg.interactive.options?.map((option, optionIndex) => (
                                                <div
                                                    key={`${optionIndex}-${option}`}
                                                    className="rounded-md border border-current/25 px-3 py-2 text-center text-xs font-medium"
                                                >
                                                    {option}
                                                </div>
                                            ))}
                                        </div>
                                    ) : null}

                                    {msg.interactive?.type === 'button_reply' || msg.interactive?.type === 'list_reply' ? (
                                        <div className="mt-2 rounded-md border border-current/20 px-3 py-2 text-xs">
                                            <span className="font-medium">
                                                {msg.interactive.type === 'button_reply' ? 'Button reply' : 'List selection'}
                                            </span>
                                            {msg.interactive.description ? (
                                                <p className="mt-1 opacity-75">{msg.interactive.description}</p>
                                            ) : null}
                                        </div>
                                    ) : null}

                                    <MessageAttachments
                                        attachments={msg.attachments}
                                        platform={conversation.platform}
                                        conversationId={conversationId}
                                        messageId={msg.id}
                                    />
                                </div>
                                {(msg.timestamp || (conversation.platform === 'WhatsApp' && msg.sender === 'agent' && msg.status)) && (
                                    <div className={`flex items-center justify-end gap-1 px-4 pb-1 text-xs ${msg.sender === 'user' ? 'text-muted-foreground' : 'text-primary-foreground/70'}`}>
                                        {msg.timestamp ? formatDistanceToNow(
                                            new Date(msg.timestamp),
                                            { addSuffix: true }
                                        ) : null}
                                        {conversation.platform === 'WhatsApp' && msg.sender === 'agent' && (
                                            msg.status === 'failed' ? (
                                                <span role="img" aria-label="Message failed"><AlertCircle className="h-3.5 w-3.5 text-red-300" /></span>
                                            ) : msg.status === 'read' ? (
                                                <span role="img" aria-label="Read"><CheckCheck className="h-3.5 w-3.5 text-sky-300" /></span>
                                            ) : msg.status === 'delivered' ? (
                                                <span role="img" aria-label="Delivered"><CheckCheck className="h-3.5 w-3.5" /></span>
                                            ) : (
                                                <span role="img" aria-label="Sent"><Check className="h-3.5 w-3.5" /></span>
                                            )
                                        )}
                                    </div>
                                )}
                            </div>
                            {conversation.platform === 'Instagram' && !msg.id.startsWith('temp_') ? <Button htmlType="button" type="ghost" variant="tertiary" size="icon" className="h-7 w-7 self-center opacity-0 transition-opacity group-hover:opacity-100" onClick={() => setReplyingTo(msg)} aria-label="Reply to message"><Reply className="h-3.5 w-3.5" /></Button> : null}
                            {msg.sender === 'agent' && (
                                <Avatar className="h-8 w-8">
                                    <AvatarImage src="https://placehold.co/40x40" alt="Agent" />
                                    <AvatarFallback>NS</AvatarFallback>
                                </Avatar>
                            )}
                        </div>
                    ))
                )}
            </div>

            {/* Input */}
            <ConversationComposer
                reply={reply}
                onReplyChange={setReply}
                onSubmit={handleSendReply}
                onSubmitMedia={handleSendMedia}
                onSubmitInteractive={handleSendInteractive}
                onSubmitTemplate={handleSendTemplate}
                sending={sending}
                replyingTo={replyingTo}
                onCancelReply={() => setReplyingTo(null)}
                platform={conversation.platform}
                conversationId={conversationId}
                selectedFile={selectedFile}
                onFileChange={setSelectedFile}
            />
        </div>
    );
}
