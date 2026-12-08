import type { ReactElement } from 'react'
import { Button, Card, EmptyState } from '@/components/ui'
import { Icon } from '@/components/Icon'

export function HomePage(): ReactElement {
  return (
    <>
      <section className="hero">
        <div>
          <p className="eyebrow">VeloxMC Launcher</p>
          <h1>Welcome back</h1>
          <p className="muted">Play any Minecraft version, on any server.</p>
        </div>
        <div className="hero-play">
          {/* Disabled until the engine exists; the reason is shown, not hidden. */}
          <Button variant="primary" size="lg" disabled aria-describedby="play-hint">
            <Icon name="play" size={18} /> PLAY
          </Button>
          <small id="play-hint" className="muted">Create an instance to play (available after Phase 3).</small>
        </div>
      </section>

      <div className="grid">
        <Card title="Featured instance">
          <EmptyState title="No instances yet">You can create instances now; launching them arrives with the Minecraft engine.</EmptyState>
        </Card>
        <Card title="Recently played">
          <EmptyState title="Nothing played yet" />
        </Card>
        <Card title="VeloxMC announcements">
          <EmptyState title="No news source configured">An announcements feed URL has not been provided.</EmptyState>
        </Card>
        <Card title="Featured server">
          <EmptyState title="No server configured">Live status is only shown when a real query is possible.</EmptyState>
        </Card>
        <Card title="Recently installed modpacks">
          <EmptyState title="No modpacks installed" />
        </Card>
        <Card title="Downloads & updates">
          <EmptyState title="Nothing in progress" />
        </Card>
      </div>
    </>
  )
}
