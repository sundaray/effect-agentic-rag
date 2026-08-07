import * as React from "react"
import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area"
import {
  MessageScroller as MessageScrollerPrimitive,
  useMessageScroller,
  useMessageScrollerScrollable,
  useMessageScrollerVisibility,
} from "@shadcn/react/message-scroller"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ScrollBar } from "@/components/ui/scroll-area"
import { ArrowDownIcon } from "lucide-react"

function MessageScrollerProvider(
  props: React.ComponentProps<typeof MessageScrollerPrimitive.Provider>
) {
  return <MessageScrollerPrimitive.Provider {...props} />
}

function MessageScroller({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Root>) {
  return (
    <MessageScrollerPrimitive.Root
      data-slot="message-scroller"
      className={cn(
        "group/message-scroller relative flex size-full min-h-0 flex-col overflow-hidden",
        className
      )}
      {...props}
    />
  )
}

/**
 * The scrolling element, shared by two components that each want to own it.
 *
 * Base UI's scroll area needs to be the thing that scrolls so it can measure
 * it and drive its own thumb. The message scroller needs to be the thing that
 * scrolls so it can pin to the bottom while an answer streams. Only one of
 * them renders through the other: the message scroller's viewport is a plain
 * div with no `render` prop, while Base UI's takes one, so Base UI goes on the
 * outside and hands its props down.
 *
 * That works because the message scroller's viewport merges what it is given
 * rather than replacing it. It composes an incoming ref with its own, and it
 * calls its own scroll, wheel, touch and key handlers before the ones passed
 * in, so both libraries see every event on the one element.
 *
 * `role` is passed because Base UI marks its viewport `presentation`, which
 * would drop the labelled region around the message log.
 *
 * Gone from the class list: the native scrollbar utilities. Base UI hides the
 * native bar and sets `overflow: scroll` inline, so styling it is pointless
 * now. `scroll-fade-b` stays, and is better off than it was: the thumb is a
 * sibling of the viewport rather than inside it, so the mask no longer fades
 * the scrollbar along with the text.
 */
function MessageScrollerViewport({
  children,
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Viewport>) {
  return (
    <ScrollAreaPrimitive.Root className="relative flex min-h-0 flex-1 flex-col">
      <ScrollAreaPrimitive.Viewport
        data-slot="message-scroller-viewport"
        role="region"
        className={cn(
          "size-full min-h-0 min-w-0 scroll-fade-b overscroll-contain contain-content",
          className
        )}
        render={<MessageScrollerPrimitive.Viewport {...props} />}
      >
        {children}
      </ScrollAreaPrimitive.Viewport>

      {/*
        Hidden until the reader scrolls or hovers, which is what stops the bar
        flashing when a question is sent. Sending one grows the scroller's
        spacer so the new question can reach the top, then autoscroll collapses
        it again, and for those frames the content is taller than the viewport.
        Base UI only reports `scrolling` for scrolls it did not perform itself,
        so that programmatic pair leaves the thumb alone.
      */}
      <ScrollBar className="opacity-0 transition-opacity duration-200 data-hovering:opacity-100 data-scrolling:opacity-100" />
    </ScrollAreaPrimitive.Root>
  )
}

function MessageScrollerContent({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Content>) {
  return (
    <MessageScrollerPrimitive.Content
      data-slot="message-scroller-content"
      className={cn("flex h-max min-h-full flex-col gap-8", className)}
      {...props}
    />
  )
}

function MessageScrollerItem({
  className,
  scrollAnchor = false,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Item>) {
  return (
    <MessageScrollerPrimitive.Item
      data-slot="message-scroller-item"
      scrollAnchor={scrollAnchor}
      className={cn(
        "min-w-0 shrink-0 [contain-intrinsic-size:auto_10rem] [content-visibility:auto]",
        className
      )}
      {...props}
    />
  )
}

function MessageScrollerButton({
  direction = "end",
  className,
  children,
  render,
  variant = "secondary",
  size = "icon-sm",
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Button> &
  Pick<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <MessageScrollerPrimitive.Button
      data-slot="message-scroller-button"
      data-direction={direction}
      data-variant={variant}
      data-size={size}
      direction={direction}
      className={cn(
        "absolute inset-s-1/2 -translate-x-1/2 border-border bg-background text-foreground transition-[translate,scale,opacity] duration-200 hover:bg-muted hover:text-foreground data-[active=false]:pointer-events-none data-[active=false]:scale-95 data-[active=false]:opacity-0 data-[active=false]:duration-400 data-[active=false]:ease-[cubic-bezier(0.7,0,0.84,0)] data-[active=true]:translate-y-0 data-[active=true]:scale-100 data-[active=true]:opacity-100 data-[active=true]:ease-[cubic-bezier(0.23,1,0.32,1)] data-[direction=end]:bottom-4 data-[direction=end]:data-[active=false]:translate-y-full data-[direction=start]:top-4 data-[direction=start]:data-[active=false]:-translate-y-full rtl:translate-x-1/2 data-[direction=start]:[&_svg]:rotate-180",
        className
      )}
      render={render ?? <Button variant={variant} size={size} />}
      {...props}
    >
      {children ?? (
        <>
          <ArrowDownIcon
          />
          <span className="sr-only">
            {direction === "end" ? "Scroll to end" : "Scroll to start"}
          </span>
        </>
      )}
    </MessageScrollerPrimitive.Button>
  )
}

export {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
  useMessageScroller,
  useMessageScrollerScrollable,
  useMessageScrollerVisibility,
}
