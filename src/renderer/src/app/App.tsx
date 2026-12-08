import type { ReactElement } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { NAV_ITEMS } from './nav'
import { HomePage } from '@/pages/HomePage'
import { SettingsPage } from '@/pages/SettingsPage'
import { InstancesPage } from '@/pages/InstancesPage'
import { DownloadsPage } from '@/pages/DownloadsPage'
import { AccountsPage } from '@/pages/AccountsPage'
import { PlaceholderPage } from '@/pages/PlaceholderPage'
import { PLACEHOLDERS } from '@/pages/placeholders'

export function App(): ReactElement {
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main navigation">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">V</span>
          <span className="brand-name">Velox<b>MC</b></span>
        </div>
        <ul>
          {NAV_ITEMS.map((item) => (
            <li key={item.path}>
              <NavLink to={item.path} end={item.path === '/'} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
                <Icon name={item.icon} />
                <span>{item.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <main className="content" id="main">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/instances" element={<InstancesPage />} />
          <Route path="/downloads" element={<DownloadsPage />} />
          <Route path="/accounts" element={<AccountsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          {PLACEHOLDERS.map((p) => (
            <Route key={p.path} path={p.path} element={<PlaceholderPage {...p} />} />
          ))}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  )
}
