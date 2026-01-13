import { useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

type ImageType = 'keyframe' | 'subtitle'

type ImageItem = {
  id: string
  file: File
  type: ImageType
  manualKeyframe: boolean
  previewUrl: string
}

type GlobalSettings = {
  outputWidth: 720 | 1080
  enableKeyframeGap: boolean
  gapSize: number
  backgroundColor: '#FFFFFF' | '#000000' | '#333333'
  bottomKeepRatio: number
  watermarkText: string
  jpgQuality: number
}

type PreparedItem = {
  item: ImageItem
  bitmap: ImageBitmap | HTMLImageElement
  cropTop: number
  cropHeight: number
  cropWidth: number
  cropLeft: number
  scaledHeight: number
  gapBefore: number
}

const DEFAULT_SETTINGS: GlobalSettings = {
  outputWidth: 720,
  enableKeyframeGap: false,
  gapSize: 8,
  backgroundColor: '#FFFFFF',
  bottomKeepRatio: 0.2,
  watermarkText: '',
  jpgQuality: 0.9,
}

const MAX_IMAGES = 30
const KEEP_MIN = 0.1
const KEEP_MAX = 0.8

const EXAMPLES = [
  { label: 'With keyframe', detail: 'Keyframe + subtitle stack' },
  { label: 'Dark gap', detail: 'Gap on, dark background' },
  { label: 'Clean subtitles', detail: 'Bottom keep at 0.2' },
  { label: 'Movie exchange', detail: '720px export' },
  { label: 'Series recap', detail: '1080px export' },
  { label: 'High volume', detail: 'Auto split output' },
]

const AI_TOOLS = [
  { title: 'Cinematic Prompt Kit', detail: 'Shot lists and visual beats.' },
  { title: 'Moodboard Sparks', detail: 'Curated palettes for scenes.' },
  { title: 'Dialogue Polisher', detail: 'Sharper lines, more impact.' },
  { title: 'Trailer Beats', detail: 'Structure a teaser in minutes.' },
  { title: 'Storyboard Generator', detail: 'Frames that guide edits.' },
  { title: 'Character Notes', detail: 'Cast-focused prompt guides.' },
  { title: 'TikTok Hook Lab', detail: 'Open strong, keep watch time.' },
  { title: 'Poster Concepts', detail: 'Concept art directions.' },
]

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function SortableRow({
  item,
  index,
  isLocked,
  onToggleType,
  onMoveTop,
}: {
  item: ImageItem
  index: number
  isLocked: boolean
  onToggleType: () => void
  onMoveTop: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-3 rounded-2xl border border-black/10 bg-white/70 p-3 shadow-sm transition ${
        isDragging ? 'opacity-70' : ''
      }`}
    >
      <button
        type="button"
        className="grid h-10 w-10 place-items-center rounded-xl border border-black/10 bg-white text-xs font-semibold"
        {...attributes}
        {...listeners}
      >
        Drag
      </button>
      <div className="h-16 w-16 overflow-hidden rounded-xl border border-black/10 bg-white">
        <img src={item.previewUrl} alt={`Upload ${index + 1}`} className="h-full w-full object-cover" />
      </div>
      <div className="flex-1">
        <div className="text-sm font-semibold">Image {index + 1}</div>
        <div className="text-xs uppercase tracking-wide text-black/60">
          {item.type === 'keyframe' ? 'Keyframe' : 'Subtitle-only'}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onMoveTop}
          className="rounded-full border border-black/10 px-3 py-1 text-xs font-semibold"
        >
          Move to Top
        </button>
        <button
          type="button"
          onClick={onToggleType}
          disabled={isLocked}
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            isLocked
              ? 'cursor-not-allowed border border-black/10 bg-black/5 text-black/40'
              : 'border border-black/20 bg-black/90 text-white'
          }`}
        >
          {isLocked ? 'Locked Keyframe' : 'Toggle Type'}
        </button>
      </div>
    </div>
  )
}

function getMaxHeight(width: number) {
  return width === 720 ? 18000 : 12000
}

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    return await createImageBitmap(file)
  }

  return await new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Image decode failed.'))
    }
    img.src = url
  })
}

function getBitmapSize(bitmap: ImageBitmap | HTMLImageElement) {
  if ('width' in bitmap && 'height' in bitmap) {
    return { width: bitmap.width, height: bitmap.height }
  }
  return { width: 0, height: 0 }
}

async function prepareItems(
  items: ImageItem[],
  settings: GlobalSettings
): Promise<{ prepared: PreparedItem[]; oversize: boolean }>
{
  const keepRatio = clamp(settings.bottomKeepRatio, KEEP_MIN, KEEP_MAX)
  const keyframeCount = items.filter((item) => item.type === 'keyframe').length

  const prepared: PreparedItem[] = []
  let oversize = false

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    const bitmap = await loadBitmap(item.file)
    const { width, height } = getBitmapSize(bitmap)
    const cropTop = item.type === 'subtitle' ? Math.round(height * (1 - keepRatio)) : 0
    const cropHeight = item.type === 'subtitle' ? Math.round(height * keepRatio) : height
    const cropWidth = width
    const cropLeft = 0
    const scale = settings.outputWidth / cropWidth
    const scaledHeight = Math.round(cropHeight * scale)
    const gapBefore =
      settings.enableKeyframeGap &&
      keyframeCount >= 2 &&
      item.type === 'keyframe' &&
      index !== 0
        ? settings.gapSize
        : 0

    const maxHeight = getMaxHeight(settings.outputWidth)
    if (scaledHeight > maxHeight) {
      oversize = true
    }

    prepared.push({
      item,
      bitmap,
      cropTop,
      cropHeight,
      cropWidth,
      cropLeft,
      scaledHeight,
      gapBefore,
    })
  }

  return { prepared, oversize }
}

function drawWatermark(
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number,
  height: number
) {
  if (!text.trim()) {
    return
  }

  const trimmed = text.slice(0, 20)
  const size = width === 720 ? 18 : 24
  ctx.save()
  ctx.globalAlpha = 0.45
  ctx.fillStyle = '#111111'
  ctx.font = `${size}px "Space Grotesk", "Sora", sans-serif`
  ctx.textAlign = 'right'
  ctx.textBaseline = 'bottom'
  ctx.fillText(trimmed, width - 16, height - 12)
  ctx.restore()
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function buildSegments(prepared: PreparedItem[], maxHeight: number) {
  const segments: PreparedItem[][] = []
  let current: PreparedItem[] = []
  let height = 0

  prepared.forEach((item) => {
    const gap = current.length === 0 ? 0 : item.gapBefore
    if (height + gap + item.scaledHeight > maxHeight && current.length > 0) {
      segments.push(current)
      current = []
      height = 0
    }

    const nextGap = current.length === 0 ? 0 : item.gapBefore
    current.push({ ...item, gapBefore: nextGap })
    height += nextGap + item.scaledHeight
  })

  if (current.length > 0) {
    segments.push(current)
  }

  return segments
}

export default function App() {
  const [items, setItems] = useState<ImageItem[]>([])
  const [settings, setSettings] = useState<GlobalSettings>(DEFAULT_SETTINGS)
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState('')
  const [exportInfo, setExportInfo] = useState<string>('')
  const uploadRef = useRef<HTMLInputElement | null>(null)
  const prevItemsRef = useRef<ImageItem[]>([])

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const summary = useMemo(() => {
    const total = items.length
    const keyframes = items.filter((item) => item.type === 'keyframe').length
    const width = settings.outputWidth
    const maxHeight = getMaxHeight(width)
    const estimatedHeight = items.length * Math.round(width * 0.35)
    const risk = estimatedHeight > maxHeight * 1.2 ? 'High' : estimatedHeight > maxHeight ? 'Medium' : 'Low'
    return { total, keyframes, width, maxHeight, risk }
  }, [items, settings.outputWidth])

  useEffect(() => {
    const prevItems = prevItemsRef.current
    const currentIds = new Set(items.map((item) => item.id))
    prevItems.forEach((item) => {
      if (!currentIds.has(item.id)) {
        URL.revokeObjectURL(item.previewUrl)
      }
    })
    prevItemsRef.current = items
  }, [items])

  useEffect(() => {
    return () => {
      prevItemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    }
  }, [])

  function enforceKeyframeRules(nextItems: ImageItem[], previousFirstId?: string) {
    const updated = nextItems.map((item) => ({ ...item }))

    if (previousFirstId) {
      const previousFirst = updated.find((item) => item.id === previousFirstId)
      if (previousFirst && !previousFirst.manualKeyframe) {
        const previousIndex = updated.findIndex((item) => item.id === previousFirstId)
        if (previousIndex !== 0) {
          previousFirst.type = 'subtitle'
        }
      }
    }

    if (updated[0]) {
      updated[0].type = 'keyframe'
      if (!updated[0].manualKeyframe) {
        updated[0].manualKeyframe = false
      }
    }

    return updated
  }

  function handleUpload(files: FileList | null) {
    if (!files) return
    const existing = items.length
    const allowed = Math.max(0, MAX_IMAGES - existing)
    const selected = Array.from(files).slice(0, allowed)

    if (files.length > allowed) {
      setMessage(`Only ${MAX_IMAGES} images allowed. Extra files were ignored.`)
    }

    const nextItems: ImageItem[] = selected.map((file, index) => {
      const id = `${file.name}-${file.lastModified}-${index}-${Math.random().toString(36).slice(2)}`
      const previewUrl = URL.createObjectURL(file)
      return {
        id,
        file,
        previewUrl,
        type: 'subtitle',
        manualKeyframe: false,
      }
    })

    const combined = [...items, ...nextItems]
    const updated = enforceKeyframeRules(combined, items[0]?.id)
    setItems(updated)
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const oldIndex = items.findIndex((item) => item.id === active.id)
    const newIndex = items.findIndex((item) => item.id === over.id)
    const reordered = arrayMove(items, oldIndex, newIndex)
    const updated = enforceKeyframeRules(reordered, items[0]?.id)
    setItems(updated)
  }

  function toggleType(id: string) {
    setItems((prev) =>
      prev.map((item, index) => {
        if (item.id !== id) return item
        if (index === 0) return item
        if (item.type === 'keyframe') {
          return { ...item, type: 'subtitle', manualKeyframe: false }
        }
        return { ...item, type: 'keyframe', manualKeyframe: true }
      })
    )
  }

  function moveToTop(id: string) {
    const index = items.findIndex((item) => item.id === id)
    if (index <= 0) return
    const reordered = arrayMove(items, index, 0)
    const updated = enforceKeyframeRules(reordered, items[0]?.id)
    setItems(updated)
  }

  async function handleExport() {
    if (items.length === 0) {
      setMessage('Upload at least one image to export.')
      return
    }

    if (items.length > MAX_IMAGES) {
      setMessage('Too many images. Max is 30.')
      return
    }

    setExporting(true)
    setMessage('Preparing images...')
    setExportInfo('')

    try {
      const { prepared, oversize } = await prepareItems(items, settings)
      const maxHeight = getMaxHeight(settings.outputWidth)
      const segments = buildSegments(prepared, maxHeight)

      for (let index = 0; index < segments.length; index += 1) {
        const segment = segments[index]
        const height = segment.reduce(
          (sum, item) => sum + item.gapBefore + item.scaledHeight,
          0
        )
        const canvas = document.createElement('canvas')
        canvas.width = settings.outputWidth
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          throw new Error('Canvas not supported.')
        }

        if (settings.enableKeyframeGap) {
          ctx.fillStyle = settings.backgroundColor
          ctx.fillRect(0, 0, canvas.width, canvas.height)
        }

        let y = 0
        segment.forEach((entry) => {
          y += entry.gapBefore
          ctx.drawImage(
            entry.bitmap,
            entry.cropLeft,
            entry.cropTop,
            entry.cropWidth,
            entry.cropHeight,
            0,
            y,
            settings.outputWidth,
            entry.scaledHeight
          )
          y += entry.scaledHeight
        })

        drawWatermark(ctx, settings.watermarkText, canvas.width, canvas.height)

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (result) => {
              if (!result) {
                reject(new Error('Export failed.'))
                return
              }
              resolve(result)
            },
            'image/jpeg',
            settings.jpgQuality
          )
        })

        const filename = `linestack_${String(index + 1).padStart(2, '0')}.jpg`
        downloadBlob(blob, filename)
      }

      if (oversize) {
        setExportInfo('One image is taller than the segment limit. It exported in its own file.')
      }

      setMessage('Export complete.')
    } catch (error) {
      const err = error as Error
      setMessage(err.message || 'Export failed. Please retry.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="text-ink">
      <header className="sticky top-0 z-50 border-b border-black/5 bg-chalk/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="text-lg font-semibold">LineStack</div>
          <nav className="hidden items-center gap-6 text-sm font-semibold md:flex">
            <a href="#tool" className="transition hover:text-ember">
              Try LineStack
            </a>
            <a href="#examples" className="transition hover:text-ember">
              Examples
            </a>
            <a href="#pro" className="transition hover:text-ember">
              Go Pro
            </a>
            <a
              href="#tool"
              className="rounded-full bg-ink px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white"
            >
              Try LineStack
            </a>
          </nav>
          <a
            href="#tool"
            className="rounded-full bg-ink px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white md:hidden"
          >
            Try LineStack
          </a>
        </div>
      </header>

      <section className="hero-glow">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 pb-20 pt-16 md:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-6">
            <div className="tag-pill inline-flex">100% Free · No Sign-Up · Instant Export</div>
            <h1 className="text-4xl font-semibold leading-tight md:text-5xl">
              LineStack — Free Dialogue Screenshot Stitcher
            </h1>
            <p className="text-base text-black/70 md:text-lg">
              Turn TV and movie dialogue screenshots into a clean vertical story image —
              perfect for X, Reddit, Instagram, and TikTok.
            </p>
            <p className="text-sm uppercase tracking-[0.2em] text-black/50">
              Stack dialogue screenshots into a clean vertical story.
            </p>
            <div className="flex flex-wrap gap-3">
              <a
                href="#tool"
                className="rounded-full bg-ink px-6 py-3 text-sm font-semibold text-white"
              >
                Try LineStack
                <span className="block text-xs font-normal text-white/70">No account · No upload</span>
              </a>
              <a
                href="#examples"
                className="rounded-full border border-black/20 px-6 py-3 text-sm font-semibold"
              >
                See Examples
              </a>
            </div>
            <div className="grid gap-3 text-sm text-black/70">
              <div>Completely Free — no hidden limits, no watermark traps</div>
              <div>No Sign-Up Needed — open and use immediately</div>
              <div>Local Processing — your screenshots stay on your device</div>
            </div>
            <div className="text-xs text-black/60">
              LineStack works entirely in your browser. Your images are never uploaded to any server.
            </div>
          </div>
          <div className="section-card pattern-grid animate-float p-6">
            <div className="space-y-4">
              <div className="text-sm font-semibold uppercase tracking-[0.2em] text-ember">
                How it feels
              </div>
              <div className="rounded-3xl bg-white p-5 shadow-soft">
                <div className="space-y-4">
                  <div className="h-28 w-full rounded-2xl bg-[linear-gradient(120deg,#1E6B88_0%,#9FD3C7_60%,#F5F2EC_100%)]" />
                  <div className="h-20 w-full rounded-2xl bg-[linear-gradient(120deg,#FF6A3D_0%,#FFD2C2_70%,#F5F2EC_100%)]" />
                  <div className="h-16 w-full rounded-2xl bg-[linear-gradient(120deg,#0B0D10_0%,#4B545E_70%,#F5F2EC_100%)]" />
                </div>
              </div>
              <div className="text-sm text-black/60">
                Clean stack. Keyframes stay full size. Subtitles stay readable.
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-12">
        <div className="grid gap-6 md:grid-cols-3">
          {[
            { title: 'Upload dialogue screenshots', step: '1' },
            { title: 'Mark keyframes and set bottom keep', step: '2' },
            { title: 'Export JPG instantly (720 or 1080)', step: '3' },
          ].map((item) => (
            <div key={item.step} className="section-card p-6">
              <div className="text-xs font-semibold uppercase tracking-[0.2em] text-black/50">
                Step {item.step}
              </div>
              <div className="mt-3 text-lg font-semibold">{item.title}</div>
            </div>
          ))}
        </div>
      </section>

      <section id="tool" className="mx-auto max-w-6xl px-6 pb-16">
        <div className="section-card overflow-hidden">
          <div className="border-b border-black/10 px-6 py-5">
            <div className="text-sm uppercase tracking-[0.2em] text-black/50">
              Free Dialogue Screenshot Stitcher (No Sign-Up)
            </div>
            <div className="mt-2 text-2xl font-semibold">Use LineStack now</div>
            <div className="mt-2 text-sm text-black/60">
              Max 30 images · Export JPG · Default width 720
            </div>
          </div>
          <div className="grid gap-6 p-6 lg:grid-cols-[1.05fr_0.95fr]">
            <div className="space-y-6">
              <div className="rounded-2xl border border-dashed border-black/20 bg-white/60 p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold">Upload screenshots</div>
                    <div className="text-xs text-black/50">PNG or JPG files · Max 30</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => uploadRef.current?.click()}
                    className="rounded-full bg-ink px-5 py-2 text-xs font-semibold uppercase tracking-wide text-white"
                  >
                    Upload
                  </button>
                  <input
                    ref={uploadRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(event) => handleUpload(event.target.files)}
                    className="hidden"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="text-sm font-semibold">Image list and ordering</div>
                {items.length === 0 ? (
                  <div className="rounded-2xl border border-black/10 bg-white/60 p-6 text-sm text-black/50">
                    Upload screenshots to begin stacking.
                  </div>
                ) : (
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext items={items.map((item) => item.id)} strategy={verticalListSortingStrategy}>
                      <div className="space-y-3">
                        {items.map((item, index) => (
                          <SortableRow
                            key={item.id}
                            item={item}
                            index={index}
                            isLocked={index === 0}
                            onToggleType={() => toggleType(item.id)}
                            onMoveTop={() => moveToTop(item.id)}
                          />
                        ))}
                      </div>
                    </SortableContext>
                  </DndContext>
                )}
              </div>

              <div className="rounded-2xl border border-black/10 bg-white/70 p-5">
                <div className="text-sm font-semibold">Subtitle Bottom Keep Bar</div>
                <div className="mt-3 flex items-center gap-4">
                  <input
                    type="range"
                    min={KEEP_MIN}
                    max={KEEP_MAX}
                    step={0.01}
                    value={settings.bottomKeepRatio}
                    onChange={(event) =>
                      setSettings((prev) => ({
                        ...prev,
                        bottomKeepRatio: Number(event.target.value),
                      }))
                    }
                    className="range-thumb h-2 w-full"
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-black/10 bg-white/70 p-5">
                <div className="text-sm font-semibold">Export settings</div>
                <div className="mt-4 grid gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-xs font-semibold uppercase tracking-[0.2em] text-black/50">
                      Width
                    </div>
                    {[720, 1080].map((width) => (
                      <button
                        key={width}
                        type="button"
                        onClick={() => setSettings((prev) => ({ ...prev, outputWidth: width as 720 | 1080 }))}
                        className={`rounded-full px-4 py-1 text-xs font-semibold ${
                          settings.outputWidth === width
                            ? 'bg-ink text-white'
                            : 'border border-black/15 bg-white'
                        }`}
                      >
                        {width}px
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-black/50">
                      <input
                        type="checkbox"
                        checked={settings.enableKeyframeGap}
                        onChange={(event) =>
                          setSettings((prev) => ({ ...prev, enableKeyframeGap: event.target.checked }))
                        }
                      />
                      Keyframe gap
                    </label>
                    <div className="text-xs text-black/50">8px</div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-xs font-semibold uppercase tracking-[0.2em] text-black/50">
                      Background
                    </div>
                    {(['#FFFFFF', '#000000', '#333333'] as const).map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setSettings((prev) => ({ ...prev, backgroundColor: color }))}
                        disabled={!settings.enableKeyframeGap}
                        className={`h-8 w-8 rounded-full border ${
                          settings.backgroundColor === color
                            ? 'border-2 border-ink'
                            : 'border-black/20'
                        } ${
                          !settings.enableKeyframeGap
                            ? 'cursor-not-allowed opacity-40'
                            : 'cursor-pointer'
                        }`}
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-xs font-semibold uppercase tracking-[0.2em] text-black/50">
                      Watermark
                    </div>
                    <input
                      type="text"
                      value={settings.watermarkText}
                      onChange={(event) =>
                        setSettings((prev) => ({ ...prev, watermarkText: event.target.value }))
                      }
                      maxLength={20}
                      className="flex-1 rounded-full border border-black/15 bg-white px-3 py-1 text-xs"
                      placeholder="Your handle (optional)"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-6">
              <div className="rounded-2xl border border-black/10 bg-white/70 p-5">
                <div className="text-sm font-semibold">Summary</div>
                <div className="mt-4 grid gap-2 text-sm text-black/60">
                  <div>Images: {summary.total}</div>
                  <div>Keyframes: {summary.keyframes}</div>
                  <div>Width: {summary.width}px</div>
                  <div>Export risk: {summary.risk}</div>
                  <div>Split limit: {summary.maxHeight.toLocaleString()}px</div>
                </div>
              </div>

              <div className="rounded-2xl border border-black/10 bg-white/70 p-5">
                <div className="text-sm font-semibold">Export status</div>
                <div className="mt-3 text-sm text-black/60">
                  {message || 'Ready to export. Your images stay on your device.'}
                </div>
                {exportInfo && <div className="mt-2 text-xs text-black/50">{exportInfo}</div>}
              </div>

              <div className="rounded-2xl border border-black/10 bg-white/70 p-5">
                <div className="text-sm font-semibold">Export JPG</div>
                <div className="mt-4 space-y-3">
                  <button
                    type="button"
                    onClick={handleExport}
                    disabled={exporting}
                    className="w-full rounded-full bg-ember px-5 py-3 text-sm font-semibold text-white shadow-glow"
                  >
                    {exporting ? 'Exporting...' : 'Export JPG'}
                  </button>
                  <div className="text-xs text-black/60">
                    Free forever. No uploads. Your images stay on your device.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="examples" className="mx-auto max-w-6xl px-6 pb-16">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs uppercase tracking-[0.2em] text-black/50">LineStack Examples</div>
            <div className="mt-2 text-2xl font-semibold">LineStack Examples</div>
          </div>
        </div>
        <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {EXAMPLES.map((example) => (
            <div key={example.label} className="section-card p-4">
              <div className="canvas-preview h-40 rounded-2xl" />
              <div className="mt-4 text-sm font-semibold">{example.label}</div>
              <div className="text-xs text-black/60">{example.detail}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-16">
        <div className="section-card p-6">
          <div className="text-xs uppercase tracking-[0.2em] text-black/50">
            More Free AI Tools and Inspirations
          </div>
          <div className="mt-2 text-2xl font-semibold">More Free AI Tools and Inspirations</div>
          <p className="mt-2 text-sm text-black/60">
            Explore trending inspirations and prompts to spark creativity.
          </p>
          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {AI_TOOLS.map((tool) => (
              <div key={tool.title} className="rounded-2xl border border-black/10 bg-white/70 p-4">
                <div className="h-20 rounded-xl bg-[linear-gradient(120deg,#1E6B88_0%,#9FD3C7_70%,#F5F2EC_100%)]" />
                <div className="mt-3 text-sm font-semibold">{tool.title}</div>
                <div className="text-xs text-black/60">{tool.detail}</div>
                <button
                  type="button"
                  className="mt-3 text-xs font-semibold uppercase tracking-wide text-ember"
                >
                  Explore
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-16">
        <div className="section-card p-6">
          <div className="text-xs uppercase tracking-[0.2em] text-black/50">FAQ</div>
          <div className="mt-2 text-2xl font-semibold">Frequently Asked Questions</div>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-black/10 bg-white/70 p-4">
              <div className="text-sm font-semibold">Is LineStack really free?</div>
              <div className="mt-2 text-sm text-black/60">
                Yes. LineStack is 100% free to use, with no sign-up, no paywalls, and no hidden limits.
              </div>
            </div>
            <div className="rounded-2xl border border-black/10 bg-white/70 p-4">
              <div className="text-sm font-semibold">Do I need to create an account?</div>
              <div className="mt-2 text-sm text-black/60">
                No. You can start using LineStack instantly without creating an account.
              </div>
            </div>
            <div className="rounded-2xl border border-black/10 bg-white/70 p-4">
              <div className="text-sm font-semibold">What does LineStack do?</div>
              <div className="mt-2 text-sm text-black/60">
                LineStack stitches TV or movie dialogue screenshots into a single clean vertical story image for sharing.
              </div>
            </div>
            <div className="rounded-2xl border border-black/10 bg-white/70 p-4">
              <div className="text-sm font-semibold">Are my images uploaded to a server?</div>
              <div className="mt-2 text-sm text-black/60">
                No. All processing runs locally in your browser. Your screenshots stay on your device.
              </div>
            </div>
            <div className="rounded-2xl border border-black/10 bg-white/70 p-4">
              <div className="text-sm font-semibold">What export formats and sizes are supported?</div>
              <div className="mt-2 text-sm text-black/60">
                LineStack exports JPG images. You can choose 720px (default) or 1080px width.
              </div>
            </div>
            <div className="rounded-2xl border border-black/10 bg-white/70 p-4">
              <div className="text-sm font-semibold">Why did I get multiple output images?</div>
              <div className="mt-2 text-sm text-black/60">
                Very long conversations may be automatically split into multiple JPG files to keep exports stable.
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="pro" className="mx-auto max-w-6xl px-6 pb-16">
        <div className="section-card flex flex-col gap-6 p-6 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="text-xs uppercase tracking-[0.2em] text-black/50">Go Pro (Optional)</div>
            <div className="mt-2 text-2xl font-semibold">Go Pro</div>
            <p className="mt-2 text-sm text-black/60">
              LineStack is free forever. Go Pro is for creators who want advanced features and workflows.
            </p>
          </div>
          <button type="button" className="rounded-full border border-black/15 px-6 py-3 text-sm font-semibold">
            Notify me
          </button>
        </div>
      </section>

      <footer className="border-t border-black/10 bg-chalk/80 py-10">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 text-sm text-black/60 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <span>Privacy</span>
            <span>Terms</span>
            <span>Contact</span>
          </div>
          <div>Free · No Sign-Up · Runs Locally</div>
        </div>
      </footer>
    </div>
  )
}
