import { Link } from "@tanstack/react-router";
import {
  ChevronRightIcon,
  FileTextIcon,
  MenuIcon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";

export function EmptyChatHome({
  resuming = false,
}: {
  readonly resuming?: boolean;
}) {
  const [recentsOpen, setRecentsOpen] = useState(true);

  return (
    <SidebarProvider>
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
                className="h-10"
                render={<Link to="/embed" />}
                tooltip="New chat"
              >
                <SquarePenIcon />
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
              <CollapsibleTrigger className="flex h-8 w-full items-center gap-1 rounded-md px-2 text-left text-xs font-medium text-sidebar-foreground/65 outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring">
                <ChevronRightIcon className="size-3.5 transition-transform duration-150 group-data-open/recents:rotate-90" />
                <span>Recent chats</span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <SidebarGroupContent className="px-2 py-2 text-xs text-sidebar-foreground/55">
                  {resuming
                    ? "Opening your last chat…"
                    : "No chats yet"}
                </SidebarGroupContent>
              </CollapsibleContent>
            </SidebarGroup>
          </Collapsible>
        </SidebarContent>
      </Sidebar>

      <SidebarInset className="h-svh overflow-hidden">
        <header className="flex shrink-0 items-center px-4 py-4 sm:px-6">
          <SidebarTrigger className="md:hidden" label="Open menu">
            <MenuIcon />
          </SidebarTrigger>
        </header>

        <div className="flex flex-1 items-center justify-center px-6 pb-20">
          <Empty>
            <EmptyHeader>
              {resuming ? (
                <EmptyMedia variant="icon">
                  <Spinner />
                </EmptyMedia>
              ) : null}
              <EmptyTitle className="text-3xl font-semibold">
                {resuming
                  ? "Opening your last chat"
                  : "Chat with your PDF"}
              </EmptyTitle>
            </EmptyHeader>
            {!resuming ? (
              <EmptyContent>
                <Button render={<Link to="/embed" />}>
                  <FileTextIcon data-icon="inline-start" />
                  Upload PDF
                </Button>
              </EmptyContent>
            ) : null}
          </Empty>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
