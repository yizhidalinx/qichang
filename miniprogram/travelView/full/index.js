const { photosFor } = require('../../core/yanbian-photos')

function localPath(path) {
  return typeof path === 'string' && /^\/[^/]/.test(path) ? path : ''
}

Page({
  data: {
    barTop: 22, barHeight: 44, index: 0, count: 0, photo: null,
    frames: [], hiddenControls: false, preview: false,
    scale: 1, percent: 100, maxScale: 5, fillScale: 1, direction: 'all'
  },

  onLoad({ id, key } = {}) {
    this.serial = 0
    this.measure()
    this.photos = (id && photosFor(id)) || []
    const index = key ? this.photos.findIndex(p => p.key === key) : 0
    this.showPhoto(index)
  },

  measure(size = {}) {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const menu = wx.getMenuButtonBoundingClientRect && wx.getMenuButtonBoundingClientRect()
    const barTop = info.statusBarHeight || 0
    const barHeight = menu && menu.height ? Math.max(40, (menu.top - barTop) * 2 + menu.height) : 44
    this.width = size.windowWidth || info.windowWidth
    this.height = size.windowHeight || info.windowHeight
    this.setData({ barTop, barHeight })
  },

  onResize({ size }) {
    this.measure(size)
    if (this.data.frames.length) this.openImage(this.data.preview)
  },

  showPhoto(index) {
    const photo = this.photos[index]
    if (!photo) return
    this.setData({ index, photo, count: this.photos.length, hiddenControls: false })
    this.openImage(!localPath(photo.full))
  },

  previous() {
    const { index, count } = this.data
    if (count > 1) this.showPhoto((index + count - 1) % count)
  },

  next() {
    const { index, count } = this.data
    if (count > 1) this.showPhoto((index + 1) % count)
  },

  openImage(preview) {
    const { photo } = this.data
    const src = localPath(preview ? photo.src : photo.full)
    if (!src) {
      this.setData({ frames: [], preview: false, hiddenControls: false })
      return
    }
    const ratio = Number(photo.ratio) > 0 ? Number(photo.ratio) : 1
    const width = Math.min(this.width, this.height * ratio)
    const height = width / ratio
    const fillScale = Math.max(this.width / width, this.height / height)
    this.axis = ratio > this.width / this.height ? 'horizontal' : 'vertical'
    const frame = {
      serial: ++this.serial, src, width, height,
      x: (this.width - width) / 2, y: (this.height - height) / 2
    }
    // A very wide river view would otherwise appear as a narrow strip on a phone.
    const initial = ratio > 3 ? Math.min(3.5, fillScale) : 1
    frame.y=(this.height-height*initial)/2
    frame.x=(this.width-width*initial)/2
    this.currentScale = initial
    this.setData({
      frames: [frame], preview, fillScale, maxScale: Math.max(5, Math.ceil(fillScale)),
      scale: initial, percent: Math.round(initial * 100), direction: this.axis, fitHeight: this.axis === 'horizontal'
    })
  },

  imageError(e) {
    if (Number(e.currentTarget.dataset.serial) !== this.serial) return
    if (!this.data.preview) this.openImage(true)
    else this.setData({ frames: [], preview: false, hiddenControls: false })
  },

  retry() {
    this.showPhoto(this.data.index)
  },

  // Keep native pinch gestures independent of scale-value to avoid a feedback loop.
  scaleChanged(e) {
    if (Number(e.currentTarget.dataset.serial) !== this.serial) return
    const scale = Number(e.detail.scale)
    if (!scale) return
    this.currentScale = scale
    const percent = Math.round(scale * 100)
    const direction = scale > this.data.fillScale + 0.001 ? 'all' : this.axis
    if (percent !== this.data.percent || direction !== this.data.direction) {
      this.setData({ percent, direction })
    }
  },

  zoom(value, center = false) {
    const { frames, maxScale, fillScale } = this.data
    if (!frames.length) return
    const scale = Math.min(maxScale, Math.max(1, value))
    const direction = scale > fillScale + 0.001 ? 'all' : this.axis
    const patch = { scale, percent: Math.round(scale * 100), direction }
    // A fresh keyed view discards the previous native pan, even after pinching.
    if (center || scale === 1 || scale === this.data.scale) {
      patch.frames = [Object.assign({}, frames[0], { serial: ++this.serial,
        x:(this.width-frames[0].width*scale)/2, y:(this.height-frames[0].height*scale)/2 })]
    }
    this.currentScale = scale
    this.setData(patch)
  },

  zoomIn() { this.zoom(this.currentScale * 1.5) },
  zoomOut() { this.zoom(this.currentScale / 1.5) },
  fit() { this.zoom(this.data.fillScale, true) },
  reset() { this.zoom(1, true) },

  toggleControls() {
    if (this.data.frames.length) this.setData({ hiddenControls: !this.data.hiddenControls })
  },

  back() {
    if (getCurrentPages().length > 1) wx.navigateBack()
    else wx.reLaunch({ url: '/travel/home/index' })
  }
})
