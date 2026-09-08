

import type { ReactNode } from 'react'
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
} from '@tanstack/react-router'
import appCss from '../styles/app.css?url'
import { AgentationDev } from '@/components/dev/agentation-dev'
import { NavigationProgress } from '@/components/navigation-progress'
import { AtomRegistryProvider } from '@/providers/atom-registry-provider'
import { TooltipProvider } from '@/components/ui/tooltip'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      { title: 'Chat with PDF' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  component: RootComponent,
})

function RootComponent() {
  return (
    <RootDocument>
      <AtomRegistryProvider>
        <TooltipProvider>
          <Outlet />
        </TooltipProvider>
      </AtomRegistryProvider>
    </RootDocument>
  )
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html>
      <head>
        <HeadContent />
      </head>
      <body>
        <NavigationProgress />
        {children}
        {import.meta.env.DEV && <AgentationDev />}
        <Scripts />
      </body>
    </html>
  )
}
