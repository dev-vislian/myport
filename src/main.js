import { site } from './data.js'
import './style.css'

/* =========================================================
   Helper
   ========================================================= */
const $ = (sel, el = document) => el.querySelector(sel)
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel))

const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v))
const lerp = (a, b, t) => a + (b - a) * t
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt))

/* =========================================================
   Theme
   ========================================================= */
function initTheme() {
  const stored = localStorage.getItem('theme')
  if (stored) {
    document.documentElement.dataset.theme = stored
  } else if (window.matchMedia('(prefers-color-scheme: light)').matches) {
    document.documentElement.dataset.theme = 'light'
  } else {
    document.documentElement.dataset.theme = 'dark'
  }
  const btn = $('.theme-toggle')
  if (!btn) return
  btn.addEventListener('click', () => {
    const cur = document.documentElement.dataset.theme
    const next = cur === 'light' ? 'dark' : 'light'
    document.documentElement.dataset.theme = next
    localStorage.setItem('theme', next)
  })
}

/* =========================================================
   Depth Meter & ScrollSpy
   ========================================================= */
function initDepthMeter() {
  const sections = $$('section[id]')
  const dots = $$('.meter-dot')
  const progressFill = $('.meter-progress-fill')
  const track = $('.meter-track')
  if (!sections.length || !dots.length || !track) return

  const ids = dots.map(d => d.getAttribute('href')?.slice(1))

  const setActive = (idx) => {
    dots.forEach((dot, i) => {
      const active = i === idx
      dot.classList.toggle('active', active)
      dot.setAttribute('aria-current', active ? 'true' : 'false')
    })
  }

  const getTargets = () => {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
    let last = 0
    return sections.map((sec, i) => {
      if (i === 0) return 0
      const content = $('.container', sec) || sec
      const rect = content.getBoundingClientRect()
      const absTop = rect.top + window.scrollY
      const target = absTop + content.offsetHeight / 2 - window.innerHeight / 2
      const v = clamp(target, last, maxScroll)
      last = v
      return v
    })
  }

  let targets = getTargets()

  const goTo = (idx) => {
    window.scrollTo({ top: targets[idx], behavior: 'smooth' })
    history.replaceState(null, '', `#${ids[idx]}`)
  }

  dots.forEach((dot, i) => {
    dot.addEventListener('click', (e) => {
      e.preventDefault()
      goTo(i)
    })
  })

  const updateFill = () => {
    if (!progressFill) return
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
    const y = clamp(window.scrollY, 0, maxScroll)

    const trackH = track.clientHeight
    const dotCenters = dots.map(d => {
      const r = d.getBoundingClientRect()
      const tr = track.getBoundingClientRect()
      return r.top - tr.top + r.height / 2
    })

    let i = 0
    while (i < targets.length - 1 && y >= targets[i + 1]) i++

    let fillPx = dotCenters[i]
    if (i < targets.length - 1) {
      const a = targets[i]
      const b = targets[i + 1]
      const t = clamp((y - a) / Math.max(1, b - a), 0, 1)
      fillPx = lerp(dotCenters[i], dotCenters[i + 1], t)
    } else {
      fillPx = dotCenters[targets.length - 1]
    }

    let activeIdx = 0
    for (let j = 0; j < dotCenters.length; j++) {
      if (fillPx >= dotCenters[j] - 0.5) activeIdx = j
    }

    progressFill.style.height = `${clamp(fillPx, 0, trackH)}px`
    setActive(activeIdx)
  }

  const refresh = () => { targets = getTargets(); updateFill() }
  const ro = new ResizeObserver(refresh)
  sections.forEach(s => ro.observe(s))

  window.addEventListener('scroll', updateFill, { passive: true })
  window.addEventListener('resize', refresh)
  requestAnimationFrame(refresh)
  setTimeout(refresh, 300)
}

/* =========================================================
   Video stage
   ========================================================= */
function initStage() {
  const wrap = $('.stage-wrap')
  const pin = $('.stage-pin')
  const bg = $('.video-bg')
  const vids = $$('.video-bg video')
  if (!wrap || vids.length === 0) return

  const tl = site.timeline
  const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // izinkan video di mobile/hp
  const isSmall = false

  // poster fallback
  const poster = $('.fallback-poster')
  if (isReduced || isSmall) {
    if (poster) poster.style.display = 'block'
    wrap.style.height = 'auto'
    pin.style.position = 'relative'
    pin.style.height = '100vh'
    // hide video
    vids.forEach(v => { v.style.display = 'none' })
    // overlay progress-based opacity for project cards etc. use scroll position vs page
    return
  }

  // setup videos
  vids.forEach((v, i) => {
    v.muted = true
    v.playsInline = true
    v.preload = 'metadata' // Ubah dari auto ke metadata
    v.loop = false
    if (i === 0) {
      v.classList.add('v1')
    } else {
      v.classList.add('v2')
      v.style.opacity = '0'
    }
  })

  // force poster
  wrap.style.setProperty('--stage-vh', `${site.stageScrollVh}vh`)

  const v1 = vids[0]
  const v2 = vids[1]

  // layer refs
  const nearLayer = $('.layer-near')
  const midLayer = $('.layer-mid')
  const farLayer = $('.layer-far')

  // state
  let targetP = 0
  let smoothP = 0
  let raf = 0
  let lastTs = 0
  let energy = 0
  let rawEnergy = 0
  const frameReady = [true, true]
  const v2Primed = { done: false }
  let lastProgress = 0
  let flashEl = null

  // durations (filled on metadata)
  const dur = { d1: 1, d2: 1, total: 2 }
  function refreshDur() {
    dur.d1 = Math.max(0.1, v1.duration || 1)
    dur.d2 = Math.max(0.1, v2.duration || 1)
    dur.total = dur.d1 + dur.d2
  }
  v1.addEventListener('loadedmetadata', refreshDur)
  v2.addEventListener('loadedmetadata', refreshDur)

  v1.addEventListener('ended', () => { v1.style.opacity = 0 })
  v2.addEventListener('ended', () => { v2.style.transition = 'opacity .4s ease-out'; v2.style.opacity = 0 })

  function updateProgress() {
    const rect = wrap.getBoundingClientRect()
    const totalScroll = Math.max(1, wrap.offsetHeight - window.innerHeight)
    const scrollY = -rect.top
    return clamp(scrollY / totalScroll)
  }

  function crossfade(raw) {
    const fw = 0.28
    let a = 1, b = 0
    if (raw > dur.d1 - fw && raw < dur.d1 + fw) {
      const blend = (raw - (dur.d1 - fw)) / (fw * 2)
      a = 1 - blend
      b = blend
    } else if (raw >= dur.d1 + fw) {
      a = 0; b = 1
    }
    v1.style.opacity = a
    v2.style.opacity = b
  }

  function seekToProgress(p) {
    const raw = p * dur.total
    const onV2 = raw >= dur.d1
    const v = onV2 ? v2 : v1
    const maxLocal = onV2 ? dur.d2 : dur.d1
    const localT = clamp(onV2 ? raw - dur.d1 : raw, 0, maxLocal - 0.03)
    crossfade(raw)

    // pre-roll video 2 near the boundary
    if (raw > dur.d1 - 0.7 && !v2Primed.done) {
      try { v2.currentTime = 0.01 } catch (_) {}
      v2Primed.done = true
    }

    const idx = onV2 ? 1 : 0
    if (!frameReady[idx]) return
    if (v.readyState < 2) return
    if (Math.abs(v.currentTime - localT) < 0.024) return
    v.currentTime = localT
    frameReady[idx] = false
    if (typeof v.requestVideoFrameCallback === 'function') {
      v.requestVideoFrameCallback(() => { frameReady[idx] = true })
    } else {
      setTimeout(() => { frameReady[idx] = true }, 24)
    }
  }

  function checkLightning(p) {
    const points = site.timeline.lightningAt || []
    points.forEach(pt => {
      if (lastProgress < pt && p >= pt) flash()
      if (lastProgress > pt && p <= pt) flash()
    })
    lastProgress = p
  }

  function flash() {
    if (isReduced) return
    flashEl = flashEl || $('.lightning-flash')
    if (!flashEl) return
    flashEl.style.transition = 'none'
    flashEl.style.opacity = '0.9'
    requestAnimationFrame(() => {
      flashEl.style.transition = 'opacity .28s ease-out'
      flashEl.style.opacity = '0'
    })
  }

  function updateOverlay(p) {
    const hero = $('.hero-text')
    const pTitle = $('.project-title-overlay')
    const cards = $('.stage-cards')

    const heroOpacity = p < tl.heroFadeStart ? 1 : (p < tl.heroFadeEnd ? 1 - (p - tl.heroFadeStart) / (tl.heroFadeEnd - tl.heroFadeStart) : 0)
    if (hero) hero.style.opacity = heroOpacity

    const pTitleOpacity = p < tl.projectTitleStart ? 0 : (p < tl.projectTitleEnd ? (p - tl.projectTitleStart) / (tl.projectTitleEnd - tl.projectTitleStart) : (p < 0.92 ? 1 : Math.max(0, 1 - (p - 0.92) / 0.05)))
    if (pTitle) pTitle.style.opacity = pTitleOpacity
  }

  /* ---------- parallax (non-auros variables initially hidden) ---------- */
  function scatterDebris(container, count) {
    if (!container) return
    for (let i = 0; i < count; i++) {
      const d = document.createElement('div')
      d.className = 'debris'
      const size = Math.random() * 4 + 1
      d.style.width = size + 'px'
      d.style.height = size + 'px'
      d.style.left = Math.random() * 100 + '%'
      d.style.top = Math.random() * 100 + '%'
      d.style.opacity = 0.4
      d.dataset.speed = (Math.random() * 1.5 + 0.5).toFixed(3)
      d.dataset.baseOpacity = (Math.random() * 0.35 + 0.25).toFixed(3)
      d.style.setProperty('--energy', '0') // added for visual consistency
      container.appendChild(d)
    }
    for (let i = 0; i < 8; i++) {
      const line = document.createElement('i')
      line.className = 'speedline'
      line.style.left = Math.random() > 0.5 ? '2%' : '98%'
      line.style.top = (Math.random() * 100) + '%'
      line.style.height = (Math.random() * 60 + 20) + 'px'
      line.dataset.speed = (Math.random() * 2 + 0.8).toFixed(3)
      container.appendChild(line)
    }
  }

  function scatterShapes(container, count) {
    if (!container) return
    const shapes = ['stair', 'beam', 'shard']
    for (let i = 0; i < count; i++) {
      const s = document.createElement('div')
      s.className = 'shape ' + shapes[i % shapes.length]
      s.style.left = Math.random() * 100 + '%'
      s.style.top = Math.random() * 100 + '%'
      s.dataset.speed = (Math.random() * 1.2 + 0.3).toFixed(3)
      s.dataset.baseRotate = (Math.random() * 40 - 20).toFixed(2)
      s.dataset.baseZ = (Math.random() * 100 - 50).toFixed(1)
      s.dataset.dir = Math.random() > 0.5 ? '1' : '-1'
      s.style.transform = `translateZ(${s.dataset.baseZ}px) rotate(${s.dataset.baseRotate}deg)`
      container.appendChild(s)
    }
  }

  scatterDebris(nearLayer, 60)
  scatterShapes(midLayer, 14)

  const nearItems = $$('.debris, .speedline', nearLayer)
  const midItems = $$('.shape', midLayer)
  const chips = $$('.chip')

  function updateParallax(p, e) {
    // dynamic perspective on the pinned container
    const persp = Math.round(1700 - p * 900)
    pin.style.perspective = `${persp}px`
    pin.style.setProperty('--energy', e.toFixed(3))

    // stage chips (figma-style UI elements)
    chips.forEach(chip => {
      const d = parseFloat(chip.dataset.depth) || 0.5
      const z = parseFloat(chip.dataset.z) || 50
      const ty = -p * d * 350
      const tx = Math.sin(p * Math.PI * 2 * d) * 15
      chip.style.transform = `translate3d(${tx}px, ${ty}px, ${z}px) scale(${1 + p * 0.15})`
      chip.style.opacity = clamp(1 - p * 1.2 + 0.3).toFixed(2)
    })

    // near layer - fast, scale up as fall progresses
    const nearScale = 1 + p * 0.32
    const nearY = -p * 420
    const nearZ = p * 120
    if (nearLayer) {
      nearLayer.style.transform = `translate3d(0, ${nearY}px, ${nearZ}px) scale(${nearScale})`
    }
    nearItems.forEach((el, i) => {
      const sp = parseFloat(el.dataset.speed) || 1
      const isLine = el.classList.contains('speedline')
      const x = (isLine ? 0 : (i % 2 ? 1 : -1)) * p * sp * 180
      const y = -p * sp * 300
      const rot = isLine ? 0 : p * sp * 170
      el.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${rot}deg)`
      if (isLine) {
        el.style.opacity = clamp(e * sp * 0.95).toFixed(3)
      } else {
        const base = parseFloat(el.dataset.baseOpacity) || 0.3
        el.style.opacity = clamp(base + e * 0.55).toFixed(3)
      }
    })

    // mid layer - hidden
    if (midLayer) {
      midLayer.style.transform = `translate3d(0, ${-p * 350}px, ${p * 80}px)`
    }

    // far layer - slow
    if (farLayer) {
      farLayer.style.transform = `translate3d(0, ${-p * 110}px, ${p * 12}px) scale(${1 + p * 0.12})`
    }
  }

  function frame(ts) {
    if (!raf) return
    if (!lastTs) lastTs = ts
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000))
    lastTs = ts

    const prevSmooth = smoothP
    smoothP = damp(smoothP, targetP, 7.5, dt)
    if (Math.abs(targetP - smoothP) < 0.0002) smoothP = targetP

    const step = Math.abs(smoothP - prevSmooth)
    rawEnergy = Math.max(0, rawEnergy - dt * 2.4)
    const inst = clamp(rawEnergy + step * 16, 0, 1)
    energy = damp(energy, inst, 5, dt)

    seekToProgress(smoothP)
    updateParallax(smoothP, energy)
    updateOverlay(smoothP)
    checkLightning(smoothP)

    raf = requestAnimationFrame(frame)
  }

  raf = requestAnimationFrame(frame)
  // progress & nav handled by initDepthMeter; video scrub mengikuti scroll penuh halaman
  function onScroll() {
    const total = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
    const p = clamp(window.scrollY / total)
    const delta = Math.abs(p - targetP)
    if (delta > 0.001) {
      targetP = p
      rawEnergy = Math.min(1, rawEnergy + delta * 8)
    }
    if (!raf) {
      smoothP = targetP
      lastTs = 0
      raf = requestAnimationFrame(frame)
    }
  }
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll)
  onScroll()
}

/* =========================================================
   Render project cards (reusable)
   ========================================================= */
function hasValidUrl(url) {
  if (!url || typeof url !== 'string') return false
  const value = url.trim()
  if (!value || value === '#' || value === 'Oh, hi.') return false
  if (/\s/.test(value)) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch (_) {
    return false
  }
}

function cardHTML(p) {
  const url = hasValidUrl(p.url) ? p.url.trim() : ''
  const title = p.title && p.title !== 'Oh, hi.' ? p.title : 'Project Baru'
  const description = p.description && p.description !== 'Oh, hi.' ? p.description : 'Belum ada deskripsi untuk project ini.'

  if (!url) {
    return `
      <article class="card dev-mode">
        <div class="card-dev-badge">Still Development</div>
        <div class="card-img">
          <span>Project masih dalam pengerjaan</span>
        </div>
        <h3 class="card-title">${title}</h3>
        <p class="card-desc">${description}</p>
        <div class="card-tags">
          <span class="tag">WIP</span>
        </div>
        <span class="card-btn is-disabled" aria-disabled="true">Belum tersedia</span>
      </article>`
  }

  const tags = (p.tags || [])
    .filter(t => t && t !== 'Oh, hi.')
    .map(t => `<span class="tag">${t}</span>`)
    .join('')
  const img = p.image && p.image.trim()
    ? `<img src="${p.image}" alt="${title}" loading="lazy" />`
    : `<span>${title}</span>`
  return `
    <article class="card">
      <div class="card-img">${img}</div>
      <h3 class="card-title">${title}</h3>
      <p class="card-desc">${description}</p>
      <div class="card-tags">${tags}</div>
      <a class="card-btn" href="${url}" target="_blank" rel="noopener noreferrer">Buka project</a>
    </article>`
}

function initScrollReveal() {
  const els = $$('.animate-in')
  if (els.length === 0) return
  const obs = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible')
        obs.unobserve(entry.target)
      }
    })
  }, { threshold: 0.1 })
  els.forEach(el => obs.observe(el))
}

/* =========================================================
   Render page
   ========================================================= */
function render() {
  const app = $('#app')

  const meta = site.meta
  document.title = meta.title
  const desc = document.querySelector('meta[name="description"]')
  if (desc) desc.setAttribute('content', meta.description)

  app.innerHTML = `
    <!-- Depth Meter -->
    <nav class="depth-meter" aria-label="Navigasi Utama">
      <div class="meter-controls">
        <button class="theme-toggle" aria-label="Toggle theme">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="4"/>
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>
          </svg>
        </button>
      </div>
      <div class="meter-track">
        <div class="meter-progress-fill"></div>
        <a href="#beranda" class="meter-dot active" aria-label="Beranda" aria-current="true"><span>Beranda</span></a>
        <a href="#tentang" class="meter-dot" aria-label="Tentang"><span>Tentang</span></a>
        <a href="#project" class="meter-dot" aria-label="Project"><span>Project</span></a>
        <a href="#kontak" class="meter-dot" aria-label="Kontak"><span>Kontak</span></a>
      </div>
    </nav>

    <!-- Cursor Glow -->
    <div class="cursor-glow" aria-hidden="true"></div>

    <!-- Video Background (full page) -->
    <div class="video-bg" aria-hidden="true">
      ${site.videos.map((src, i) => `<video src="${src}" muted playsinline preload="auto" class="${i===0?'v1':'v2'}"></video>`).join('')}
    </div>

    <!-- Stage -->
    <section id="beranda" class="stage-wrap">
      <div class="stage-pin">
        <div class="fallback-poster"></div>

        <div class="parallax" aria-hidden="true">
          <div class="layer layer-far"></div>
          <div class="layer layer-mid"></div>
          <div class="layer layer-near"></div>
        </div>

        <div class="stage-badges" aria-hidden="true">
          ${site.stageBadges.map(b => `<span class="chip" data-depth="${b.depth}" data-z="${b.z}" style="left:${b.x}%; top:${b.y}%;">${b.label}</span>`).join('')}
        </div>

        <div class="overlay hero-text">
          <p class="eyebrow">${site.hero.eyebrow}</p>
          <h1 class="hero-name">${site.hero.name}</h1>
          <p class="hero-tag">${site.hero.tagline}</p>
          <span class="hero-scroll">${site.hero.scrollHint} ↓</span>
        </div>

        <div class="project-title-overlay" aria-hidden="true">
          <h2>${site.hero.projectTitle}</h2>
          <p>${site.hero.projectLead}</p>
        </div>

        <div class="lightning-flash" aria-hidden="true"></div>
      </div>
    </section>

    <!-- Tentang -->
    <section id="tentang" class="section about-section">
      <div class="about-divider zigzag" aria-hidden="true">
        <svg viewBox="0 0 100 20" preserveAspectRatio="none"><path d="M0 10 L10 0 L20 20 L30 0 L40 20 L50 0 L60 20 L70 0 L80 20 L90 0 L100 20" fill="none" stroke="var(--accent)" stroke-width="2"/></svg>
      </div>
      <div class="container about-container">
        <div class="about-panels">
          <div class="panel panel-about">
            <span class="ghost-num" aria-hidden="true">02</span>
            <div class="panel-content">
              <p class="eyebrow">Tentang</p>
              <h2 class="section-title">${site.about.heading}</h2>
              <p class="about-text">${site.about.text}</p>
              <div class="skill-list" id="skill-list">
                ${site.about.skills.map(s => `<span class="skill-item"><svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18" aria-hidden="true"><path d="M12 2L2 14h9l-1 8 10-12h-9z"/></svg><span>${s}</span></span>`).join('')}
              </div>
            </div>
          </div>
          <div class="panel panel-facts">
            <span class="ghost-num" aria-hidden="true">03</span>
            <div class="panel-content">
              <p class="eyebrow">Lembar Kecil</p>
              <div class="fact-list">
                ${site.about.facts.map(f => `
                  <div class="fact-row">
                    <span class="fact-label">${f.label}</span>
                    <span class="fact-value">${f.value}</span>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Project section -->
    <section id="project" class="section">
      <div class="container">
        <div class="section-header">
          <p class="eyebrow">Pilihan terbaik</p>
          <h2 class="section-title animate-in">Project</h2>
          <p class="section-lead">${site.hero.projectLead}</p>
        </div>
<div class="projects-viewport">
          <div class="projects-deck" id="projects-deck">
            ${site.projects.map(cardHTML).join('')}
          </div>
        </div>
        <div class="projects-dots" id="projects-dots"></div>
      </div>
    </section>

    <!-- Kontak -->
    <section id="kontak" class="section contact-section">
      <div class="contact-panel">
        <span class="ghost-num" aria-hidden="true">04</span>
        <div class="contact-content">
          <p class="eyebrow">Kontak</p>
          <h2 class="contact-title">${site.contact.heading}</h2>
          <p class="contact-text">${site.contact.text}</p>
          <div class="contact-actions">
            ${site.contact.links.map((link) => {
              const SVG = `<svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20" aria-hidden="true"><path d="M13 2L3 14h9l-1 8 10-12h-9z"/></svg>`;
              if (link.label === 'Instagram') {
                return `<a class="contact-cta" href="${link.href}" target="_blank" rel="noopener noreferrer">
                          ${SVG}
                          <span>${link.value}</span>
                        </a>`;
              }
              if (link.label === 'Discord') {
                return `<a class="contact-cta" href="${link.href}" target="_blank" rel="noopener noreferrer">
                          ${SVG}
                          <span>${link.value}</span>
                        </a>`;
              }
              return '';
            }).join('')}
          </div>
        </div>
        <div class="contact-divider zigzag" aria-hidden="true">
          <svg viewBox="0 0 100 20" preserveAspectRatio="none"><path d="M0 10 L10 0 L20 20 L30 0 L40 20 L50 0 L60 20 L70 0 L80 20 L90 0 L100 20" fill="none" stroke="var(--accent)" stroke-width="1.5"/></svg>
        </div>
        <div class="contact-copyright">
          <p class="copyright-line">${site.footer.note}</p>
        </div>
      </div>
    </section>
  `
}

/* =========================================================
   Init
   ========================================================= */
render()

function initAboutAnimations() {
  const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (isReduced) return
  const skills = $$('.skill-item')
  const obs = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        skills.forEach((s, i) => {
          setTimeout(() => {
            s.style.opacity = '1'
            s.style.transform = 'translateY(0)'
          }, i * 80)
        })
        obs.unobserve(entry.target)
      }
    })
  }, { threshold: 0.25 })
  const list = $('#skill-list')
  if (list) obs.observe(list)
}

function initHaptic() {
  return function vibrate() {
    if ('vibrate' in navigator) navigator.vibrate(30)
  }
}



function initDockedButtons() {
  const buttons = $$('.contact-cta')
  buttons.forEach(btn => {
    btn.classList.add('docked-btn')
    btn.addEventListener('touchstart', () => {
      btn.style.transform = 'scale(1.08)'
      if ('vibrate' in navigator) navigator.vibrate(15)
    }, { passive: true })
    btn.addEventListener('touchend', () => {
      btn.style.transform = ''
    })
    btn.addEventListener('touchcancel', () => {
      btn.style.transform = ''
    })
  })
}

function initCarousel() {
  const deck = $('#projects-deck')
  const vp = $('.projects-viewport')
  const dotsWrap = $('#projects-dots')
  if (!deck || !vp) return

  const total = site.projects.length
  if (total === 0) return
  let index = 0
  let isDown = false
  let startX = 0
  let moved = false
  const threshold = 40

  // Render dots
  if (dotsWrap) {
    dotsWrap.innerHTML = ''
    for (let i = 0; i < total; i++) {
      const btn = document.createElement('button')
      btn.className = 'project-dot' + (i === 0 ? ' active' : '')
      btn.setAttribute('aria-label', `Project ${i + 1}`)
      btn.addEventListener('click', () => { index = i; update() })
      dotsWrap.appendChild(btn)
    }
  }

  const getMetrics = () => {
    const card = deck.querySelector('.card')
    const gap = parseFloat(getComputedStyle(deck).gap) || 32
    const cardW = card ? card.offsetWidth : 320
    const offset = (vp.clientWidth - cardW) / 2
    return { cardW, gap, offset }
  }

  const update = (animate = true) => {
    const { cardW, gap, offset } = getMetrics()
    deck.style.transition = animate ? 'transform .45s cubic-bezier(0.16,1,0.3,1)' : 'none'
    deck.style.transform = `translateX(${offset - index * (cardW + gap)}px)`

    const cards = $$('.card', deck)
    cards.forEach((c, i) => {
      const active = i === index
      c.classList.toggle('is-active', active)
      c.style.opacity = active ? '1' : '0.45'
      c.style.transform = active ? 'scale(1.06)' : 'scale(0.92)'
      c.style.filter = active ? 'none' : 'blur(1px)'
      c.style.zIndex = active ? '5' : '1'
    })

    // Sync dots
    if (dotsWrap) {
      $$('.project-dot', dotsWrap).forEach((d, i) => {
        d.classList.toggle('active', i === index)
      })
    }
  }

  const next = () => { index = (index + 1) % total; update() }
  const prev = () => { index = (index - 1 + total) % total; update() }

  const onDown = (x) => { isDown = true; moved = false; startX = x; deck.style.transition = 'none' }
  const onMove = (x) => {
    if (!isDown) return
    const diff = x - startX
    if (Math.abs(diff) > 4) moved = true
    const { cardW, gap, offset } = getMetrics()
    deck.style.transform = `translateX(${offset - index * (cardW + gap) + diff}px)`
  }
  const onUp = (x) => {
    if (!isDown) return
    isDown = false
    const diff = x - startX
    if (Math.abs(diff) > threshold) {
      if ('vibrate' in navigator) navigator.vibrate(20)
      if (diff < 0) next(); else prev()
    } else update()
  }

  vp.addEventListener('pointerdown', (e) => {
    if (e.target.closest('a,button')) return
    onDown(e.clientX)
  })
  vp.addEventListener('pointermove', (e) => onMove(e.clientX))
  vp.addEventListener('pointerup', (e) => onUp(e.clientX))
  vp.addEventListener('pointercancel', () => { isDown = false; update() })
  vp.addEventListener('click', (e) => { if (moved) e.preventDefault() }, true)

  vp.tabIndex = 0
  vp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') next()
    if (e.key === 'ArrowLeft') prev()
  })

  window.addEventListener('resize', () => update(false))
  update(false)
}

function initCursorGlow() {
  const cursor = $('.cursor-glow')
  if (!cursor || window.matchMedia('(pointer: coarse)').matches) return
  window.addEventListener('mousemove', (e) => {
    cursor.style.left = `${e.clientX}px`
    cursor.style.top = `${e.clientY}px`
  })
}

initTheme()
initDepthMeter()
initStage()
initScrollReveal()
initAboutAnimations()
initCarousel()
initCursorGlow()
initDockedButtons()