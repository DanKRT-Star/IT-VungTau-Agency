import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Send, type LucideIcon } from 'lucide-react'
import type { MobileComposerConfig } from '../../stores/useMobileComposerStore'

import './liquid-bottom-bar.css'

const HEIGHT = 72
const COMPOSER_HEIGHT = 60
const CENTER_Y = HEIGHT / 2
const CORNER_R = 18
const COMPOSER_CORNER_R = 30
const FILLET_R = 8
const STROKE_INSET = 0.5
const RADIUS = 28
const BUBBLE_SIZE = 46
const ICON_SIZE = 22
// Độ đẩy bubble + icon active lên trên so với các icon còn lại
const ACTIVE_OFFSET_Y = 20
const MAX_WIDTH = 400
const MAX_GAP = 92

// Kích thước ô input & nút bên trong thanh composer sau khi morph
const COMPOSER_INPUT_LEFT = 50
const COMPOSER_INPUT_RIGHT_PAD = 52
const COMPOSER_INPUT_HEIGHT = 42
const MAX_COMPOSER_INPUT_HEIGHT = 114
const COMPOSER_INPUT_TOP = HEIGHT - COMPOSER_HEIGHT + (COMPOSER_HEIGHT - COMPOSER_INPUT_HEIGHT) / 2 // 21

// Đồng bộ thông số spring physics với LiquidSidebar
const STIFFNESS = 210
const DAMPING = 22
const MASS = 1
const STRETCH = 12

// Spring cho morph nav <-> composer (ổn định mượt trong ~400ms)
const MORPH_STIFFNESS = 225
const MORPH_DAMPING = 26

const TOP_EDGE = STROKE_INSET
const ACTIVE_CENTER_Y = CENTER_Y - ACTIVE_OFFSET_Y

export interface LiquidBottomBarItem {
  id: string
  label: string
  icon: LucideIcon
  isActive: boolean
  to?: string
  onClick?: () => void
  ariaExpanded?: boolean
  disabled?: boolean
}

interface LiquidBottomBarProps {
  items: LiquidBottomBarItem[]
  composer?: MobileComposerConfig | null
  searchOpen?: boolean
  onSearchClose?: () => void
  renderSearch?: (close: () => void) => ReactNode
  ariaLabel?: string
}

function getBarMetrics(count: number, width = 366) {
  const isDense = count >= 6
  const isTight = width < 340
  const cornerR = isDense ? (isTight ? 10 : 14) : isTight ? 14 : CORNER_R
  const filletR = isDense ? (isTight ? 4 : 5) : isTight ? 5 : FILLET_R
  const radius = isDense ? (isTight ? 21 : 24) : isTight ? 24 : RADIUS
  const bubbleSize = isDense ? (isTight ? 38 : 42) : isTight ? 42 : BUBBLE_SIZE
  const iconSize = isTight ? 18 : isDense ? 20 : ICON_SIZE
  const maxNotchBulge = ACTIVE_CENTER_Y + radius - TOP_EDGE
  const filletCenterDist = radius + filletR
  const filletDy = ACTIVE_CENTER_Y - (TOP_EDGE + filletR)
  const filletOffsetX = Math.sqrt(
    Math.max(0, filletCenterDist * filletCenterDist - filletDy * filletDy)
  )
  const minCurveX = STROKE_INSET + cornerR + filletOffsetX
  const bubbleTop = Math.round(ACTIVE_CENTER_Y - bubbleSize / 2)
  return {
    cornerR,
    filletR,
    radius,
    bubbleSize,
    iconSize,
    maxNotchBulge,
    filletCenterDist,
    minCurveX,
    bubbleTop,
  }
}

type BarMetrics = ReturnType<typeof getBarMetrics>

function getItemCenterX(index: number, count: number, width: number, metrics: BarMetrics): number {
  if (count <= 1) return width / 2
  const minPad = metrics.minCurveX
  const maxSpan = Math.max(0, width - minPad * 2)
  const pad = Math.max(minPad, (width - MAX_GAP * (count - 1)) / 2)
  const span = Math.min(maxSpan, Math.max(0, width - pad * 2))
  const startX = (width - span) / 2
  return startX + (span * index) / (count - 1)
}

// Tạo đường cong lõm ở cạnh trên ôm đồng tâm quanh bubble (nối tiếp tuyến G1),
// đồng thời nội suy mượt lên phẳng khi morph progress tăng 0 -> 1.
function createMorphPath(
  width: number,
  x: number | null,
  barHeight: number,
  cornerR: number,
  notchFactor: number,
  metrics: BarMetrics,
  totalHeight = HEIGHT
): string {
  const leftEdge = STROKE_INSET
  const rightEdge = width - STROKE_INSET
  const topEdge = totalHeight - barHeight + STROKE_INSET
  const bottomEdge = totalHeight - STROKE_INSET
  const safeCorner = Math.min(cornerR, barHeight / 2 - 0.5)
  const t = Math.max(0, Math.min(1, notchFactor))

  if (x === null || t <= 0.002) {
    return `
      M${leftEdge + safeCorner} ${topEdge}
      H${rightEdge - safeCorner}
      Q${rightEdge} ${topEdge} ${rightEdge} ${topEdge + safeCorner}
      V${bottomEdge - safeCorner}
      Q${rightEdge} ${bottomEdge} ${rightEdge - safeCorner} ${bottomEdge}
      H${leftEdge + safeCorner}
      Q${leftEdge} ${bottomEdge} ${leftEdge} ${bottomEdge - safeCorner}
      V${topEdge + safeCorner}
      Q${leftEdge} ${topEdge} ${leftEdge + safeCorner} ${topEdge}
      Z
    `
  }

  // Di chuyển tâm vòng tròn lõm lên trên theo notchFactor -> luôn giữ tiếp tuyến G1 liên tục
  const bulge = metrics.maxNotchBulge * t
  const activeCenterY = topEdge - metrics.radius + bulge
  const filletCenterY = topEdge + metrics.filletR
  const filletDy = activeCenterY - filletCenterY
  const filletOffsetX = Math.sqrt(
    Math.max(
      0,
      metrics.filletCenterDist * metrics.filletCenterDist - filletDy * filletDy
    )
  )
  const tangentOffsetX = (metrics.radius / metrics.filletCenterDist) * filletOffsetX
  const tangentY = filletCenterY + (metrics.filletR / metrics.filletCenterDist) * filletDy
  const largeArcFlag = tangentY > activeCenterY ? 0 : 1

  const minCurveX = STROKE_INSET + safeCorner + filletOffsetX
  const maxCurveX = Math.max(minCurveX, width - minCurveX)
  const centerX = Math.max(minCurveX, Math.min(maxCurveX, x))

  const filletLeftX = centerX - filletOffsetX
  const filletRightX = centerX + filletOffsetX
  const tangentLeftX = centerX - tangentOffsetX
  const tangentRightX = centerX + tangentOffsetX

  return `
    M${leftEdge + safeCorner} ${topEdge}

    H${filletLeftX}
    A${metrics.filletR} ${metrics.filletR} 0 0 1 ${tangentLeftX} ${tangentY}

    A${metrics.radius} ${metrics.radius} 0 ${largeArcFlag} 0 ${tangentRightX} ${tangentY}

    A${metrics.filletR} ${metrics.filletR} 0 0 1 ${filletRightX} ${topEdge}

    H${rightEdge - safeCorner}
    Q${rightEdge} ${topEdge} ${rightEdge} ${topEdge + safeCorner}
    V${bottomEdge - safeCorner}
    Q${rightEdge} ${bottomEdge} ${rightEdge - safeCorner} ${bottomEdge}
    H${leftEdge + safeCorner}
    Q${leftEdge} ${bottomEdge} ${leftEdge} ${bottomEdge - safeCorner}
    V${topEdge + safeCorner}
    Q${leftEdge} ${topEdge} ${leftEdge + safeCorner} ${topEdge}
    Z
  `
}

function getInitialWidth(): number {
  if (typeof window === 'undefined') return 366
  return Math.max(280, Math.min(MAX_WIDTH, window.innerWidth - 24))
}

function toCssPath(d: string): string {
  return `path("${d.replace(/\s+/g, ' ').trim()}")`
}

export default function LiquidBottomBar({
  items,
  composer = null,
  searchOpen = false,
  onSearchClose,
  renderSearch,
  ariaLabel = 'Điều hướng nhanh',
}: LiquidBottomBarProps) {
  const rimId = useId()
  const barRef = useRef<HTMLElement>(null)
  const glassRef = useRef<HTMLDivElement>(null)
  const shadowPathRef = useRef<SVGPathElement>(null)
  const pathRef = useRef<SVGPathElement>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  const bubbleGradRef = useRef<HTMLSpanElement>(null)
  const bubbleInputRef = useRef<HTMLSpanElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const [barWidth, setBarWidth] = useState<number>(getInitialWidth)
  const [draftState, setDraftState] = useState({ convId: '', text: '' })
  const [composerExtra, setComposerExtra] = useState(0)
  const isComposer = Boolean(composer)
  const isSearch = Boolean(searchOpen && !isComposer)
  const activeConvId = composer?.conversationId ?? ''
  const draft = draftState.convId === activeConvId ? draftState.text : ''
  const setDraft = (text: string) => setDraftState({ convId: activeConvId, text })
  const activeConvIdRef = useRef(activeConvId)
  const extraHeight = isComposer && draft.length > 0 ? composerExtra : 0
  const totalHeight = HEIGHT + extraHeight
  const extraRef = useRef(extraHeight)

  const metrics = useMemo(() => getBarMetrics(items.length, barWidth), [items.length, barWidth])
  const metricsRef = useRef<BarMetrics>(metrics)
  const activeIndex = items.findIndex((item) => item.isActive)
  const hasActive = activeIndex >= 0
  const initialX = hasActive ? getItemCenterX(activeIndex, items.length, barWidth, metrics) : null

  const [mountWidth] = useState(barWidth)
  const [mountX] = useState(initialX)

  const targetRef = useRef<number>(initialX ?? barWidth / 2)
  const positionRef = useRef<number>(initialX ?? barWidth / 2)
  const velocityRef = useRef<number>(0)

  const morphRef = useRef<number>(isComposer ? 1 : 0)
  const morphVelRef = useRef<number>(0)
  const targetMorphRef = useRef<number>(isComposer ? 1 : 0)

  const widthRef = useRef<number>(barWidth)
  const prevWidthRef = useRef<number>(barWidth)
  const prevHasActiveRef = useRef<boolean>(hasActive)
  const hasActiveRef = useRef<boolean>(hasActive)

  const frameRef = useRef<number | null>(null)
  const lastTimeRef = useRef<number>(0)

  useEffect(() => {
    const el = barRef.current
    if (!el) return

    const updateWidth = () => {
      const next = Math.round(el.getBoundingClientRect().width)
      if (next > 0) setBarWidth(next)
    }

    updateWidth()
    const observer = new ResizeObserver(updateWidth)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    widthRef.current = barWidth
    hasActiveRef.current = hasActive
    targetMorphRef.current = isComposer ? 1 : 0
    extraRef.current = extraHeight
    metricsRef.current = metrics
    activeConvIdRef.current = activeConvId
  }, [barWidth, hasActive, isComposer, extraHeight, metrics, activeConvId])

  useEffect(() => {
    const root = document.documentElement
    if (isComposer) {
      root.style.setProperty('--mobile-composer-h', `${COMPOSER_HEIGHT + extraHeight + 12}px`)
    } else {
      root.style.removeProperty('--mobile-composer-h')
    }
    return () => {
      root.style.removeProperty('--mobile-composer-h')
    }
  }, [isComposer, extraHeight])

  useEffect(() => {
    if (!isSearch) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onSearchClose?.()
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [isSearch, onSearchClose])

  useEffect(() => {
    const syncShape = (d: string) => {
      if (pathRef.current) {
        pathRef.current.setAttribute('d', d)
      }
      if (shadowPathRef.current) {
        shadowPathRef.current.setAttribute('d', d)
      }
      if (glassRef.current) {
        glassRef.current.style.clipPath = toCssPath(d)
      }
    }

    const applyVisuals = (pos: number, scaleX: number, scaleY: number, morphRaw: number) => {
      const currentWidth = widthRef.current
      const m = metricsRef.current
      const clampedMorph = Math.max(0, Math.min(1, morphRaw))
      const notchFactor = Math.max(0, 1 - clampedMorph)
      const extra = extraRef.current * clampedMorph
      const curTotalH = HEIGHT + extra

      const curHeight = HEIGHT + (COMPOSER_HEIGHT + extra - HEIGHT) * clampedMorph
      const curCornerR = m.cornerR + (COMPOSER_CORNER_R - m.cornerR) * clampedMorph
      const showNotch = hasActiveRef.current || clampedMorph > 0.002

      const d = createMorphPath(
        currentWidth,
        showNotch ? pos : null,
        curHeight,
        curCornerR,
        hasActiveRef.current ? notchFactor : 0,
        m,
        curTotalH
      )
      syncShape(d)

      if (bubbleRef.current) {
        const startW = m.bubbleSize
        const startH = m.bubbleSize
        const startLeft = pos - startW / 2
        const startTop = m.bubbleTop + extra
        const startR = m.bubbleSize / 2

        const endLeft = COMPOSER_INPUT_LEFT
        const endTop = COMPOSER_INPUT_TOP
        const endW = Math.max(120, currentWidth - COMPOSER_INPUT_LEFT - COMPOSER_INPUT_RIGHT_PAD)
        const endH = COMPOSER_INPUT_HEIGHT + extra
        const endR = Math.min(COMPOSER_INPUT_HEIGHT / 2, endH / 2)

        // Cho phép morphRaw nhích nhẹ qua 1.0/0.0 để cảm nhận đàn hồi liquid khi ổn định
        const curLeft = startLeft + (endLeft - startLeft) * morphRaw
        const curTop = startTop + (endTop - startTop) * morphRaw
        const curW = Math.max(36, startW + (endW - startW) * morphRaw)
        const curH = Math.max(36, startH + (endH - startH) * morphRaw)
        const curR = Math.max(18, startR + (endR - startR) * clampedMorph)

        const bubbleOpacity = hasActiveRef.current ? 1 : clampedMorph
        bubbleRef.current.style.opacity = String(bubbleOpacity)
        bubbleRef.current.style.left = `${curLeft}px`
        bubbleRef.current.style.top = `${curTop}px`
        bubbleRef.current.style.width = `${curW}px`
        bubbleRef.current.style.height = `${curH}px`
        bubbleRef.current.style.borderRadius = `${curR}px`
        bubbleRef.current.style.transform = `scale(${scaleX}, ${scaleY})`
        bubbleRef.current.style.boxShadow =
          `0 4px ${12 - 6 * clampedMorph}px color-mix(in srgb, var(--t-warning) ${Math.round(34 * (1 - clampedMorph))}%, transparent), ` +
          `0 0 ${14 - 8 * clampedMorph}px color-mix(in srgb, var(--t-primary) ${Math.round(28 * (1 - clampedMorph))}%, transparent)`
      }

      if (bubbleGradRef.current) {
        bubbleGradRef.current.style.opacity = String(Math.max(0, 1 - clampedMorph * 1.15))
      }
      if (bubbleInputRef.current) {
        bubbleInputRef.current.style.opacity = String(clampedMorph)
      }
    }

    const widthChanged = prevWidthRef.current !== barWidth
    prevWidthRef.current = barWidth

    const nextTarget = hasActive
      ? getItemCenterX(activeIndex, items.length, barWidth, metrics)
      : targetRef.current
    targetRef.current = nextTarget

    const becameActive = !prevHasActiveRef.current && hasActive
    prevHasActiveRef.current = hasActive

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const morphDelta = Math.abs(targetMorphRef.current - morphRef.current)

    if (
      prefersReducedMotion ||
      (widthChanged && morphDelta < 0.01) ||
      (!hasActive && morphDelta < 0.01 && !isComposer) ||
      (becameActive && morphDelta < 0.01)
    ) {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
      positionRef.current = nextTarget
      velocityRef.current = 0
      morphRef.current = targetMorphRef.current
      morphVelRef.current = 0
      applyVisuals(nextTarget, 1, 1, morphRef.current)
      return
    }

    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }

    lastTimeRef.current = 0

    const animate = (time: number) => {
      if (lastTimeRef.current === 0) {
        lastTimeRef.current = time
      }

      const deltaTime = Math.min((time - lastTimeRef.current) / 1000, 0.032)
      lastTimeRef.current = time

      // Spring vị trí tab ngang
      const target = targetRef.current
      let position = positionRef.current
      let velocity = velocityRef.current
      const disp = target - position
      const acc = (STIFFNESS * disp - DAMPING * velocity) / MASS
      velocity += acc * deltaTime
      position += velocity * deltaTime

      const posSettled = Math.abs(target - position) < 0.05 && Math.abs(velocity) < 0.05
      if (posSettled) {
        position = target
        velocity = 0
      }
      positionRef.current = position
      velocityRef.current = velocity

      // Spring morph nav <-> composer (~400ms)
      const morphTarget = targetMorphRef.current
      let morph = morphRef.current
      let morphVel = morphVelRef.current
      const mDisp = morphTarget - morph
      const mAcc = (MORPH_STIFFNESS * mDisp - MORPH_DAMPING * morphVel) / MASS
      morphVel += mAcc * deltaTime
      morph += morphVel * deltaTime

      const morphSettled = Math.abs(morphTarget - morph) < 0.002 && Math.abs(morphVel) < 0.002
      if (morphSettled) {
        morph = morphTarget
        morphVel = 0
      }
      morphRef.current = morph
      morphVelRef.current = morphVel

      // Kéo giãn hữu cơ khi trượt ngang giữa các tab
      const posStretch = Math.min((Math.abs(velocity) / 1000) * STRETCH, 0.35)
      // Nhịp đàn hồi nhẹ theo phương dọc/ngang khi bubble kéo giãn thành composer
      const morphStretch = Math.min(Math.abs(morphVel) * 0.025, 0.06)
      const scaleX = 1 + posStretch + morphStretch
      const scaleY = 1 - posStretch * 0.5 - morphStretch * 0.7

      applyVisuals(position, scaleX, scaleY, morph)

      if (!posSettled || !morphSettled) {
        frameRef.current = requestAnimationFrame(animate)
      } else {
        frameRef.current = null
        lastTimeRef.current = 0
      }
    }

    frameRef.current = requestAnimationFrame(animate)

    return () => {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
      lastTimeRef.current = 0
    }
  }, [activeIndex, barWidth, hasActive, isComposer, items.length, extraHeight, metrics])

  if (items.length === 0) return null

  const initialPath = createMorphPath(
    mountWidth,
    mountX,
    isComposer ? COMPOSER_HEIGHT + extraHeight : HEIGHT,
    isComposer ? COMPOSER_CORNER_R : metrics.cornerR,
    isComposer ? 0 : 1,
    metrics,
    totalHeight
  )

  const syncComposerHeight = (el: HTMLTextAreaElement) => {
    el.style.height = `${COMPOSER_INPUT_HEIGHT}px`
    const nextH = Math.min(
      MAX_COMPOSER_INPUT_HEIGHT,
      Math.max(COMPOSER_INPUT_HEIGHT, el.scrollHeight)
    )
    el.style.height = `${nextH}px`
    setComposerExtra(nextH - COMPOSER_INPUT_HEIGHT)
  }

  const handleBack = (e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.currentTarget.blur()
    composer?.onBack?.()
  }

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!composer || composer.sending) return
    const sentConvId = activeConvId
    const sentDraft = draft
    const text = sentDraft.trim()
    if (!text) return
    const ok = await composer.onSend(text)
    if (ok) {
      setDraftState((prev) =>
        prev.convId === sentConvId && prev.text === sentDraft
          ? { convId: sentConvId, text: '' }
          : prev
      )
      const el = textareaRef.current
      if (
        el &&
        el.isConnected &&
        el.value === sentDraft &&
        activeConvIdRef.current === sentConvId
      ) {
        setComposerExtra(0)
        el.style.height = `${COMPOSER_INPUT_HEIGHT}px`
        if (el.closest('.liquid-bottom-bar.is-composer')) {
          el.focus()
        }
      }
    }
  }

  return (
    <div className="liquid-bottom-bar-shell">
      <div
        className={`liquid-bottom-bar__backdrop ${isSearch ? 'is-open' : ''}`}
        onClick={() => onSearchClose?.()}
        aria-hidden="true"
      />
      <aside
        ref={barRef}
        className={`liquid-bottom-bar ${isComposer ? 'is-composer' : ''} ${
          isSearch ? 'is-search' : ''
        }`}
        style={
          {
            '--active-offset-y': `${ACTIVE_OFFSET_Y}px`,
            ...(isSearch ? {} : { height: `${totalHeight}px` }),
          } as CSSProperties
        }
        aria-label={isSearch ? 'Tìm kiếm nhanh' : undefined}
      >
        <svg
          className="liquid-bottom-bar__shadow"
          width={barWidth}
          height={totalHeight}
          viewBox={`0 0 ${barWidth} ${totalHeight}`}
          aria-hidden="true"
        >
          <path ref={shadowPathRef} d={initialPath} />
        </svg>

        <div
          ref={glassRef}
          className="liquid-bottom-bar__glass"
          style={{ clipPath: toCssPath(initialPath) }}
          aria-hidden="true"
        />

        <svg
          className="liquid-bottom-bar__svg"
          width={barWidth}
          height={totalHeight}
          viewBox={`0 0 ${barWidth} ${totalHeight}`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={rimId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--glass-rim-top)" />
              <stop offset="100%" stopColor="var(--glass-rim-bottom)" />
            </linearGradient>
          </defs>
          <path
            ref={pathRef}
            className="liquid-bottom-bar__path"
            d={initialPath}
            stroke={`url(#${rimId})`}
            strokeWidth={1.25}
          />
        </svg>

        {/* Bubble morph trực tiếp thành vỏ ô input */}
        <div
          ref={bubbleRef}
          className="liquid-bottom-bar__bubble"
          style={{
            opacity: hasActive || isComposer ? 1 : 0,
            left: isComposer
              ? COMPOSER_INPUT_LEFT
              : (mountX ?? mountWidth / 2) - metrics.bubbleSize / 2,
            top: isComposer ? COMPOSER_INPUT_TOP : metrics.bubbleTop,
            width: isComposer
              ? Math.max(120, mountWidth - COMPOSER_INPUT_LEFT - COMPOSER_INPUT_RIGHT_PAD)
              : metrics.bubbleSize,
            height: isComposer ? COMPOSER_INPUT_HEIGHT + extraHeight : metrics.bubbleSize,
            borderRadius: isComposer ? COMPOSER_INPUT_HEIGHT / 2 : metrics.bubbleSize / 2,
          }}
        >
          <span
            ref={bubbleGradRef}
            className="liquid-bottom-bar__bubble-gradient"
            style={{ opacity: isComposer ? 0 : 1 }}
            aria-hidden="true"
          />
          <span
            ref={bubbleInputRef}
            className="liquid-bottom-bar__bubble-input-bg"
            style={{ opacity: isComposer ? 1 : 0 }}
            aria-hidden="true"
          />
        </div>

        {/* Lớp icon navigation */}
        <nav
          className="liquid-bottom-bar__nav"
          aria-label={ariaLabel}
          inert={isComposer || isSearch}
        >
          {items.map((item, index) => {
            const Icon = item.icon
            const left =
              getItemCenterX(index, items.length, barWidth, metrics) - metrics.bubbleSize / 2
            const className = `liquid-bottom-bar__item ${item.isActive ? 'is-active' : ''}`

            if (item.to) {
              return (
                <Link
                  key={item.id}
                  to={item.to}
                  tabIndex={isComposer || isSearch ? -1 : 0}
                  onClick={(e) => e.currentTarget.blur()}
                  className={className}
                  style={{ left, width: metrics.bubbleSize }}
                  aria-label={item.label}
                  aria-current={item.isActive ? 'page' : undefined}
                >
                  <Icon size={metrics.iconSize} strokeWidth={1.8} />
                </Link>
              )
            }

            return (
              <button
                key={item.id}
                type="button"
                tabIndex={isComposer || isSearch ? -1 : 0}
                className={className}
                style={{ left, width: metrics.bubbleSize }}
                disabled={item.disabled}
                onClick={(e) => {
                  e.currentTarget.blur()
                  item.onClick?.()
                }}
                aria-label={item.label}
                title={item.label}
                aria-expanded={item.ariaExpanded}
                aria-pressed={item.ariaExpanded === undefined ? item.isActive : undefined}
              >
                <Icon size={metrics.iconSize} strokeWidth={1.8} />
              </button>
            )
          })}
        </nav>

        {/* Lớp Chat Composer sinh ra từ chính bubble đã kéo giãn */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="liquid-bottom-bar__composer"
          style={{ height: `${COMPOSER_HEIGHT + extraHeight}px` }}
          inert={!isComposer}
        >
          <button
            type="button"
            tabIndex={isComposer ? 0 : -1}
            onClick={handleBack}
            aria-label="Quay lại"
            title="Quay lại"
            className="liquid-bottom-bar__composer-btn liquid-bottom-bar__composer-attach"
          >
            <ArrowLeft className="size-4.5" aria-hidden />
          </button>

          <textarea
            ref={textareaRef}
            tabIndex={isComposer ? 0 : -1}
            rows={1}
            maxLength={2000}
            value={draft}
            style={{ height: `${COMPOSER_INPUT_HEIGHT + extraHeight}px` }}
            onChange={(e) => {
              setDraft(e.target.value)
              syncComposerHeight(e.target)
            }}
            onKeyDown={(e) => {
              const isTouch = window.matchMedia('(pointer: coarse)').matches
              if (e.key === 'Enter' && !e.shiftKey && !isTouch && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void handleSubmit()
              }
            }}
            placeholder={composer?.placeholder || 'Nhập tin nhắn...'}
            aria-label="Nhập tin nhắn"
            className="liquid-bottom-bar__composer-input"
          />

          <button
            type="submit"
            tabIndex={isComposer ? 0 : -1}
            disabled={!isComposer || composer?.sending || !draft.trim()}
            aria-label="Gửi tin nhắn"
            title="Gửi tin nhắn"
            className={`liquid-bottom-bar__composer-btn liquid-bottom-bar__composer-send ${
              draft.trim() ? 'has-text' : ''
            }`}
          >
            <Send className="size-4.25" aria-hidden />
          </button>
        </form>

        {/* Lớp modal tìm kiếm morph mở rộng trực tiếp từ bottom bar */}
        <div
          className="liquid-bottom-bar__search-surface"
          role={isSearch ? 'dialog' : undefined}
          aria-modal={isSearch ? 'true' : undefined}
          aria-label={isSearch ? 'Tìm kiếm nhanh' : undefined}
          inert={!isSearch}
        >
          {isSearch && renderSearch ? renderSearch(() => onSearchClose?.()) : null}
        </div>
      </aside>
    </div>
  )
}
