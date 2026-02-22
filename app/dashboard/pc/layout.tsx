'use client'

import { usePathname } from 'next/navigation'
import Link from 'next/link'
import { Home, ClipboardCheck, Save, User } from 'lucide-react'
import { cn } from '@/lib/utils'

const navItems = [
  { href: '/dashboard/pc', icon: Home, label: 'Home' },
  { href: '/dashboard/pc/submissions', icon: ClipboardCheck, label: 'Submissions' },
  { href: '/dashboard/pc/drafts', icon: Save, label: 'Drafts' },
  { href: '/dashboard/pc/profile', icon: User, label: 'Profile' },
]

export default function PCLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Top App Bar */}
      <header className="sticky top-0 z-40 bg-white border-b">
        <div className="px-4 py-3">
          <h1 className="text-lg font-semibold text-gray-900">Alliance India</h1>
          <p className="text-sm text-gray-600">Prison Coordinator</p>
        </div>
      </header>

      <div className="flex">
        {/* Desktop Sidebar */}
        <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 md:pt-16 md:bg-white md:border-r">
          <nav className="flex-1 px-4 py-6 space-y-2">
            {navItems.map((item) => {
              const isActive = pathname === item.href
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex items-center px-3 py-2 rounded-md text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-blue-50 text-blue-600 border-r-2 border-blue-600'
                      : 'text-gray-700 hover:bg-gray-100'
                  )}
                >
                  <item.icon className={cn('mr-3 h-5 w-5', isActive ? 'text-blue-600' : 'text-gray-500')} />
                  {item.label}
                </Link>
              )
            })}
          </nav>
        </aside>

        {/* Main Content */}
        <main className="flex-1 md:ml-64">
          <div className="pb-20 md:pb-0">
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed bottom-0 w-full bg-white border-t z-40 md:hidden">
        <div className="flex">
          {navItems.map((item) => {
            const isActive = pathname === item.href
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex-1 flex flex-col items-center py-2 px-1"
              >
                <item.icon 
                  className={cn(
                    'h-6 w-6 mb-1',
                    isActive ? 'text-blue-600' : 'text-gray-500'
                  )} 
                />
                <span className={cn(
                  'text-xs font-medium',
                  isActive ? 'text-blue-600' : 'text-gray-500'
                )}>
                  {item.label}
                </span>
              </Link>
            )
          })}
        </div>
      </nav>
    </div>
  )
}