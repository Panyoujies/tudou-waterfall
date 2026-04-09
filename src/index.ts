import type { App, Plugin } from 'vue'

import Waterfall from './components/Waterfall.vue'
import './assets/index.css'

export { Waterfall }
export type { WaterfallProps } from './components/Waterfall.vue'

function install(app: App): void {
  app.component('TdWaterfall', Waterfall)
}

const TudouWaterfall: Plugin = {
  install,
}

export default TudouWaterfall
export { TudouWaterfall }
