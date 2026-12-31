/** Shapes shared by the route handlers and the client flow. */

export type Covenant = {
  id: number
  scripture: string
  /** e.g. "Mark 1:14-15 (KJV)" */
  reference: string
  /** The 2027 teaching stream this anchor sits in, e.g. "Kingdom Economics". */
  series: string
  /** How many visitors currently hold this scripture. */
  claimCount: number
}

export type CovenantStats = {
  /** Scriptures in the pool. */
  total: number
  /** Scriptures currently held by someone (sum of active claims). */
  claimed: number
  /** Distinct visitors who have received a scripture. */
  people: number
}

export type CovenantListResponse = {
  covenants: Covenant[]
  stats: CovenantStats
  /** The scripture this visitor already holds, if any. */
  mine: (Covenant & { accepted: boolean }) | null
}

export type ClaimResponse = {
  covenant: Covenant
  /** True when an existing claim was returned instead of a fresh one. */
  reused: boolean
  accepted: boolean
}

export type ApiError = {
  error: string
}
