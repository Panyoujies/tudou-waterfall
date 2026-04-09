import type { Waterfall } from '../src/components/Waterfall.vue'

declare module 'vue' {
  interface GlobalComponents {
    TdWaterfall: typeof Waterfall
  }
}

export {}
