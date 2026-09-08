import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { AsyncResult } from "effect/unstable/reactivity";
import {
  ChevronRightIcon,
  MoreHorizontalIcon,
  PencilIcon,
  SquarePenIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  conversationListAtom,
  createConversationAtom,
  deleteConversationAtom,
  renameConversationAtom,
} from "@/atoms/chat";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import {
  forgetConversation,
  rememberConversation,
} from "@/lib/conversation-storage";
import type { Conversation } from "@/server/chat/schemas";

type ConversationListState =
  | { readonly kind: "loading" }
  | { readonly kind: "error" }
  | {
      readonly kind: "ready";
      readonly conversations: ReadonlyArray<Conversation>;
    };

export function ChatSidebar({
  docId,
  activeConversationId,
}: {
  readonly docId: string;
  readonly activeConversationId: string;
}) {
  const navigate = useNavigate();
  const { setOpenMobile } = useSidebar();
  const listResult = useAtomValue(conversationListAtom(docId));
  const createConversation = useAtomSet(createConversationAtom, {
    mode: "promiseExit",
  });
  const renameConversation = useAtomSet(renameConversationAtom, {
    mode: "promiseExit",
  });
  const deleteConversation = useAtomSet(deleteConversationAtom, {
    mode: "promiseExit",
  });

  const [recentsOpen, setRecentsOpen] = useState(true);
  const [editingId, setEditingId] = useState<string>();
  const [draftTitle, setDraftTitle] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Conversation>();
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const renameInFlight = useRef(false);

  const listState = AsyncResult.builder(listResult)
    .onInitial((): ConversationListState => ({ kind: "loading" }))
    .onFailure((): ConversationListState => ({ kind: "error" }))
    .onSuccess(
      (conversations): ConversationListState => ({
        kind: "ready",
        conversations,
      }),
    )
    .exhaustive();

  const conversations =
    listState.kind === "ready" ? listState.conversations : [];

  const openConversation = useCallback(
    (conversationId: string) => {
      rememberConversation(docId, conversationId);
      setOpenMobile(false);
      void navigate({
        to: "/chat/$docId/$conversationId",
        params: { docId, conversationId },
      });
    },
    [docId, navigate, setOpenMobile],
  );

  const startNewChat = useCallback(async () => {
    if (creating) return;
    setCreating(true);
    setActionError(undefined);

    const exit = await createConversation({
      payload: { docId },
      reactivityKeys: ["conversations"],
    });

    setCreating(false);
    if (exit._tag === "Failure") {
      setActionError("A new chat could not be created.");
      return;
    }

    openConversation(exit.value.id);
  }, [createConversation, creating, docId, openConversation]);

  const beginRename = (conversation: Conversation) => {
    setActionError(undefined);
    setEditingId(conversation.id);
    setDraftTitle(conversation.title);
  };

  const commitRename = async () => {
    if (editingId === undefined || renameInFlight.current) return;

    const title = draftTitle.trim();
    if (title === "") {
      setActionError("A chat name cannot be empty.");
      return;
    }

    const current = conversations.find(
      (conversation) => conversation.id === editingId,
    );
    if (current?.title === title) {
      setEditingId(undefined);
      return;
    }

    renameInFlight.current = true;
    setRenaming(true);
    setActionError(undefined);
    const exit = await renameConversation({
      params: { conversationId: editingId },
      payload: { docId, title },
      reactivityKeys: ["conversations"],
    });
    renameInFlight.current = false;
    setRenaming(false);

    if (exit._tag === "Failure") {
      setActionError("This chat could not be renamed.");
      return;
    }

    setEditingId(undefined);
  };

  const onRenameKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void commitRename();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setEditingId(undefined);
      setActionError(undefined);
    }
  };

  const confirmDelete = async () => {
    if (deleteTarget === undefined || deleting) return;

    setDeleting(true);
    setActionError(undefined);
    const exit = await deleteConversation({
      params: { conversationId: deleteTarget.id },
      payload: { docId },
      reactivityKeys: ["conversations"],
    });
    setDeleting(false);

    if (exit._tag === "Failure") {
      setActionError("This chat could not be deleted.");
      return;
    }

    const deletedId = deleteTarget.id;
    setDeleteTarget(undefined);
    forgetConversation(docId, deletedId);

    if (deletedId !== activeConversationId) return;

    const next = conversations.find(
      (conversation) => conversation.id !== deletedId,
    );
    if (next !== undefined) {
      openConversation(next.id);
      return;
    }

    await startNewChat();
  };

  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader className="gap-3 border-b border-sidebar-border/70">
          <div className="flex h-8 items-center justify-end group-data-[collapsible=icon]:justify-center">
            <SidebarTrigger className="hidden md:inline-flex" />
            <SidebarTrigger className="md:hidden" label="Close menu">
              <XIcon />
            </SidebarTrigger>
          </div>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                disabled={creating}
                onClick={() => void startNewChat()}
                tooltip="New chat"
                className="h-10"
              >
                {creating ? <Spinner /> : <SquarePenIcon />}
                <span>New chat</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          <Collapsible
            open={recentsOpen}
            onOpenChange={setRecentsOpen}
            className="group/recents group-data-[collapsible=icon]:hidden"
          >
            <SidebarGroup>
              <CollapsibleTrigger
                className="flex h-8 w-full items-center gap-1 rounded-md px-2 text-left text-xs font-medium text-sidebar-foreground/65 outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              >
                <ChevronRightIcon className="size-3.5 transition-transform duration-150 group-data-open/recents:rotate-90" />
                <span>Recent chats</span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <SidebarGroupContent className="pt-1">
                  <SidebarMenu>
                    {listState.kind === "loading" ? (
                      <>
                        <SidebarMenuSkeleton />
                        <SidebarMenuSkeleton />
                        <SidebarMenuSkeleton />
                      </>
                    ) : null}

                    {listState.kind === "error" ? (
                      <li className="px-2 py-2 text-xs text-destructive">
                        Recent chats could not be loaded.
                      </li>
                    ) : null}

                    {listState.kind === "ready" &&
                    listState.conversations.length === 0 ? (
                      <li className="px-2 py-2 text-xs text-sidebar-foreground/55">
                        No chats yet
                      </li>
                    ) : null}

                    {conversations.map((conversation) => (
                      <SidebarMenuItem
                        key={conversation.id}
                        data-conversation-row
                      >
                        {editingId === conversation.id ? (
                          <input
                            autoFocus
                            aria-label="Chat name"
                            disabled={renaming}
                            maxLength={100}
                            value={draftTitle}
                            onBlur={() => void commitRename()}
                            onChange={(event) =>
                              setDraftTitle(event.currentTarget.value)
                            }
                            onFocus={(event) => event.currentTarget.select()}
                            onKeyDown={onRenameKeyDown}
                            className="h-8 w-full rounded-md border border-ring bg-background px-2 text-sm outline-none ring-2 ring-ring/25"
                          />
                        ) : (
                          <>
                            <SidebarMenuButton
                              isActive={
                                conversation.id === activeConversationId
                              }
                              className="pr-9 transition-[padding,background-color] md:pr-2 group-focus-within/menu-item:pr-9 group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:pr-9 group-hover/menu-item:text-sidebar-accent-foreground group-has-[[aria-expanded=true]]/menu-item:pr-9 data-active:bg-[color-mix(in_oklch,var(--sidebar-accent),var(--sidebar-foreground)_6%)] data-active:group-hover/menu-item:bg-[color-mix(in_oklch,var(--sidebar-accent),var(--sidebar-foreground)_9%)]"
                              render={
                                <a
                                  href={`/chat/${encodeURIComponent(docId)}/${encodeURIComponent(conversation.id)}`}
                                  onClick={(event) => {
                                    event.preventDefault();
                                    openConversation(conversation.id);
                                  }}
                                />
                              }
                            >
                              <ScrollingTitle title={conversation.title} />
                            </SidebarMenuButton>
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                aria-label={`Actions for ${conversation.title}`}
                                className="absolute inset-y-0.5 right-0.5 flex w-7 items-center justify-center rounded-md text-sidebar-foreground/70 outline-none transition-opacity duration-150 hover:bg-sidebar-border hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 aria-expanded:opacity-100 md:opacity-0 [&>svg]:size-4 [&>svg]:shrink-0"
                              >
                                <MoreHorizontalIcon />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent
                                align="end"
                                side="right"
                                className="w-40"
                              >
                                <DropdownMenuItem
                                  onClick={() => beginRename(conversation)}
                                >
                                  <PencilIcon />
                                  Edit
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  variant="destructive"
                                  onClick={() => setDeleteTarget(conversation)}
                                >
                                  <Trash2Icon />
                                  Delete
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </>
                        )}
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </CollapsibleContent>
            </SidebarGroup>
          </Collapsible>
        </SidebarContent>

        {actionError !== undefined ? (
          <p
            className="group-data-[collapsible=icon]:hidden px-4 pb-3 text-xs text-destructive"
            role="alert"
          >
            {actionError}
          </p>
        ) : null}
      </Sidebar>

      <AlertDialog
        open={deleteTarget !== undefined}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete chat?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete{" "}
              <strong>{deleteTarget?.title}</strong>
              {" and all messages in it."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={() => void confirmDelete()}
            >
              {deleting ? <Spinner /> : <Trash2Icon />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function ScrollingTitle({ title }: { readonly title: string }) {
  const viewportRef = useRef<HTMLSpanElement>(null);
  const trackRef = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (viewport === null || track === null) return;

    const measure = () => {
      setOverflow(Math.max(0, track.scrollWidth - viewport.clientWidth));
    };
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(track);
    return () => observer.disconnect();
  }, [title]);

  const style = {
    "--conversation-title-shift": `${-overflow}px`,
    "--conversation-title-duration": `${Math.max(800, overflow * 32)}ms`,
  } as CSSProperties;

  return (
    <span ref={viewportRef} className="min-w-0 flex-1 overflow-hidden">
      <span
        ref={trackRef}
        data-overflow={overflow > 0}
        className="conversation-title-track block w-max min-w-full whitespace-nowrap"
        style={style}
      >
        {title}
      </span>
    </span>
  );
}
