import type { Observation } from '../db/observations.js'
import type { Knowledge } from '../llm/provider.js'
import type { Session } from '../db/sessions.js'

export interface GsscOptions {
  relevance_weight: number
  recency_weight: number
  max_chars: number
}

export const DEFAULT_GSSC_OPTIONS: GsscOptions = {
  relevance_weight: 0.7,
  recency_weight: 0.3,
  max_chars: 4000,
}

interface ScoredItem {
  text: string
  score: number
  section: 'priority' | 'working' | 'knowledge'
  type: string
  createdAt: string
  utilityScore: number
}

/**
 * GSSC Pipeline: Gather → Select → Structure → Compress
 *
 * Provides a richer, scored context output for get_context.
 */
export function gsscPipeline(
  observations: Observation[],
  knowledge: Knowledge[],
  lastSession: Session | undefined,
  options: GsscOptions = DEFAULT_GSSC_OPTIONS
): string {
  const items = [
    ...gatherObservations(observations),
    ...gatherKnowledge(knowledge),
    ...gatherSessionSummary(lastSession),
  ]

  if (items.length === 0) {
    return '[cc-mem] No context available'
  }

  const selected = select(items, options)
  const structured = structure(selected)
  return compress(structured, options.max_chars)
}

// ── Gather ──────────────────────────────────────────────────────────

function gatherObservations(observations: Observation[]): ScoredItem[] {
  return observations.map((o) => ({
    text: formatObservation(o),
    score: 0,
    section: classifyObservationSection(o),
    type: o.type,
    createdAt: o.created_at,
    utilityScore: o.utility_score,
  }))
}

function gatherKnowledge(knowledge: Knowledge[]): ScoredItem[] {
  return knowledge
    .filter((k) => k.status === 'active')
    .map((k) => ({
      text: formatKnowledge(k),
      score: 0,
      section: 'knowledge' as const,
      type: k.kind,
      createdAt: k.created_at,
      utilityScore: k.utility_score,
    }))
}

function gatherSessionSummary(session: Session | undefined): ScoredItem[] {
  if (!session?.summary) return []
  return [
    {
      text: `Last session summary:\n${session.summary}`,
      score: 0,
      section: 'working' as const,
      type: 'session_summary',
      createdAt: session.started_at,
      utilityScore: 0,
    },
  ]
}

// ── Select ──────────────────────────────────────────────────────────

function select(items: ScoredItem[], options: GsscOptions): ScoredItem[] {
  const { relevance_weight, recency_weight } = options

  const scored = items.map((item) => {
    const daysSince = daysSinceCreation(item.createdAt)
    const recencyScore = Math.exp(-0.1 * daysSince)
    const utility = (item.utilityScore ?? 0) / 10
    item.score = relevance_weight * utility + recency_weight * recencyScore
    return item
  })

  scored.sort((a, b) => b.score - a.score)
  return scored
}

// ── Structure ───────────────────────────────────────────────────────

function structure(items: ScoredItem[]): string {
  const priority = items.filter((i) => i.section === 'priority')
  const working = items.filter((i) => i.section === 'working')
  const knowledge = items.filter((i) => i.section === 'knowledge')

  const sections: string[] = []

  if (priority.length > 0) {
    sections.push('## Priority Context')
    sections.push(...priority.map((i) => i.text))
    sections.push('')
  }

  if (working.length > 0) {
    sections.push('## Working Memory')
    sections.push(...working.map((i) => i.text))
    sections.push('')
  }

  if (knowledge.length > 0) {
    sections.push('## Relevant Knowledge')
    sections.push(...knowledge.map((i) => i.text))
    sections.push('')
  }

  return sections.join('\n')
}

// ── Compress ────────────────────────────────────────────────────────

function compress(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text

  // Split into sections
  const sectionRegex = /^## (.+)\n/gm
  const splits: { header: string; body: string }[] = []
  let match: RegExpExecArray | null
  let lastIdx = 0
  let lastHeader = ''

  while ((match = sectionRegex.exec(text)) !== null) {
    if (lastHeader) {
      splits.push({ header: lastHeader, body: text.slice(lastIdx, match.index) })
    }
    lastHeader = match[1]
    lastIdx = match.index
  }
  if (lastHeader) {
    splits.push({ header: lastHeader, body: text.slice(lastIdx) })
  }

  if (splits.length === 0) return truncateWithMarker(text, maxChars)

  // Priority Context is always kept intact
  const prioritySection = splits.find((s) => s.header === 'Priority Context')
  const otherSections = splits.filter((s) => s.header !== 'Priority Context')

  let result = prioritySection?.body ?? ''
  const remaining = maxChars - result.length

  if (remaining <= 0) {
    return truncateWithMarker(result, maxChars)
  }

  // Truncate lower-priority sections from bottom up
  for (let i = otherSections.length - 1; i >= 0; i--) {
    const totalOther = otherSections.map((s) => s.body).join('\n').length
    if (result.length + totalOther <= maxChars) {
      break
    }
    // Truncate this section
    const available = maxChars - result.length - 20 // leave room for marker
    if (available > 0) {
      otherSections[i] = {
        ...otherSections[i],
        body: truncateWithMarker(otherSections[i].body, available),
      }
    } else {
      otherSections.splice(i, 1)
    }
  }

  result = result + otherSections.map((s) => s.body).join('\n')
  return truncateWithMarker(result, maxChars)
}

// ── Helpers ─────────────────────────────────────────────────────────

function classifyObservationSection(
  o: Observation
): 'priority' | 'working' {
  const priorityTypes = ['blocker', 'action', 'bugfix']
  if (priorityTypes.includes(o.type)) return 'priority'
  return 'working'
}

function formatObservation(o: Observation): string {
  const parts = [`- [${o.type}] ${o.title}`]
  if (o.narrative) parts.push(`  ${o.narrative}`)
  if (o.facts) parts.push(`  Facts: ${o.facts}`)
  return parts.join('\n')
}

function formatKnowledge(k: Knowledge): string {
  const parts = [`- [${k.kind}] ${k.entity}: ${k.summary}`]
  if (k.detail) parts.push(`  ${k.detail}`)
  return parts.join('\n')
}

function daysSinceCreation(createdAt: string): number {
  const created = new Date(createdAt).getTime()
  const now = Date.now()
  return Math.max(0, (now - created) / 86_400_000)
}

function truncateWithMarker(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text
  const marker = '\n[... truncated]'
  return text.slice(0, maxLen - marker.length) + marker
}
