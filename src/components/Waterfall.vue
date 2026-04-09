<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue'

export interface WaterfallBreakpoint {
  minWidth: number
  cols: number
}

export interface WaterfallProps {
  items: any[]
  cols?: number
  gap?: number
  estimatedHeight?: number
  overscan?: number
  /**
   * Responsive breakpoints. Sorted descending by minWidth at runtime.
   * Example: [{ minWidth: 1400, cols: 5 }, { minWidth: 900, cols: 3 }]
   * Falls back to defaultCols when no breakpoint matches.
   */
  breakpoints?: WaterfallBreakpoint[]
  /** Column count when no breakpoint matches (default: 2) */
  defaultCols?: number
}

const props = withDefaults(defineProps<WaterfallProps>(), {
  cols: 0,
  gap: 15,
  estimatedHeight: 220,
  overscan: 600,
  breakpoints: () => [
    { minWidth: 1400, cols: 9 },
    { minWidth: 1200, cols: 8 },
    { minWidth: 900,  cols: 7 },
    { minWidth: 700,  cols: 6 },
    { minWidth: 500,  cols: 5 },
  ],
  defaultCols: 2,
})

const emit = defineEmits<{ (e: 'reflow'): void }>()

// ─── types ────────────────────────────────────────────────────────────────────

interface PositionedItem {
  item: any
  globalIdx: number
  top: number
  height: number
}

// ─── state ────────────────────────────────────────────────────────────────────

const containerRef = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const viewportHeight = ref(0)

// colPositions[colIdx] = sorted array of positioned items
const colPositions = ref<PositionedItem[][]>([])
// colTotalHeight[colIdx] = total height of that column (for the spacer div)
const colTotalHeights = ref<number[]>([])

// globalIdx -> measured height (updated after image load)
const measuredHeights = new Map<number, number>()

// ─── column count ─────────────────────────────────────────────────────────────

const getColCount = () => {
  if (props.cols > 0) return props.cols
  const width = containerRef.value?.clientWidth ?? window.innerWidth
  const sorted = [...props.breakpoints].sort((a, b) => b.minWidth - a.minWidth)
  return sorted.find(bp => width >= bp.minWidth)?.cols ?? props.defaultCols
}

// ─── full reflow: re-assign items to columns ──────────────────────────────────
// Only called when items list changes or viewport width changes.
// Does NOT re-assign on height updates to avoid item jumping between columns.

const reflow = async () => {
  await nextTick()
  const count = getColCount()
  const cols: PositionedItem[][] = Array.from({ length: count }, () => [])
  const colH = new Array(count).fill(0)

  props.items.forEach((item, i) => {
    const minIdx = colH.indexOf(Math.min(...colH))
    const h = measuredHeights.get(i) ?? props.estimatedHeight
    cols[minIdx].push({ item, globalIdx: i, top: colH[minIdx], height: h })
    colH[minIdx] += h + props.gap
  })

  colPositions.value = cols
  colTotalHeights.value = colH
  emit('reflow')
}

// ─── patch: update one item's height in-place, shift subsequent items ─────────
// Called after an image loads. Avoids full reflow to prevent column reassignment.

const patchHeight = (globalIdx: number, newHeight: number) => {
  const old = measuredHeights.get(globalIdx) ?? props.estimatedHeight
  if (Math.abs(old - newHeight) < 2) return
  measuredHeights.set(globalIdx, newHeight)

  for (let ci = 0; ci < colPositions.value.length; ci++) {
    const col = colPositions.value[ci]
    const pos = col.findIndex(p => p.globalIdx === globalIdx)
    if (pos === -1) continue

    const delta = newHeight - col[pos].height
    col[pos].height = newHeight

    for (let j = pos + 1; j < col.length; j++) {
      col[j] = { ...col[j], top: col[j].top + delta }
    }

    colTotalHeights.value[ci] += delta
    break
  }
}

// ─── virtual visibility ───────────────────────────────────────────────────────

const visibleItems = computed(() => {
  const top = scrollTop.value - props.overscan
  const bottom = scrollTop.value + viewportHeight.value + props.overscan
  return colPositions.value.map(col =>
    col.filter(p => p.top + p.height >= top && p.top <= bottom)
  )
})

// ─── scroll listener ──────────────────────────────────────────────────────────

let scrollEl: Element | null = null

const findScrollParent = (el: Element): Element => {
  let cur: Element | null = el.parentElement
  while (cur) {
    const { overflow, overflowY } = getComputedStyle(cur)
    if (/auto|scroll/.test(overflow + overflowY)) return cur
    cur = cur.parentElement
  }
  return document.documentElement
}

const onScroll = () => {
  const st = scrollEl === document.documentElement
    ? window.scrollY
    : scrollEl!.scrollTop
  const containerOffset = containerRef.value
    ? (containerRef.value as HTMLElement).offsetTop
    : 0
  scrollTop.value = Math.max(0, st - containerOffset)
}

// ─── item resize observer ─────────────────────────────────────────────────────
// One shared RO watches every .wf-item element.
// el -> globalIdx mapping is stored in a WeakMap so we never leak.

const itemElMap = new WeakMap<Element, number>()

const itemRo = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const globalIdx = itemElMap.get(entry.target)
    if (globalIdx === undefined) continue
    const h = entry.contentRect.height
    if (h > 0) patchHeight(globalIdx, h)
  }
})

const observeItem = (el: Element, globalIdx: number) => {
  itemElMap.set(el, globalIdx)
  itemRo.observe(el)
}

const unobserveItem = (el: Element) => {
  itemRo.unobserve(el)
  itemElMap.delete(el)
}

// ─── resize observer (container) ─────────────────────────────────────────────

let containerRo: ResizeObserver | null = null

// ─── lifecycle ────────────────────────────────────────────────────────────────

onMounted(async () => {
  await nextTick()
  if (!containerRef.value) return

  scrollEl = findScrollParent(containerRef.value)
  const scrollTarget = scrollEl === document.documentElement ? window : scrollEl
  scrollTarget.addEventListener('scroll', onScroll, { passive: true })
  viewportHeight.value = scrollEl === document.documentElement
    ? window.innerHeight
    : (scrollEl as HTMLElement).clientHeight

  containerRo = new ResizeObserver(() => {
    viewportHeight.value = scrollEl === document.documentElement
      ? window.innerHeight
      : (scrollEl as HTMLElement).clientHeight
    reflow()
  })
  containerRo.observe(containerRef.value)

  reflow()
})

onUnmounted(() => {
  const scrollTarget = scrollEl === document.documentElement ? window : scrollEl
  scrollTarget?.removeEventListener('scroll', onScroll)
  containerRo?.disconnect()
  itemRo.disconnect()
})

watch(() => props.items.length, (newLen, oldLen) => {
  if (newLen < oldLen) measuredHeights.clear()
  reflow()
})
</script>

<template>
  <div ref="containerRef" class="wf-root" :style="{ gap: `${gap}px` }">
    <div
      v-for="(_col, ci) in colPositions"
      :key="ci"
      class="wf-col"
      :style="{ height: `${colTotalHeights[ci]}px` }"
    >
      <div
        v-for="{ item, globalIdx, top } in visibleItems[ci]"
        :key="globalIdx"
        :ref="(el) => { if (el) observeItem(el as Element, globalIdx) }"
        class="wf-item"
        :style="{ transform: `translateY(${top}px)` }"
        @vue:unmounted="({ el }: any) => unobserveItem(el)"
      >
        <slot :item="item" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.wf-root {
  display: flex;
  align-items: flex-start;
  width: 100%;
}

.wf-col {
  flex: 1;
  position: relative;
  min-width: 0;
}

.wf-item {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
}
</style>
