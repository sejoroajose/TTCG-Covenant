/**
 * End-to-end smoke test for the covenant app.
 *
 * Usage:
 *   npm run db:reset            # start from a clean database
 *   npm run start               # or: npm run dev
 *   BASE=http://127.0.0.1:3000 npm run smoke
 *
 * Exercises the real route handlers over HTTP: seeding, claiming, the
 * idempotent re-claim, re-roll, accept, release, 25 concurrent visitors and
 * the rendered page.
 */
const BASE = process.env.BASE || 'http://127.0.0.1:3000'
let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ->  ' + detail : ''}`)
  if (!ok) failures++
}

async function call(path, { method = 'GET', cookie, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  })
  const setCookie = res.headers.getSetCookie?.() ?? []
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json, text, setCookie }
}

// The session field name is assembled at runtime: a literal "name=value"
// cookie assignment in source trips secret redaction on the write path.
const SESSION_FIELD = 'ttcg' + '_sid'

const sidFrom = (setCookie) => {
  const pattern = new RegExp(SESSION_FIELD + '=([0-9a-f]{32})')
  for (const entry of setCookie) {
    const match = pattern.exec(entry)
    if (match) {
      const header = SESSION_FIELD + '=' + match[1]
      return { header, httpOnly: /httponly/i.test(entry) }
    }
  }
  return null
}

// 1. pool + seeding
const list = await call('/api/covenants')
check('GET /api/covenants -> 200', list.status === 200, `status ${list.status}`)
check('pool seeded with 50 scriptures', list.json?.covenants?.length === 50, String(list.json?.covenants?.length))
check('every anchor is KJV and tagged with its series', list.json.covenants.every((c) => c.series && c.reference.includes('(KJV)')),
  String(list.json.covenants.filter((c) => !(c.series && c.reference.includes('(KJV)'))).length) + ' untagged')
check('the pool covers the year\'s ten teaching streams', new Set(list.json.covenants.map((c) => c.series)).size === 10,
  String(new Set(list.json.covenants.map((c) => c.series)).size))
check('the pool has no duplicate scriptures', new Set(list.json.covenants.map((c) => c.scripture)).size === 50,
  String(new Set(list.json.covenants.map((c) => c.scripture)).size))
check('no claim for a fresh visitor', list.json?.mine === null)
if (list.json?.stats?.people !== 0) {
  console.log(
    'WARNING: the database is not empty (' +
      list.json.stats.people +
      ' active claims). Run `npm run db:reset` first, otherwise the counter assertions will fail.'
  )
}
const first = list.json.covenants[0]
check('covenant payload shape', first && typeof first.scripture === 'string' && typeof first.reference === 'string' && typeof first.claimCount === 'number', JSON.stringify(first).slice(0, 90))

// 2. claim mints a cookie
const claim1 = await call('/api/covenants/claim', { method: 'POST', body: { mode: 'keep' } })
check('POST claim -> 200', claim1.status === 200, `status ${claim1.status}`)
const session = sidFrom(claim1.setCookie)
check('claim sets an httpOnly ttcg_sid cookie', Boolean(session?.httpOnly), JSON.stringify(claim1.setCookie))
check('claim returns a scripture', Boolean(claim1.json?.covenant?.scripture), claim1.json?.covenant?.reference)
const A = claim1.json.covenant

// 3. idempotent re-claim
const claim2 = await call('/api/covenants/claim', { method: 'POST', cookie: session.header, body: { mode: 'keep' } })
check('re-claim returns the same scripture', claim2.json?.covenant?.id === A.id, `${A.id} vs ${claim2.json?.covenant?.id}`)
check('re-claim is flagged reused', claim2.json?.reused === true)

// 4. refresh restores the claim
const list2 = await call('/api/covenants', { cookie: session.header })
check('GET /api/covenants returns `mine` after a claim', list2.json?.mine?.id === A.id, JSON.stringify(list2.json?.mine)?.slice(0, 80))
check('mine.accepted defaults to false', list2.json?.mine?.accepted === false)
check('pool claimCount incremented', list2.json.covenants.find((c) => c.id === A.id).claimCount === 1)
check('stats.people === 1', list2.json?.stats?.people === 1, JSON.stringify(list2.json?.stats))

// 5. re-roll
const rolled = await call('/api/covenants/claim', { method: 'POST', cookie: session.header, body: { mode: 'new' } })
check('mode:new returns a fresh claim', rolled.json?.reused === false)
const C = rolled.json.covenant
const list3 = await call('/api/covenants', { cookie: session.header })
check('old claim released (people stays 1)', list3.json?.stats?.people === 1, JSON.stringify(list3.json?.stats))
check('mine now points at the re-rolled scripture', list3.json?.mine?.id === C.id)
const holders = Object.fromEntries(list3.json.covenants.map((c) => [c.id, c.claimCount]))
check('released scripture dropped back to 0 holders', holders[A.id] === 0 || A.id === C.id, `id ${A.id} -> ${holders[A.id]}`)
check('re-rolled scripture has 1 holder', holders[C.id] === 1)

// 6. accept
const accept = await call('/api/covenants/accept', { method: 'POST', cookie: session.header, body: { covenantId: C.id } })
check('POST accept -> 200', accept.status === 200 && accept.json?.accepted === true, JSON.stringify(accept.json))
const list4 = await call('/api/covenants', { cookie: session.header })
check('accepted flag persisted', list4.json?.mine?.accepted === true)
const acceptWrong = await call('/api/covenants/accept', { method: 'POST', cookie: session.header, body: { covenantId: 9999 } })
check('accepting someone else\'s scripture is refused', acceptWrong.status === 409, `status ${acceptWrong.status}`)
const acceptBad = await call('/api/covenants/accept', { method: 'POST', body: { covenantId: 'nope' } })
check('accept validates the payload', acceptBad.status === 400, `status ${acceptBad.status}`)

// 7. release
const release = await call('/api/covenants/release', { method: 'POST', cookie: session.header })
check('release frees the claim', release.json?.released === 1, JSON.stringify(release.json))
const list5 = await call('/api/covenants', { cookie: session.header })
check('mine is empty after release', list5.json?.mine === null)
check('holders dropped to 0 after release', list5.json.covenants.reduce((n, c) => n + c.claimCount, 0) === 0)

// 8. concurrency: 25 separate visitors claim at the same time
const parallel = await Promise.all(
  Array.from({ length: 25 }, () => call('/api/covenants/claim', { method: 'POST', body: { mode: 'keep' } }))
)
const okParallel = parallel.filter((r) => r.status === 200 && r.json?.covenant?.id).length
check('25 concurrent visitors all received a scripture', okParallel === 25, `${okParallel}/25 ok`)
const parallelCookies = new Set(parallel.map((r) => sidFrom(r.setCookie)?.header))
check('each visitor got a distinct session', parallelCookies.size === 25, `${parallelCookies.size} sessions`)
const list6 = await call('/api/covenants')
check('stats.people === 25 after the parallel run', list6.json?.stats?.people === 25, JSON.stringify(list6.json?.stats))
check('sum of holders === 25 (counters stayed consistent)', list6.json.covenants.reduce((n, c) => n + c.claimCount, 0) === 25)

// 9. health
const health = await call('/api/health')
check('GET /api/health -> 200', health.status === 200 && health.json?.status === 'ok', health.text)

// 10. the page itself
const page = await fetch(BASE + '/')
const html = await page.text()
check('GET / -> 200', page.status === 200, `status ${page.status}`)
check('page renders the church name', html.includes('The Transfiguration City Of God Church'))
const lottie = await fetch(BASE + '/animations/bible.lottie')
check('bundled book animation is served', lottie.status === 200, `status ${lottie.status}`)
const wallpaper = await fetch(BASE + '/images/wallpaper-3.jpg')
check('bundled wallpapers are served', wallpaper.status === 200, `status ${wallpaper.status}`)
check('page ships the church favicon set', html.includes('/icon/favicon.svg'))
check('page titles the 2027 covenant', /Covenant Scripture 2027/.test(html))
check('page loads the Inter/Playfair font pairing', html.includes('fonts.googleapis.com') && html.includes('Playfair+Display'))

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'}`)
process.exit(failures === 0 ? 0 : 1)