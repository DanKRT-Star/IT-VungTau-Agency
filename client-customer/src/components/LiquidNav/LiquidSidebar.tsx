import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'

import './liquid-sidebar.css'

const WIDTH = 72
const CENTER_X = WIDTH / 2
const CORNER_R = 18
const FILLET_R = 8
const STROKE_INSET = 0.5
const FIRST_Y = 60
const GAP = 54
const RADIUS = 28
const BUBBLE_SIZE = 46
const ICON_SIZE = 22
const ACTIVE_OFFSET_X = 20

const STIFFNESS = 210
const DAMPING = 22
const MASS = 1
const STRETCH = 12

const RIGHT_EDGE = WIDTH - STROKE_INSET
const ACTIVE_CENTER_X = CENTER_X + ACTIVE_OFFSET_X
const FILLET_CENTER_X = RIGHT_EDGE - FILLET_R
const FILLET_DX = FILLET_CENTER_X - ACTIVE_CENTER_X
const FILLET_CENTER_DIST = RADIUS + FILLET_R
const FILLET_OFFSET_Y = Math.sqrt(
  Math.max(0, FILLET_CENTER_DIST * FILLET_CENTER_DIST - FILLET_DX * FILLET_DX)
)
const TANGENT_X = FILLET_CENTER_X - (FILLET_R / FILLET_CENTER_DIST) * FILLET_DX
const TANGENT_OFFSET_Y = (RADIUS / FILLET_CENTER_DIST) * FILLET_OFFSET_Y
const LARGE_ARC_FLAG = TANGENT_X < ACTIVE_CENTER_X ? 0 : 1
const MIN_CURVE_Y = STROKE_INSET + CORNER_R + FILLET_OFFSET_Y

export interface LiquidNavItem {
  id: string
  label: string
  to: string
  icon: LucideIcon
  isActive: boolean
}

interface LiquidSidebarProps {
  items: LiquidNavItem[]
  ariaLabel?: string
}

function getRailHeight(itemCount: number): number {
  if (itemCount <= 1) return FIRST_Y * 2
  return FIRST_Y * 2 + (itemCount - 1) * GAP
}

function getItemCenterY(index: number): number {
  return FIRST_Y + index * GAP
}

function createPath(height: number, y: number | null): string {
  const left = STROKE_INSET
  const right = WIDTH - STROKE_INSET
  const topEdge = STROKE_INSET
  const bottomEdge = height - STROKE_INSET

  if (y === null) {
    return `
      M${left + CORNER_R} ${topEdge}
      H${right - CORNER_R}
      Q${right} ${topEdge} ${right} ${topEdge + CORNER_R}
      V${bottomEdge - CORNER_R}
      Q${right} ${bottomEdge} ${right - CORNER_R} ${bottomEdge}
      H${left + CORNER_R}
      Q${left} ${bottomEdge} ${left} ${bottomEdge - CORNER_R}
      V${topEdge + CORNER_R}
      Q${left} ${topEdge} ${left + CORNER_R} ${topEdge}
      Z
    `
  }

  const maxCurveY = Math.max(MIN_CURVE_Y, height - MIN_CURVE_Y)
  const centerY = Math.max(MIN_CURVE_Y, Math.min(maxCurveY, y))
  const filletTopY = centerY - FILLET_OFFSET_Y
  const filletBottomY = centerY + FILLET_OFFSET_Y
  const tangentTopY = centerY - TANGENT_OFFSET_Y
  const tangentBottomY = centerY + TANGENT_OFFSET_Y

  return `
    M${left + CORNER_R} ${topEdge}
    H${right - CORNER_R}
    Q${right} ${topEdge} ${right} ${topEdge + CORNER_R}

    V${filletTopY}
    A${FILLET_R} ${FILLET_R} 0 0 1 ${TANGENT_X} ${tangentTopY}

    A${RADIUS} ${RADIUS} 0 ${LARGE_ARC_FLAG} 0 ${TANGENT_X} ${tangentBottomY}

    A${FILLET_R} ${FILLET_R} 0 0 1 ${right} ${filletBottomY}

    V${bottomEdge - CORNER_R}
    Q${right} ${bottomEdge} ${right - CORNER_R} ${bottomEdge}
    H${left + CORNER_R}
    Q${left} ${bottomEdge} ${left} ${bottomEdge - CORNER_R}

    V${topEdge + CORNER_R}
    Q${left} ${topEdge} ${left + CORNER_R} ${topEdge}
    Z
  `
}

export function LiquidSidebar({
  items,
  ariaLabel = 'Điều hướng chính',
}: LiquidSidebarProps) {
  const height = getRailHeight(items.length)
  const activeIndex = items.findIndex((item) => item.isActive)
  const hasActive = activeIndex >= 0
  const initialY = hasActive ? getItemCenterY(activeIndex) : null

  const [mountHeight] = useState(height)
  const [mountY] = useState(initialY)

  const pathRef = useRef<SVGPathElement>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)

  const targetRef = useRef<number>(initialY ?? FIRST_Y)
  const positionRef = useRef<number>(initialY ?? FIRST_Y)
  const velocityRef = useRef<number>(0)
  const heightRef = useRef<number>(height)
  const prevHasActiveRef = useRef<boolean>(hasActive)

  const frameRef = useRef<number | null>(null)
  const lastTimeRef = useRef<number>(0)

  useEffect(() => {
    heightRef.current = height
  }, [height])

  useEffect(() => {
    const applyVisuals = (pos: number, scaleX: number, scaleY: number) => {
      const currentHeight = heightRef.current
      const maxCurveY = Math.max(MIN_CURVE_Y, currentHeight - MIN_CURVE_Y)
      const clampedPos = Math.max(MIN_CURVE_Y, Math.min(maxCurveY, pos))

      if (pathRef.current) {
        pathRef.current.setAttribute('d', createPath(currentHeight, clampedPos))
      }
      if (bubbleRef.current) {
        bubbleRef.current.style.transform = `translate(${ACTIVE_OFFSET_X}px, ${clampedPos - BUBBLE_SIZE / 2}px) scale(${scaleX}, ${scaleY})`
      }
    }

    if (!hasActive) {
      prevHasActiveRef.current = false
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
      velocityRef.current = 0
      lastTimeRef.current = 0
      if (pathRef.current) {
        pathRef.current.setAttribute('d', createPath(height, null))
      }
      return
    }

    const becameActive = !prevHasActiveRef.current && hasActive
    prevHasActiveRef.current = true

    const nextTarget = getItemCenterY(activeIndex)
    targetRef.current = nextTarget

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReducedMotion || becameActive) {
      positionRef.current = nextTarget
      velocityRef.current = 0
      applyVisuals(nextTarget, 1, 1)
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

      const target = targetRef.current
      let position = positionRef.current
      let velocity = velocityRef.current

      const displacement = target - position
      const springForce = STIFFNESS * displacement
      const dampingForce = DAMPING * velocity
      const acceleration = (springForce - dampingForce) / MASS

      velocity += acceleration * deltaTime
      position += velocity * deltaTime

      const settled = Math.abs(target - position) < 0.05 && Math.abs(velocity) < 0.05
      if (settled) {
        position = target
        velocity = 0
      }

      positionRef.current = position
      velocityRef.current = velocity

      const stretch = Math.min((Math.abs(velocity) / 1000) * STRETCH, 0.35)
      const scaleX = 1 - stretch * 0.5
      const scaleY = 1 + stretch

      applyVisuals(position, scaleX, scaleY)

      if (!settled) {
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
  }, [activeIndex, hasActive, height])

  if (items.length === 0) return null

  return (
    <div className="liquid-sidebar-wrap">
      <div className="liquid-sidebar-scroll">
        <aside
          className="liquid-sidebar"
          style={{ height, '--active-offset-x': `${ACTIVE_OFFSET_X}px` } as CSSProperties}
        >
          <svg
            className="liquid-sidebar__svg"
            width={WIDTH}
            height={height}
            viewBox={`0 0 ${WIDTH} ${height}`}
            aria-hidden="true"
          >
            <path
              ref={pathRef}
              d={createPath(mountHeight, mountY)}
              fill="var(--t-surface)"
              stroke="var(--t-line)"
              strokeWidth={1}
            />
          </svg>

          <div
            ref={bubbleRef}
            className="liquid-sidebar__bubble"
            style={{
              opacity: hasActive ? 1 : 0,
              transform: `translate(${mountY !== null ? ACTIVE_OFFSET_X : 0}px, ${(mountY ?? FIRST_Y) - BUBBLE_SIZE / 2}px)`,
            }}
          />

          <nav className="liquid-sidebar__nav" aria-label={ariaLabel}>
            {items.map((item, index) => {
              const Icon = item.icon
              const top = getItemCenterY(index) - BUBBLE_SIZE / 2
              return (
                <Link
                  key={item.id}
                  to={item.to}
                  className={`liquid-sidebar__item ${item.isActive ? 'is-active' : ''}`}
                  style={{ top }}
                  aria-label={item.label}
                  aria-current={item.isActive ? 'page' : undefined}
                >
                  <Icon size={ICON_SIZE} strokeWidth={1.8} />
                  <span className="liquid-sidebar__tooltip" role="tooltip">
                    {item.label}
                  </span>
                </Link>
              )
            })}
          </nav>
        </aside>
      </div>
    </div>
  )
}
