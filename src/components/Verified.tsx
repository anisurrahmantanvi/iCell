import { BadgeCheck } from 'lucide-react'
import type { Person } from '@/services/contacts'

/** The blue-green tick next to the name of an official account (only the database can set it). */
export function Verified({ person }: { person: Person | null }) {
  if (person?.badge !== 'verified') return null
  return <BadgeCheck className="verified" size={16} aria-label="Verified account" />
}
