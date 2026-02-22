'use client'

import { useSearchParams, usePathname, useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export default function SubmissionsFilter() {
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  
  const [searchTerm, setSearchTerm] = useState(searchParams.get('q') || '')

  const createQueryString = useCallback(
    (name: string, value: string) => {
      const params = new URLSearchParams(searchParams.toString())
      if (value) {
        params.set(name, value)
      } else {
        params.delete(name)
      }
      return params.toString()
    },
    [searchParams]
  )

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      const query = createQueryString('q', searchTerm)
      router.push(`${pathname}?${query}`)
    }, 300)

    return () => clearTimeout(timer)
  }, [searchTerm, createQueryString, pathname, router])

  const handleStatusChange = (value: string) => {
    const query = createQueryString('status', value === 'all' ? '' : value)
    router.push(`${pathname}?${query}`)
  }

  return (
    <div className="mb-6 space-y-4 md:space-y-0 md:flex md:gap-4">
      <div className="relative flex-1">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
        <Input
          placeholder="Search by name or ID..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="pl-10"
        />
      </div>
      <Select
        value={searchParams.get('status') || 'all'}
        onValueChange={handleStatusChange}
      >
        <SelectTrigger className="md:w-48">
          <SelectValue placeholder="Filter by status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Status</SelectItem>
          <SelectItem value="Screened">Screened</SelectItem>
          <SelectItem value="TB Diagnosed">TB Diagnosed</SelectItem>
          <SelectItem value="On ATT">On ATT</SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}