"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import dynamic from "next/dynamic"
import {
  BookOpen,
  Check,
  ChevronRight,
  Download,
  Heart,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Share2,
  Sparkles,
} from "lucide-react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { cn } from "@/lib/utils"
import type {
  ClaimResponse,
  Covenant,
  CovenantListResponse,
  CovenantStats,
} from "@/lib/types"

/**
 * The book animation is bundled with the repo (public/animations/bible.lottie),
 * so the reveal does not depend on an external CDN and cannot be broken by
 * network policy. The static book icons sit behind it as a fallback.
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
  accent: "#2FB37E", // mint-500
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
  const seriesLines = wrapText(ctx, options.covenant.series.toUpperCase(), size * 0.82).slice(0, 2)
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
  const revealedRef = useRef<HTMLDivElement | null>(null)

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

        // Let the shuffle animation finish before the verse appears.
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
        text: "Sharing is not available here. Use Download Image instead.",
      })
    }
  }, [imageUrl, covenant])

  /* ------------------------------------------------------------- rendering */

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-white via-white to-mint-50">
        <div className="text-center">
          <div className="relative mx-auto mb-6 h-24 w-24">
            <div className="absolute inset-0 rounded-full border-4 border-gray-200" />
            <div className="absolute inset-0 animate-spin rounded-full border-4 border-mint-500 border-t-transparent" />
            <BookOpen className="absolute inset-0 m-auto h-10 w-10 text-mint-700" />
          </div>
          <p className="mb-2 text-xl font-semibold text-gray-900">
            Loading Divine Covenants...
          </p>
          <p className="text-sm text-gray-600">Preparing your sacred scriptures</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-white via-white to-mint-50">
      <header className="sticky top-0 z-50 border-b border-gray-200 bg-white/80 shadow-sm backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center space-x-4">
            <div className="relative">
              <div className="absolute inset-0 rounded-full bg-mint-400 opacity-30 blur-lg" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={LOGO_SRC}
                alt="The Transfiguration City Of God Church"
                className="relative h-14 w-14 rounded-2xl object-cover"
                width={56}
                height={56}
              />
            </div>
            <div>
              <p className="text-2xl font-bold tracking-tight text-gray-900">TTCG</p>
              <p className="text-xs font-medium text-gray-600">
                Covenant Scripture {YEAR}
              </p>
            </div>
          </div>

          <nav aria-label="Progress" className="hidden items-center space-x-1 sm:flex">
            {STEPS.map((item, index) => (
              <div key={item.id} className="flex items-center">
                <div className="flex flex-col items-center">
                  <div
                    aria-current={step === item.id ? "step" : undefined}
                    className={cn(
                      "flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold transition-all duration-300",
                      step >= item.id
                        ? "scale-110 bg-gradient-to-br from-mint-400 to-mint-600 text-white shadow-lg"
                        : "border-2 border-gray-200 bg-gray-100 text-gray-400"
                    )}
                  >
                    {step > item.id ? <Check className="h-5 w-5" /> : item.id}
                  </div>
                  <span
                    className={cn(
                      "mt-1 text-[11px] font-semibold uppercase tracking-wide",
                      step >= item.id ? "text-mint-700" : "text-gray-400"
                    )}
                  >
                    {item.label}
                  </span>
                </div>
                {index < STEPS.length - 1 && (
                  <div
                    className={cn(
                      "mx-1 mb-4 h-0.5 w-8 transition-all duration-300",
                      step > item.id ? "bg-mint-400" : "bg-gray-200"
                    )}
                  />
                )}
              </div>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        {fatal && (
          <div className="mx-auto max-w-2xl">
            <Alert
              variant="destructive"
              className="border-red-200 bg-red-50 text-red-900"
            >
              <AlertDescription className="flex flex-col items-start gap-4 text-red-900">
                <span>{fatal}</span>
                <button
                  type="button"
                  onClick={() => void bootstrap()}
                  className="inline-flex items-center rounded-lg bg-red-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-800"
                >
                  <RefreshCw className="mr-2 h-4 w-4" />
                  Try again
                </button>
              </AlertDescription>
            </Alert>
          </div>
        )}

        {!fatal && notice && (
          <div aria-live="polite" className="mx-auto mb-8 max-w-3xl">
            <Alert
              className={cn(
                "border-2",
                notice.tone === "error"
                  ? "border-red-200 bg-red-50 text-red-900"
                  : "border-mint-300 bg-mint-50 text-mint-800"
              )}
            >
              <AlertDescription
                className={cn(
                  notice.tone === "error" ? "text-red-900" : "text-mint-800"
                )}
              >
                {notice.text}
              </AlertDescription>
            </Alert>
          </div>
        )}

        {!fatal && step === 1 && (
          <div className="animate-fadeIn">
            <div className="mb-14 text-center">
              <div className="mb-4 inline-block">
                <span className="inline-flex items-center rounded-full bg-gradient-to-r from-mint-400 to-mint-500 px-4 py-2 text-sm font-bold text-white shadow-md">
                  <Sparkles className="mr-2 h-4 w-4" />
                  Divine Selection
                </span>
              </div>
              <h1 className="text-balance mb-6 text-4xl font-bold leading-tight text-gray-900 sm:text-6xl">
                Choose a Covenant
                <br />
                <span className="bg-gradient-to-r from-mint-600 to-mint-700 bg-clip-text text-transparent">
                  Scripture
                </span>
              </h1>
              <p className="text-balance mx-auto max-w-2xl text-lg leading-relaxed text-gray-600 sm:text-xl">
                Click the sacred book below to reveal your personal scripture for{" "}
                {YEAR}
              </p>
              {stats && stats.total > 0 && (
                <p className="mt-6 text-sm font-medium text-mint-800">
                  {stats.total} covenant scriptures &middot;{" "}
                  {stats.people === 0
                    ? "be the first to receive one"
                    : stats.people +
                      (stats.people === 1 ? " person has" : " people have") +
                      " received theirs"}
                </p>
              )}
            </div>

            {!covenant ? (
              <div className="mx-auto max-w-2xl">
                <button
                  type="button"
                  onClick={() => void reveal("keep")}
                  disabled={shuffling}
                  aria-label="Reveal my covenant scripture"
                  className={cn(
                    "group relative block w-full rounded-3xl text-left focus:outline-none focus-visible:ring-4 focus-visible:ring-mint-300",
                    shuffling && "cursor-wait"
                  )}
                >
                  <div className="absolute inset-0 rounded-3xl bg-gradient-to-br from-mint-400/20 to-mint-500/20 blur-3xl transition-all duration-500 group-hover:from-mint-400/30 group-hover:to-mint-500/30" />
                  <div className="relative rounded-3xl border border-gray-200 bg-white p-10 shadow-2xl transition-all duration-300 group-hover:border-mint-400 group-hover:shadow-mint-200/50 sm:p-16">
                    <div className="flex flex-col items-center justify-center space-y-8">
                      <div
                        className={cn(
                          "relative flex h-56 w-56 items-center justify-center transition-transform duration-500 sm:h-64 sm:w-64",
                          shuffling && "scale-110"
                        )}
                      >
                        <div className="flex h-full w-full items-center justify-center rounded-3xl bg-gradient-to-br from-mint-500 to-mint-600 shadow-2xl">
                          <BookOpen className="h-28 w-28 text-white drop-shadow-lg sm:h-32 sm:w-32" strokeWidth={1.5} />
                        </div>
                        <div className="absolute inset-0">
                          <DotLottieReact
                            src="/animations/bible.lottie"
                            loop
                            autoplay
                            className="h-full w-full"
                          />
                        </div>
                        {shuffling && (
                          <div className="absolute inset-0 flex items-center justify-center rounded-3xl bg-white/70 backdrop-blur-sm">
                            <Loader2 className="h-16 w-16 animate-spin text-mint-700" />
                          </div>
                        )}
                      </div>

                      <div className="space-y-3 text-center">
                        <h2 className="text-2xl font-bold text-gray-900 sm:text-3xl">
                          {shuffling ? "Revealing Your Covenant..." : "Click to Receive"}
                        </h2>
                        <p className="text-base text-gray-600 sm:text-lg">
                          {shuffling
                            ? "The Holy Spirit is moving..."
                            : "Your divine scripture awaits"}
                        </p>
                        {!shuffling && (
                          <div className="flex items-center justify-center space-x-2 pt-2 text-sm font-semibold text-mint-700">
                            <Sparkles className="h-4 w-4" />
                            <span>Tap the book to begin</span>
                            <Sparkles className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                    </div>

                    {shuffling && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-3 overflow-hidden rounded-3xl">
                        {[0, 1, 2, 3, 4, 5, 6].map((index) => (
                          <div
                            key={index}
                            className="animate-shuffle h-40 w-28 rounded-xl border border-mint-300/50 bg-gradient-to-br from-mint-400/30 to-mint-500/30 shadow-xl backdrop-blur-md"
                            style={{ animationDelay: (index * 0.12) + "s" }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </button>
              </div>
            ) : (
              <div ref={revealedRef} className="animate-slideUp mx-auto max-w-3xl">
                <div className="rounded-3xl border border-gray-200 bg-white/95 p-6 shadow-2xl backdrop-blur-xl sm:p-10">
                  <div className="relative mb-8 overflow-hidden rounded-2xl bg-gradient-to-br from-gray-800 to-gray-900 p-8 sm:p-10">
                    <div className="absolute left-0 top-0 h-1 w-full bg-gradient-to-r from-mint-400 via-mint-500 to-mint-400" />
                    <div className="absolute -right-20 -top-20 h-40 w-40 rounded-full bg-mint-400/10 blur-3xl" />
                    <div className="absolute -bottom-20 -left-20 h-40 w-40 rounded-full bg-mint-500/10 blur-3xl" />

                    <p className="relative z-10 mb-5 text-center text-[11px] font-semibold uppercase tracking-[0.22em] text-mint-400/90">
                      {covenant.series}
                    </p>
                    <p className="relative z-10 mb-8 text-center font-serif text-2xl leading-relaxed text-white sm:text-3xl">
                      &ldquo;{covenant.scripture}&rdquo;
                    </p>
                    <div className="relative z-10 flex items-center justify-center space-x-2">
                      <div className="h-px w-12 bg-gradient-to-r from-transparent to-mint-400" />
                      <p className="text-xl font-bold text-mint-400">
                        {covenant.reference}
                      </p>
                      <div className="h-px w-12 bg-gradient-to-l from-transparent to-mint-400" />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => void reveal("new")}
                      disabled={shuffling}
                      className="rounded-xl border border-gray-300 bg-gray-100 px-6 py-4 font-semibold text-gray-800 transition-all hover:border-gray-400 hover:bg-gray-200 disabled:opacity-60"
                    >
                      Start Again
                    </button>
                    <button
                      type="button"
                      onClick={() => void accept()}
                      className="flex items-center justify-center space-x-2 rounded-xl bg-gradient-to-r from-mint-500 to-mint-600 px-6 py-4 font-bold text-white shadow-lg transition-all hover:from-mint-600 hover:to-mint-700 hover:shadow-xl"
                    >
                      <span>Accept This Covenant Scripture</span>
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {!fatal && step === 2 && covenant && (
          <div className="animate-fadeIn">
            <div className="mb-10 text-center">
              <div className="mb-4 inline-block">
                <span className="inline-flex items-center rounded-full bg-gradient-to-r from-mint-400 to-mint-500 px-4 py-2 text-sm font-bold text-white shadow-md">
                  Personalise
                </span>
              </div>
              <h2 className="text-balance mb-4 text-3xl font-bold text-gray-900 sm:text-5xl">
                Customize Your Covenant Scripture
              </h2>
              <p className="text-balance text-lg text-gray-600 sm:text-xl">
                Choose a background and add your personal touch
              </p>
            </div>

            <div className="mx-auto max-w-6xl rounded-3xl border border-gray-200 bg-white/95 p-6 shadow-2xl backdrop-blur-xl sm:p-10">
              <div className="mb-10">
                <h3 className="mb-6 flex items-center text-2xl font-bold text-gray-900">
                  <span className="mr-3 flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-mint-400 to-mint-500">
                    <ImageIcon className="h-5 w-5 text-white" />
                  </span>
                  Preview
                </h3>
                <div className="relative overflow-hidden rounded-2xl border-2 border-gray-200 shadow-2xl">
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
                    <div className="flex aspect-square w-full items-center justify-center bg-gray-50">
                      <div className="text-center">
                        {composing || selectedImage !== null ? (
                          <Loader2 className="mx-auto mb-4 h-10 w-10 animate-spin text-mint-700" />
                        ) : (
                          <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-mint-400 to-mint-500 shadow-lg">
                            <ImageIcon className="h-10 w-10 text-white" />
                          </div>
                        )}
                        <p className="text-lg font-medium text-gray-600">
                          {selectedImage === null
                            ? "Select a background image below"
                            : "Composing your image..."}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="mb-10">
                <h3 className="mb-6 flex items-center text-xl font-bold text-gray-900 sm:text-2xl">
                  <span className="mr-3 flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-mint-400 to-mint-500">
                    <Sparkles className="h-5 w-5 text-white" />
                  </span>
                  Choose Background
                </h3>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5">
                  {BACKGROUNDS.map((background, index) => (
                    <button
                      key={background.src}
                      type="button"
                      onClick={() => setSelectedImage(index)}
                      aria-pressed={selectedImage === index}
                      aria-label={background.name}
                      className={cn(
                        "relative overflow-hidden rounded-xl transition-all duration-300 hover:scale-105 focus:outline-none focus-visible:ring-4 focus-visible:ring-mint-300",
                        selectedImage === index
                          ? "scale-105 shadow-2xl ring-4 ring-mint-500"
                          : "ring-2 ring-gray-200 hover:ring-mint-300"
                      )}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={background.src}
                        alt={background.name}
                        className="h-28 w-full object-cover sm:h-36"
                      />
                      {selectedImage === index && (
                        <span className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-mint-400/30 to-mint-500/30">
                          <span className="rounded-full bg-white p-2 shadow-lg">
                            <Check className="h-6 w-6 text-mint-700" />
                          </span>
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mb-10">
                <h3 className="mb-4 flex items-center text-xl font-bold text-gray-900 sm:text-2xl">
                  <span className="mr-3 flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-mint-400 to-mint-500">
                    <Heart className="h-5 w-5 text-white" />
                  </span>
                  Add Your Name (Optional)
                </h3>
                <label htmlFor="covenant-name" className="sr-only">
                  Your name as it should appear on the image
                </label>
                <input
                  id="covenant-name"
                  type="text"
                  inputMode="text"
                  autoComplete="name"
                  maxLength={60}
                  placeholder="Enter your name..."
                  value={userName}
                  onChange={(event) => setUserName(event.target.value)}
                  className="w-full rounded-xl border-2 border-gray-200 bg-white px-6 py-4 text-lg text-gray-900 placeholder-gray-400 transition-all focus:border-mint-500 focus:outline-none focus:ring-4 focus:ring-mint-300"
                />
                <p className="mt-3 text-sm text-gray-500">
                  Shown on your image as &ldquo;I am {"{your name}"}, this is my
                  covenant scripture for {YEAR}&rdquo;.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded-xl border border-gray-300 bg-gray-100 px-6 py-4 font-semibold text-gray-800 transition-all hover:border-gray-400 hover:bg-gray-200"
                >
                  Back to Selection
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStep(3)
                    setNotice(null)
                    window.scrollTo({ top: 0, behavior: "smooth" })
                  }}
                  disabled={!imageUrl}
                  className="flex items-center justify-center space-x-2 rounded-xl bg-gradient-to-r from-mint-500 to-mint-600 px-6 py-4 font-bold text-white shadow-lg transition-all hover:from-mint-600 hover:to-mint-700 hover:shadow-xl disabled:from-gray-300 disabled:to-gray-400 disabled:shadow-none"
                >
                  <span>Continue</span>
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {!fatal && step === 3 && covenant && imageUrl && (
          <div className="animate-fadeIn">
            <div className="mb-10 text-center">
              <div className="mb-4 inline-block">
                <span className="inline-flex items-center rounded-full bg-gradient-to-r from-mint-400 to-mint-500 px-4 py-2 text-sm font-bold text-white shadow-md">
                  Complete
                </span>
              </div>
              <h2 className="text-balance mb-4 text-3xl font-bold text-gray-900 sm:text-5xl">
                Your Covenant Scripture Is Ready!
              </h2>
              <p className="text-balance text-lg text-gray-600 sm:text-xl">
                Download or share your personalised covenant scripture
              </p>
            </div>

            <div className="mx-auto max-w-5xl rounded-3xl border border-gray-200 bg-white/95 p-6 shadow-2xl backdrop-blur-xl sm:p-10">
              <div className="mb-8 overflow-hidden rounded-2xl border-2 border-gray-200 shadow-2xl">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageUrl}
                  alt={"Your covenant scripture " + covenant.reference}
                  className="h-auto w-full"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={handleDownload}
                  className="group flex items-center justify-center space-x-3 rounded-xl bg-gray-800 px-6 py-4 font-bold text-white shadow-lg transition-all hover:bg-gray-900 hover:shadow-xl sm:py-5"
                >
                  <Download className="h-5 w-5 group-hover:animate-bounce sm:h-6 sm:w-6" />
                  <span className="text-base sm:text-lg">Download Image</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="group flex items-center justify-center space-x-3 rounded-xl bg-gray-700 px-6 py-4 font-bold text-white shadow-lg transition-all hover:bg-gray-800 hover:shadow-xl sm:py-5"
                >
                  <Share2 className="h-5 w-5 transition-transform group-hover:rotate-12 sm:h-6 sm:w-6" />
                  <span className="text-base sm:text-lg">Share</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => void chooseAnother()}
                className="mt-6 w-full rounded-xl bg-gray-200 px-6 py-4 font-semibold text-gray-800 transition-all hover:bg-gray-300"
              >
                Choose Another Covenant Scripture
              </button>
            </div>
          </div>
        )}

        {!fatal && accepted && step === 2 && (
          <p className="mx-auto mt-8 max-w-3xl text-center text-sm text-gray-500">
            Your scripture is saved to this browser. Come back any time to download
            the image again.
          </p>
        )}
      </main>

      <footer className="mt-20 border-t-4 border-mint-500 bg-gray-900 py-12 text-white">
        <div className="mx-auto max-w-7xl px-4 text-center sm:px-6 lg:px-8">
          {/* The church name is spelled out below, so the mark is decorative. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={LOGO_SRC}
            alt=""
            aria-hidden="true"
            className="mx-auto mb-8 h-24 w-24 rounded-3xl object-cover ring-1 ring-white/15 sm:h-28 sm:w-28"
            width={112}
            height={112}
          />
          <h3 className="mb-3 text-xl font-bold sm:text-2xl">{CHURCH}</h3>
          <p className="mb-5 text-gray-400">Raising Generals for God.</p>
          <p className="text-sm text-gray-500">
            &copy; {YEAR} TTCG. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  )
}
