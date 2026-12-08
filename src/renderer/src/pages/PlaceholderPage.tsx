import type { ReactElement } from 'react'
import { EmptyState, PageHeader } from '@/components/ui'
import type { PlaceholderInfo } from './placeholders'

export function PlaceholderPage({ title, subtitle, phase, needs }: PlaceholderInfo): ReactElement {
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      <EmptyState title="Not implemented yet">
        Planned for {phase}. It depends on {needs}.
      </EmptyState>
    </>
  )
}
