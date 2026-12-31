"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import dynamic from "next/dynamic"
import {
  BookOpen,
  Check,
  Download,
  Loader2,
  RefreshCw,
  Share2,
} from "lucide-react"

import { cn } from "@/lib/utils"
import type {
  ClaimResponse,
  Covenant,
  CovenantListResponse,
  CovenantStats,
} from "@/lib/types"

/**
 * The book animation ships with the repo (public/animations/bible.lottie), so
 * the reveal depends on nothing external. It is the only artwork in the
 * interface - a static mark appears only if the file fails to load.
 */
const DotLottieReact = dynamic(
  () => import("@lottiefiles/dotlottie-react").then((mod) => mod.DotLottieReact),
  { ssr: false }
)

const YEAR = "2027"
const CHURCH = "The Transfiguration City Of God Church"
const LOGO_SRC = "/images/logo.png"

const STEPS = [
  { id: 1, label: "Receive" },
  { id: 2, label: "Personalise" },
  { id: 3, label: "Share" },
] as const

const BACKGROUNDS = [
  { src: "/images/wallpaper-1.jpg", name: "Background 1" },
  { src: "/images/wallpaper-2.jpg", name: "Background 2" },
  { src: "/images/wallpaper-3.jpg", name: "Background 3" },
  { src: "/images/wallpaper-4.jpg", name: "Background 4" },
  { src: "/images/wallpaper-5.jpg", name: "Background 5" },
] as const

/**
 * The accent (mint green) plus the neutrals, in one place so the interface and
 * the composed share image can never drift apart.
 */
const BRAND = {
  accent: "#2FB37E", // mint-700
  accentBright: "#4FCB98", // mint-400
  accentSoft: "#7FDEB4", // mint-300
  accentPale: "#D6F5E6", // mint-100
} as const

type Notice = { tone: "info" | "error"; text: string }

/* ------------------------------------------------------------------ canvas */

const imageCache = new Map<string, Promise<HTMLImageElement>>()

function loadImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src)
  if (cached) return cached
  const pending = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error("Could not load " + src))
    image.src = src
  })
  imageCache.set(src, pending)
  return pending
}

/** Draws the image filling a square canvas, cropping the overflow (cover). */
function drawCover(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  size: number
) {
  const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight)
  const width = image.naturalWidth * scale
  const height = image.naturalHeight * scale
  ctx.drawImage(image, (size - width) / 2, (size - height) / 2, width, height)
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = []
  let line = ""
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? line + " " + word : word
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  }
  if (line) lines.push(line)
  return lines
}

/**
 * Composes the 1080x1080 shareable image on a canvas and returns a PNG data
 * URL. Wallpapers and the logo are served from the same origin, so the canvas
 * is never tainted and can always be exported.
 */
function composeCovenantImage(options: {
  background: HTMLImageElement
  logo: HTMLImageElement | null
  covenant: Covenant
  userName: string
}): string {
  const size = 1080
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size

  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas is not available in this browser.")

  drawCover(ctx, options.background, size)

  const scrim = ctx.createLinearGradient(0, 0, 0, size)
  scrim.addColorStop(0, "rgba(0, 0, 0, 0.62)")
  scrim.addColorStop(0.45, "rgba(0, 0, 0, 0.55)")
  scrim.addColorStop(1, "rgba(0, 0, 0, 0.80)")
  ctx.fillStyle = scrim
  ctx.fillRect(0, 0, size, size)

  const rule = ctx.createLinearGradient(0, 0, size, 0)
  rule.addColorStop(0, "rgba(79, 203, 152, 0)")
  rule.addColorStop(0.5, "rgba(79, 203, 152, 0.95)")
  rule.addColorStop(1, "rgba(79, 203, 152, 0)")
  ctx.fillStyle = rule
  ctx.fillRect(0, 0, size, 8)

  const seriesFont = "600 26px Inter, Helvetica, Arial, sans-serif"
  const scriptureFont = '400 46px "Playfair Display", Georgia, serif'
  const referenceFont = "600 40px Inter, Helvetica, Arial, sans-serif"
  const nameFont = "500 30px Inter, Helvetica, Arial, sans-serif"

  const scripture = "\u201C" + options.covenant.scripture + "\u201D"
  const name = options.userName.trim()
  const nameLine = name
    ? "I am " + name + ", this is my covenant scripture for " + YEAR
    : ""

  const seriesLineHeight = 36
  const seriesGap = 30
  const lineHeight = 66
  const referenceGap = 26
  const referenceHeight = 42
  const nameGap = 18
  const nameHeight = nameLine ? 32 : 0

  // The stream of the year's teaching calendar this anchor belongs to.
  ctx.font = seriesFont
  const seriesLines = wrapText(
    ctx,
    options.covenant.series.toUpperCase(),
    size * 0.82
  ).slice(0, 2)
  const seriesBlock =
    seriesLines.length > 0 ? seriesLines.length * seriesLineHeight + seriesGap : 0

  ctx.font = scriptureFont
  const lines = wrapText(ctx, scripture, size * 0.78)

  const totalHeight =
    seriesBlock +
    lines.length * lineHeight +
    referenceGap +
    referenceHeight +
    (nameLine ? nameGap + nameHeight : 0)

  let cursor = Math.max(size * 0.12, (size - totalHeight) / 2)

  ctx.textAlign = "center"
  ctx.textBaseline = "middle"

  if (seriesLines.length > 0) {
    ctx.font = seriesFont
    ctx.fillStyle = BRAND.accentSoft
    for (const line of seriesLines) {
      ctx.fillText(line, size / 2, cursor + seriesLineHeight / 2)
      cursor += seriesLineHeight
    }
    cursor += seriesGap
  }

  ctx.font = scriptureFont
  ctx.fillStyle = "#FFFFFF"
  ctx.shadowColor = "rgba(0, 0, 0, 0.55)"
  ctx.shadowBlur = 12

  for (const line of lines) {
    ctx.fillText(line, size / 2, cursor + lineHeight / 2)
    cursor += lineHeight
  }

  ctx.shadowBlur = 0

  cursor += referenceGap
  ctx.font = referenceFont
  ctx.fillStyle = BRAND.accentBright
  ctx.fillText(options.covenant.reference, size / 2, cursor + referenceHeight / 2)
  cursor += referenceHeight

  if (nameLine) {
    cursor += nameGap
    ctx.font = nameFont
    ctx.fillStyle = BRAND.accentPale
    ctx.fillText(nameLine, size / 2, cursor + nameHeight / 2)
  }

  ctx.textAlign = "left"
  ctx.textBaseline = "alphabetic"
  ctx.font = "600 26px Inter, Helvetica, Arial, sans-serif"
  ctx.fillStyle = "rgba(255, 255, 255, 0.92)"
  ctx.fillText(CHURCH, 48, size - 74)
  ctx.font = "400 22px Inter, Helvetica, Arial, sans-serif"
  ctx.fillStyle = BRAND.accentSoft
  ctx.fillText("Covenant Scripture " + YEAR, 48, size - 42)

  if (options.logo) {
    // The mark is a square emblem padded with white to a wider canvas, so draw
    // the centred square rather than squashing the whole file into a box.
    const logoSize = 116
    const logoX = size - logoSize - 48
    const logoY = size - logoSize - 48
    const source = Math.min(options.logo.naturalWidth, options.logo.naturalHeight)
    const sourceX = (options.logo.naturalWidth - source) / 2
    const sourceY = (options.logo.naturalHeight - source) / 2
    ctx.save()
    ctx.beginPath()
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(logoX, logoY, logoSize, logoSize, 22)
    } else {
      ctx.rect(logoX, logoY, logoSize, logoSize)
    }
    ctx.clip()
    ctx.drawImage(
      options.logo,
      sourceX,
      sourceY,
      source,
      source,
      logoX,
      logoY,
      logoSize,
      logoSize
    )
    ctx.restore()
  }

  return canvas.toDataURL("image/png")
}

/* --------------------------------------------------------------- component */

export default function CovenantFlow() {
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [covenant, setCovenant] = useState<Covenant | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [selectedImage, setSelectedImage] = useState<number | null>(null)
  const [userName, setUserName] = useState("")
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [stats, setStats] = useState<CovenantStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [shuffling, setShuffling] = useState(false)
  const [composing, setComposing] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [fatal, setFatal] = useState<string | null>(null)
  const [lottieBroken, setLottieBroken] = useState(false)
  const revealedRef = useRef<HTMLDivElement | null>(null)

  /** Only used to swap in a static mark if the animation cannot load. */
  const handleLottieRef = useCallback((instance: unknown) => {
    const animation = instance as {
      addEventListener?: (type: string, listener: () => void) => void
    } | null
    animation?.addEventListener?.("loadError", () => setLottieBroken(true))
  }, [])

  const refreshStats = useCallback(async () => {
    try {
      const response = await fetch("/api/stats", { cache: "no-store" })
      if (!response.ok) return
      setStats((await response.json()) as CovenantStats)
    } catch {
      /* counters are decorative - never surface a failure for them */
    }
  }, [])

  const bootstrap = useCallback(async () => {
    setLoading(true)
    setFatal(null)
    try {
      const response = await fetch("/api/covenants", { cache: "no-store" })
      if (!response.ok) throw new Error("Request failed with " + response.status)
      const data = (await response.json()) as CovenantListResponse
      setStats(data.stats)
      if (data.mine) {
        setCovenant(data.mine)
        setAccepted(data.mine.accepted)
        setNotice({
          tone: "info",
          text: "Welcome back - this is the covenant scripture you received.",
        })
        if (data.mine.accepted) setStep(2)
      }
    } catch {
      setFatal(
        "We could not reach the covenant server. Please check your connection and try again."
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  const reveal = useCallback(
    async (mode: "keep" | "new") => {
      setShuffling(true)
      setNotice(null)
      try {
        const response = await fetch("/api/covenants/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode }),
          cache: "no-store",
        })
        const payload = (await response.json().catch(() => null)) as
          | (ClaimResponse & { error?: string })
          | null

        if (!response.ok || !payload?.covenant) {
          throw new Error(payload?.error || "We could not assign a covenant scripture.")
        }

        // Let the book settle before the verse appears.
        await new Promise((resolve) => setTimeout(resolve, mode === "new" ? 900 : 700))

        setCovenant(payload.covenant)
        setAccepted(Boolean(payload.accepted))
        setSelectedImage(null)
        setImageUrl(null)
        setStep(1)
        await refreshStats()
        window.setTimeout(() => {
          revealedRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
        }, 80)
      } catch (error) {
        setNotice({
          tone: "error",
          text:
            error instanceof Error
              ? error.message
              : "We could not assign a covenant scripture.",
        })
      } finally {
        setShuffling(false)
      }
    },
    [refreshStats]
  )

  const accept = useCallback(async () => {
    setNotice(null)
    setStep(2)
    if (!covenant) return
    setAccepted(true)
    try {
      await fetch("/api/covenants/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ covenantId: covenant.id }),
        cache: "no-store",
      })
    } catch {
      /* the flow still works offline; accepting is only recorded server-side */
    }
  }, [covenant])

  const chooseAnother = useCallback(async () => {
    setCovenant(null)
    setAccepted(false)
    setSelectedImage(null)
    setUserName("")
    setImageUrl(null)
    setStep(1)
    setNotice(null)
    window.scrollTo({ top: 0, behavior: "smooth" })
    try {
      const response = await fetch("/api/covenants/release", {
        method: "POST",
        cache: "no-store",
      })
      if (response.ok) {
        const payload = (await response.json()) as { stats?: CovenantStats }
        if (payload.stats) setStats(payload.stats)
      }
    } catch {
      /* releasing is best-effort */
    }
  }, [])

  // Rebuild the shareable image whenever the personalised inputs change, so the
  // on-screen preview is byte-identical to the downloaded / shared file.
  useEffect(() => {
    if (!covenant || selectedImage === null) {
      setImageUrl(null)
      return
    }
    let cancelled = false
    setComposing(true)
    ;(async () => {
      try {
        const [background, logo] = await Promise.all([
          loadImage(BACKGROUNDS[selectedImage].src),
          loadImage(LOGO_SRC).catch(() => null),
        ])
        if (document.fonts?.ready) await document.fonts.ready
        const url = composeCovenantImage({ background, logo, covenant, userName })
        if (!cancelled) setImageUrl(url)
      } catch (error) {
        if (!cancelled) {
          setNotice({
            tone: "error",
            text:
              error instanceof Error
                ? error.message
                : "We could not build your image. Please pick another background.",
          })
        }
      } finally {
        if (!cancelled) setComposing(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [covenant, selectedImage, userName])

  const handleDownload = useCallback(() => {
    if (!imageUrl || !covenant) return
    const link = document.createElement("a")
    link.href = imageUrl
    link.download = "covenant-" + YEAR + "-" + covenant.id + ".png"
    document.body.appendChild(link)
    link.click()
    link.remove()
  }, [imageUrl, covenant])

  const handleShare = useCallback(async () => {
    if (!imageUrl || !covenant) return
    setNotice(null)
    try {
      const blob = await (await fetch(imageUrl)).blob()
      const file = new File([blob], "covenant-" + YEAR + ".png", { type: "image/png" })
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean
      }
      if (nav.share && (!nav.canShare || nav.canShare({ files: [file] }))) {
        await nav.share({
          files: [file],
          title: "My Covenant Scripture " + YEAR,
          text: covenant.scripture + " - " + covenant.reference,
        })
        return
      }
      window.open(imageUrl, "_blank", "noopener,noreferrer")
      setNotice({
        tone: "info",
        text: "This device cannot share files directly, so the image was opened in a new tab - save or send it from there.",
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return
      setNotice({
        tone: "error",
        text: "Sharing is not available here. Use Download image instead.",
      })
    }
  }, [imageUrl, covenant])

  /* ------------------------------------------------------------- rendering */

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={LOGO_SRC}
          alt=""
          aria-hidden="true"
          className="h-12 w-12 rounded-xl object-cover"
        />
        <div className="h-px w-40 overflow-hidden bg-gray-100">
          <div className="h-px w-1/2 animate-pulse bg-mint-500" />
        </div>
        <p className="text-sm text-gray-400">Preparing your covenant scripture</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-white text-gray-900">
      <header className="sticky top-0 z-40 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-6">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={LOGO_SRC}
              alt=""
              aria-hidden="true"
              className="h-9 w-9 rounded-lg object-cover"
            />
            <div className="leading-tight">
              <p className="text-sm font-semibold tracking-tight">TTCG</p>
              <p className="text-[11px] text-gray-400">Covenant Scripture {YEAR}</p>
            </div>
          </div>

          <nav aria-label="Progress" className="hidden items-center sm:flex">
            {STEPS.map((item, index) => (
              <div key={item.id} className="flex items-center">
                {index > 0 && <span className="mx-3 h-3 w-px bg-gray-200" aria-hidden />}
                <span
                  aria-current={step === item.id ? "step" : undefined}
                  className={cn(
                    "text-[11px] font-medium uppercase tracking-[0.16em] transition-colors",
                    step === item.id
                      ? "text-gray-900"
                      : step > item.id
                        ? "text-mint-700"
                        : "text-gray-300"
                  )}
                >
                  {item.label}
                </span>
              </div>
            ))}
          </nav>
        </div>
        <div className="h-px w-full bg-gray-100">
          <div
            className="h-px bg-mint-500 transition-all duration-500"
            style={{ width: (step / STEPS.length) * 100 + "%" }}
          />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6">
        {fatal && (
          <div className="mx-auto mt-16 max-w-md rounded-2xl border border-red-200 bg-red-50/60 p-6 text-center">
            <p className="text-sm text-red-700">{fatal}</p>
            <button
              type="button"
              onClick={() => void bootstrap()}
              className="mt-4 inline-flex items-center gap-2 rounded-full border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Try again
            </button>
          </div>
        )}

        {!fatal && notice && (
          <p
            aria-live="polite"
            className={cn(
              "mx-auto mt-10 max-w-2xl rounded-xl border px-4 py-3 text-center text-sm",
              notice.tone === "error"
                ? "border-red-200 bg-red-50/60 text-red-700"
                : "border-gray-200 bg-gray-50 text-gray-600"
            )}
          >
            {notice.text}
          </p>
        )}

        {!fatal && step === 1 && (
          <section className="animate-fadeIn pb-24 pt-14 sm:pt-20">
            <div className="mx-auto max-w-2xl">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-mint-700">
                Covenant scripture {YEAR}
              </p>
              <h1 className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl">
                Choose a covenant scripture
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-gray-500">
                {covenant
                  ? "This is the word set apart for you this year."
                  : "Click the book to receive the prophetic word the Lord has for you this year."}
              </p>
              {stats && stats.total > 0 && (
                <p className="mt-6 text-sm text-gray-400">
                  {stats.total} scriptures &middot;{" "}
                  {stats.people === 0
                    ? "be the first to receive one"
                    : stats.people +
                      (stats.people === 1 ? " person has" : " people have") +
                      " received theirs"}
                </p>
              )}
            </div>

            {!covenant ? (
              <button
                type="button"
                onClick={() => void reveal("keep")}
                disabled={shuffling}
                aria-label="Reveal my covenant scripture"
                className={cn(
                  "group mt-12 block w-full rounded-3xl border border-gray-200 bg-white p-8 text-center transition-colors hover:border-gray-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-mint-500 focus-visible:ring-offset-2 sm:p-12",
                  shuffling && "cursor-wait"
                )}
              >
                {/* Nothing sits behind the animation; a static mark only shows
                    if the bundled file fails to load. */}
                <div className="relative mx-auto aspect-square w-full max-w-sm">
                  {lottieBroken && (
                    <BookOpen
                      className="absolute inset-0 m-auto h-24 w-24 text-mint-700"
                      strokeWidth={1}
                    />
                  )}
                  <DotLottieReact
                    src="/animations/bible.lottie"
                    loop
                    autoplay
                    className="absolute inset-0 h-full w-full"
                    dotLottieRefCallback={handleLottieRef}
                  />
                </div>

                <span className="mt-8 flex items-center justify-center gap-2 text-sm text-gray-500">
                  {shuffling ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-mint-600" />
                      Revealing your covenant…
                    </>
                  ) : (
                    <span className="transition-colors group-hover:text-gray-900">
                      Click the book to receive
                    </span>
                  )}
                </span>
              </button>
            ) : (
              <div ref={revealedRef} className="animate-fadeIn mt-16 max-w-3xl">
                <div className="rounded-3xl bg-gray-950 p-8 sm:p-14">
                  <p className="text-center text-[11px] font-medium uppercase tracking-[0.2em] text-mint-300">
                    {covenant.series}
                  </p>
                  <p className="mt-7 text-center font-serif text-2xl leading-relaxed text-white sm:text-[28px]">
                    &ldquo;{covenant.scripture}&rdquo;
                  </p>
                  <p className="mt-7 text-center text-sm font-medium text-mint-300">
                    {covenant.reference}
                  </p>

                  <div className="mt-12 flex flex-col gap-3 sm:flex-row sm:justify-center">
                    <button
                      type="button"
                      onClick={() => void accept()}
                      className="rounded-full bg-white px-7 py-3 text-sm font-semibold text-gray-950 transition-colors hover:bg-gray-100"
                    >
                      Accept this covenant scripture
                    </button>
                    <button
                      type="button"
                      onClick={() => void reveal("new")}
                      disabled={shuffling}
                      className="rounded-full border border-white/15 px-7 py-3 text-sm font-medium text-gray-300 transition-colors hover:border-white/30 hover:text-white disabled:opacity-50"
                    >
                      Start again
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {!fatal && step === 2 && covenant && (
          <section className="animate-fadeIn pb-24 pt-14 sm:pt-20">
            <div className="mx-auto max-w-2xl">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-mint-700">
                Step two
              </p>
              <h2 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">
                Make it yours
              </h2>
              <p className="mt-5 text-base leading-relaxed text-gray-500">
                {accepted
                  ? "Saved to this browser - come back any time to download it again."
                  : "Pick a background and add your name, then download the image."}
              </p>
            </div>

            <div className="mt-12 overflow-hidden rounded-3xl border border-gray-200 bg-gray-50">
              {imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={imageUrl}
                  alt={
                    "Covenant scripture preview: " +
                    covenant.reference +
                    (userName.trim() ? " for " + userName.trim() : "")
                  }
                  className="h-auto w-full"
                />
              ) : (
                <div className="flex aspect-square w-full items-center justify-center">
                  <span className="flex items-center gap-2 text-sm text-gray-400">
                    {composing ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-mint-600" />
                        Composing your image…
                      </>
                    ) : (
                      "Choose a background below"
                    )}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-14">
              <h3 className="text-[11px] font-medium uppercase tracking-[0.2em] text-gray-400">
                Background
              </h3>
              <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-5">
                {BACKGROUNDS.map((background, index) => (
                  <button
                    key={background.src}
                    type="button"
                    onClick={() => setSelectedImage(index)}
                    aria-pressed={selectedImage === index}
                    aria-label={background.name}
                    className={cn(
                      "relative overflow-hidden rounded-xl transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-mint-500 focus-visible:ring-offset-2",
                      selectedImage === index
                        ? "ring-2 ring-mint-500 ring-offset-2"
                        : "ring-1 ring-gray-200 hover:ring-gray-400"
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={background.src}
                      alt={background.name}
                      className="aspect-square w-full object-cover"
                    />
                    {selectedImage === index && (
                      <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-mint-700">
                        <Check className="h-3 w-3 text-white" strokeWidth={3} />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-14">
              <label
                htmlFor="covenant-name"
                className="text-[11px] font-medium uppercase tracking-[0.2em] text-gray-400"
              >
                Your name <span className="normal-case tracking-normal">(optional)</span>
              </label>
              <input
                id="covenant-name"
                type="text"
                inputMode="text"
                autoComplete="name"
                maxLength={60}
                placeholder="Enter your name"
                value={userName}
                onChange={(event) => setUserName(event.target.value)}
                className="mt-4 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-base text-gray-900 outline-none transition-colors placeholder:text-gray-300 focus:border-mint-500 focus:ring-2 focus:ring-mint-100"
              />
              <p className="mt-3 text-xs text-gray-400">
                Appears on the image as &ldquo;I am {"{your name}"}, this is my covenant
                scripture for {YEAR}&rdquo;.
              </p>
            </div>

            <div className="mt-14 flex flex-col-reverse gap-3 border-t border-gray-100 pt-8 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded-full px-6 py-3 text-sm font-medium text-gray-500 transition-colors hover:text-gray-900"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep(3)
                  setNotice(null)
                  window.scrollTo({ top: 0, behavior: "smooth" })
                }}
                disabled={!imageUrl}
                className="rounded-full bg-mint-700 px-7 py-3 text-sm font-semibold text-white transition-colors hover:bg-mint-800 disabled:bg-gray-100 disabled:text-gray-400"
              >
                Continue
              </button>
            </div>
          </section>
        )}

        {!fatal && step === 3 && covenant && imageUrl && (
          <section className="animate-fadeIn pb-24 pt-14 sm:pt-20">
            <div className="mx-auto max-w-2xl">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-mint-700">
                Step three
              </p>
              <h2 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">
                Your covenant scripture is ready
              </h2>
              <p className="mt-5 text-base leading-relaxed text-gray-500">
                Download it, or share it with your family and friends.
              </p>
            </div>

            <div className="mt-12 overflow-hidden rounded-3xl border border-gray-200">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl}
                alt={"Your covenant scripture " + covenant.reference}
                className="h-auto w-full"
              />
            </div>

            <div className="mt-8 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleDownload}
                className="flex items-center justify-center gap-2 rounded-full bg-mint-700 px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-mint-800"
              >
                <Download className="h-4 w-4" />
                Download image
              </button>
              <button
                type="button"
                onClick={() => void handleShare()}
                className="flex items-center justify-center gap-2 rounded-full border border-gray-200 px-6 py-3.5 text-sm font-medium text-gray-700 transition-colors hover:border-gray-400 hover:text-gray-900"
              >
                <Share2 className="h-4 w-4" />
                Share
              </button>
            </div>

            <button
              type="button"
              onClick={() => void chooseAnother()}
              className="mt-8 text-sm text-gray-400 underline-offset-4 transition-colors hover:text-gray-600 hover:underline"
            >
              Choose another covenant scripture
            </button>
          </section>
        )}
      </main>

      <footer className="border-t border-gray-100">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            {/* The church name follows in text, so the mark is decorative. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={LOGO_SRC}
              alt=""
              aria-hidden="true"
              className="h-11 w-11 shrink-0 rounded-xl object-cover"
            />
            <div>
              <p className="text-sm font-medium">{CHURCH}</p>
              <p className="text-xs text-gray-400">Raising Generals for God.</p>
            </div>
          </div>
          <p className="text-xs text-gray-400">
            &copy; {YEAR} TTCG. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  )
}
