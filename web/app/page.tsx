import CovenantFlow from '@/components/covenant-flow'

/**
 * Thin server component: the selection flow is interactive and talks to the
 * /api/covenants route handlers, so all of it lives in the client component.
 */
export default function Home() {
  return <CovenantFlow />
}
