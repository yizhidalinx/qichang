const lib = require('../lib')

function clock(seconds) {
  const n = Math.max(0, Math.floor(Number(seconds) || 0))
  return Math.floor(n / 60) + ':' + ('0' + n % 60).slice(-2)
}

let serial = 0

Page({
  data: {
    plan: false, queue: [], current: null, index: -1, status: 'idle',
    position: 0, elapsed: '0:00', duration: 0, total: '0:00', continuous: true
  },

  onLoad(options) {
    this._startId = options.id
    this.setData({opening:options.photo||'',origin:options.id||'',point:Number(options.point)||0})
    this._autoplay = options.play === '1'
    this.setData({ plan: options.plan === '1' })
  },

  onShow() {
    this._visible = true
    const id = this.data.current ? this.data.current.id : this._startId
    this.refreshQueue(this.data.plan, id, this._autoplay)
    this._autoplay = false
  },

  onHide() {
    this._visible = false
    this.release()
    this.setData({ status: 'idle', elapsed: clock(this.data.position) })
  },

  onUnload() {
    this._visible = false
    this.release()
  },

  refreshQueue(plan, id, autoplay) {
    this._places = plan ? lib.getPlan() : lib.places
    const queue = this._places.map(p => ({
      id: p.id, name: p.name, city: p.city, art: p.art, length: clock(p.seconds)
    }))
    const index = this._places.findIndex(p => p.id === id)
    this.setData({ plan, queue })
    if (index >= 0 && this.data.current && id === this.data.current.id) {
      this.setData({ index })
      return
    }
    // A removed stop must never make a different track start by itself.
    this.selectTrack(Math.max(index, 0), autoplay && (!id || index >= 0))
  },

  changeQueue(e) {
    const plan = e.currentTarget.dataset.mode === 'plan'
    if (plan === this.data.plan) return
    this.refreshQueue(plan, this.data.current && this.data.current.id, false)
  },

  selectTrack(index, autoplay) {
    this.release()
    const current = this._places[index] || null
    const duration = current ? current.seconds : 0
    this.setData({
      current, index: current ? index : -1, status: 'idle',
      position: 0, elapsed: '0:00', duration, total: clock(duration)
    })
    if (current && autoplay) this.play()
  },

  choose(e) {
    const index = Number(e.currentTarget.dataset.index)
    if (index === this.data.index) this.toggle()
    else if (this._places[index]) {
      this.selectTrack(index, true)
      if (wx.pageScrollTo) wx.pageScrollTo({ scrollTop: 0, duration: 240 })
    }
  },
  previous() {
    if (this.data.index > 0) this.selectTrack(this.data.index - 1, true)
  },
  next() {
    if (this.data.index + 1 < this._places.length) this.selectTrack(this.data.index + 1, true)
  },
  changeContinuous(e) {
    this.setData({ continuous: e.detail.value })
  },
  showPlace() {
    if (this.data.current) lib.go('place', { id: this.data.current.id })
  },
  readStory() {
    if (this.data.current) wx.navigateTo({url:'/travelAudio/reader/index'})
  },

  scrub(e) {
    this._scrubbing = true
    this.setData({ elapsed: clock(e.detail.value) })
  },
  seek(e) {
    this._scrubbing = false
    if (!this.data.current || !this._visible) return
    const position = Math.min(Math.max(0, e.detail.value), Math.max(0, this.data.duration - 1))
    const resume = this.data.status === 'playing' || this.data.status === 'loading'
    this.setData({ position, elapsed: clock(position) })
    if (this._audio && this.data.status === 'playing') {
      try {
        this._audio.seek(position)
        return
      } catch (_) { /* Reopen at startTime on older clients. */ }
    }
    this.release()
    this.setData({ status: 'idle' })
    if (resume) this.play()
  },

  toggle() {
    if (this.data.status === 'loading') {
      this.release()
      this.setData({ status: 'idle' })
    } else if (this._audio && this.data.status === 'playing') {
      this._request.paused = true
      this._request.pausePending = true
      try { this._audio.pause() } catch (_) { this.release() }
      this.setData({ status: 'idle' })
    } else {
      this.play()
    }
  },

  release() {
    // Invalidate before stop() so even synchronous callbacks cannot restart audio.
    this._request = null
    this._scrubbing = false
    clearTimeout(this._timer)
    const audio = this._audio
    this._audio = null
    if (audio) {
      try { audio.stop() } catch (_) {}
      try { audio.destroy() } catch (_) {}
    }
    if (this._file) this.removeFile(this._file)
    this._file = ''
  },
  removeFile(filePath) {
    try { wx.getFileSystemManager().unlink({ filePath, fail() {} }) } catch (_) {}
  },

  play(copy) {
    if (!this._visible || !this.data.current) return
    // A delayed native onPause would otherwise stop the resumed session.
    if (this._request && this._request.pausePending) this.release()
    this.setData({ status: 'loading' })
    if (this._audio) {
      try {
        this._request.paused = false
        this._timer = setTimeout(this._request.onTimeout, 8000)
        this._audio.play()
        return
      } catch (_) { this.release() }
    }
    const request = this._request = {}
    const active = () => this._request === request && this._visible
    const fail = () => {
      if (!active()) return
      this.release()
      if (request.paused) {
        this.setData({ status: 'idle' })
      } else if (!copy && wx.getFileSystemManager && wx.env && wx.env.USER_DATA_PATH) {
        this.play(true)
      } else {
        this.setData({ status: 'error' })
      }
    }
    const start = src => {
      if (!active()) return
      try {
        const audio = this._audio = wx.createInnerAudioContext()
        audio.onError(fail)
        audio.onPlay(() => {
          if (!active() || request.paused) return
          clearTimeout(this._timer)
          this.setData({ status: 'playing' })
        })
        audio.onPause(() => {
          if (!active()) return
          request.pausePending = false
          request.paused = true
          clearTimeout(this._timer)
          this.setData({ status: 'idle' })
        })
        if (audio.onStop) audio.onStop(() => {
          if (active()) this.selectTrack(this.data.index, false)
        })
        audio.onTimeUpdate(() => {
          if (!active() || this._scrubbing) return
          const position = Math.floor(audio.currentTime || 0)
          const duration = Math.round(audio.duration) || this.data.duration
          if (position !== this.data.position || duration !== this.data.duration) {
            this.setData({ position, duration, elapsed: clock(position), total: clock(duration) })
          }
        })
        audio.onEnded(() => {
          if (!active() || request.paused) return
          if (this.data.continuous && this.data.index + 1 < this._places.length) this.next()
          else this.selectTrack(this.data.index, false)
        })
        audio.startTime = this.data.position
        audio.src = src
        if (active()) audio.play()
      } catch (_) { fail() }
    }
    request.onTimeout = fail
    this._timer = setTimeout(fail, 8000)
    const src = this.data.current.audio
    if (!copy && src.startsWith('/travelAudio/')) {
      try {
        require.async('../../travelAudio/ready.js').then(() => {
          if (active()) start(src)
        },fail)
      } catch (_) { fail() }
      return
    }
    if (!copy) return start(src)
    // Some clients can read a package file but cannot decode its package URL.
    try {
      const fs = wx.getFileSystemManager()
      const filePath = wx.env.USER_DATA_PATH + '/yb-voice-' + Date.now() + '-' + (++serial) + '.mp3'
      fs.readFile({
        filePath: src,
        success: res => {
          if (!active()) return
          fs.writeFile({
            filePath, data: res.data, fail,
            success: () => {
              if (!active()) return this.removeFile(filePath)
              this._file = filePath
              start(filePath)
            }
          })
        },
        fail
      })
    } catch (_) { fail() }
  }
})
