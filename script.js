const board = document.getElementById('game-board')
const scoreEl = document.getElementById('score')
const btnStart = document.getElementById('btn-start')
const btnPause = document.getElementById('btn-pause')
const btnReset = document.getElementById('btn-reset')
const modal = document.getElementById('game-over-modal')
const reasonEl = document.getElementById('game-over-reason')
const finalScoreEl = document.getElementById('final-score')
const btnRetry = document.getElementById('btn-retry')

const speed = 140
const safeGap = 14
const stopGap = 6

const lanes = {
  south: { x: 370, y: -60, dx: 0, dy: 1, w: 40, h: 60 },
  north: { x: 290, y: 700, dx: 0, dy: -1, w: 40, h: 60 },
  east: { x: -60, y: 290, dx: 1, dy: 0, w: 60, h: 40 },
  west: { x: 700, y: 370, dx: -1, dy: 0, w: 60, h: 40 }
}

const bars = {
  north: document.getElementById('bar-north'),
  south: document.getElementById('bar-south'),
  east: document.getElementById('bar-east'),
  west: document.getElementById('bar-west')
}

class TrafficLight {
  constructor(dir, el) {
    this.dir = dir
    this.el = el
    this.state = 'red'
    this.yellowTimer = 0
    this.redBulb = el.querySelector('.red')
    this.yellowBulb = el.querySelector('.yellow')
    this.greenBulb = el.querySelector('.green')

    el.addEventListener('click', () => {
      if (!running || paused) return
      if (this.state == 'red') {
        this.state = 'green'
        this.updateView()
      } else if (this.state == 'green') {
        this.state = 'yellow'
        this.yellowTimer = 2
        this.updateView()
      }
    })
  }

  update(dt) {
    if (this.state == 'yellow') {
      this.yellowTimer -= dt
      if (this.yellowTimer <= 0) {
        this.state = 'red'
        this.yellowTimer = 0
        this.updateView()
      }
    }
  }

  reset() {
    this.state = 'red'
    this.yellowTimer = 0
    this.updateView()
  }

  updateView() {
    this.redBulb.classList.toggle('active', this.state == 'red')
    this.yellowBulb.classList.toggle('active', this.state == 'yellow')
    this.greenBulb.classList.toggle('active', this.state == 'green')
  }
}

class Car {
  constructor(dir, startPos) {
    let data = lanes[dir]
    this.dir = dir
    this.x = data.x
    this.y = data.y
    this.dx = data.dx
    this.dy = data.dy
    this.w = data.w
    this.h = data.h

    if (startPos !== null) {
      if (this.dy != 0) this.y = startPos
      if (this.dx != 0) this.x = startPos
    }

    this.el = document.createElement('img')
    this.el.src = './assets/car-' + dir + '.svg'
    this.el.className = 'car'
    this.el.style.width = this.w + 'px'
    this.el.style.height = this.h + 'px'
    board.appendChild(this.el)
    this.draw()
  }

  passedStopLine() {
    if (this.dir == 'south') return this.y + this.h > 270
    if (this.dir == 'north') return this.y < 430
    if (this.dir == 'east') return this.x + this.w > 270
    return this.x < 430
  }

  inIntersection() {
    return this.x + this.w > 270 && this.x < 430 && this.y + this.h > 270 && this.y < 430
  }

  move(dt, sameLaneCars, lightState) {
    let step = speed * dt
    let frontCar = null
    let minDist = 9999

    for (let other of sameLaneCars) {
      if (other == this) continue
      let d = 9999
      if (this.dir == 'south' && other.y > this.y) d = other.y - (this.y + this.h)
      if (this.dir == 'north' && other.y < this.y) d = this.y - (other.y + other.h)
      if (this.dir == 'east' && other.x > this.x) d = other.x - (this.x + this.w)
      if (this.dir == 'west' && other.x < this.x) d = this.x - (other.x + other.w)

      if (d < minDist) {
        minDist = d
        frontCar = other
      }
    }

    if (frontCar && minDist <= safeGap) return

    let nx = this.x + this.dx * step
    let ny = this.y + this.dy * step

    if (frontCar) {
      if (this.dir == 'south') ny = Math.min(ny, frontCar.y - this.h - safeGap)
      if (this.dir == 'north') ny = Math.max(ny, frontCar.y + frontCar.h + safeGap)
      if (this.dir == 'east') nx = Math.min(nx, frontCar.x - this.w - safeGap)
      if (this.dir == 'west') nx = Math.max(nx, frontCar.x + frontCar.w + safeGap)
    }

    if (!this.passedStopLine() && lightState != 'green') {
      if (this.dir == 'south') ny = Math.min(ny, 270 - this.h - stopGap)
      if (this.dir == 'north') ny = Math.max(ny, 430 + stopGap)
      if (this.dir == 'east') nx = Math.min(nx, 270 - this.w - stopGap)
      if (this.dir == 'west') nx = Math.max(nx, 430 + stopGap)
    }

    this.x = nx
    this.y = ny
  }

  draw() {
    this.el.style.left = this.x + 'px'
    this.el.style.top = this.y + 'px'
  }

  outOfScreen() {
    if (this.dir == 'east') return this.x > 710
    if (this.dir == 'west') return this.x + this.w < -10
    if (this.dir == 'south') return this.y > 710
    return this.y + this.h < -10
  }

  remove() {
    this.el.remove()
  }
}

const lights = {
  south: new TrafficLight('south', document.getElementById('light-south')),
  north: new TrafficLight('north', document.getElementById('light-north')),
  east: new TrafficLight('east', document.getElementById('light-east')),
  west: new TrafficLight('west', document.getElementById('light-west'))
}

let cars = []
let score = 0
let running = false
let paused = false
let lastTime = 0
let spawnTimer = 0
let frameId = null

function hit(a, b) {
  let pad = 4
  return (
    a.x + pad < b.x + b.w - pad &&
    a.x + a.w - pad > b.x + pad &&
    a.y + pad < b.y + b.h - pad &&
    a.y + a.h - pad > b.y + pad
  )
}

function spawnCar() {
  let dirs = ['north', 'south', 'east', 'west']
  let dir = dirs[Math.floor(Math.random() * dirs.length)]
  let cfg = lanes[dir]
  let laneCars = cars.filter(c => c.dir == dir)
  let offset = null

  if (laneCars.length > 0) {
    if (dir == 'south') {
      let minY = Math.min(...laneCars.map(c => c.y))
      offset = Math.min(cfg.y, minY - cfg.h - safeGap)
    } else if (dir == 'north') {
      let maxY = Math.max(...laneCars.map(c => c.y))
      offset = Math.max(cfg.y, maxY + cfg.h + safeGap)
    } else if (dir == 'east') {
      let minX = Math.min(...laneCars.map(c => c.x))
      offset = Math.min(cfg.x, minX - cfg.w - safeGap)
    } else if (dir == 'west') {
      let maxX = Math.max(...laneCars.map(c => c.x))
      offset = Math.max(cfg.x, maxX + cfg.w + safeGap)
    }
  }

  cars.push(new Car(dir, offset))
}

function updateBars() {
  let counts = { north: 0, south: 0, east: 0, west: 0 }
  for (let c of cars) {
    if (!c.passedStopLine()) counts[c.dir]++
  }

  for (let dir in counts) {
    let total = counts[dir]
    bars[dir].textContent = total + '/10'
    bars[dir].style.width = Math.min(total / 10, 1) * 100 + '%'
    if (total >= 10) {
      gameOver('Antrean jalur ' + dir.toUpperCase() + ' penuh (10 mobil)!')
      return false
    }
  }
  return true
}

function checkCrash() {
  let inside = cars.filter(c => c.inIntersection())
  for (let i = 0; i < inside.length; i++) {
    for (let j = i + 1; j < inside.length; j++) {
      if (hit(inside[i], inside[j])) {
        gameOver('Terjadi tabrakan di persimpangan!')
        return true
      }
    }
  }
  return false
}

function gameOver(msg) {
  running = false
  cancelAnimationFrame(frameId)
  btnPause.disabled = true
  reasonEl.textContent = msg
  finalScoreEl.textContent = score
  modal.classList.remove('hidden')
}

function resetGame() {
  running = false
  paused = false
  cancelAnimationFrame(frameId)

  for (let c of cars) c.remove()
  cars = []
  score = 0
  spawnTimer = 0
  scoreEl.textContent = 0

  lights.south.reset()
  lights.north.reset()
  lights.east.reset()
  lights.west.reset()
  updateBars()

  modal.classList.add('hidden')
  btnStart.disabled = false
  btnPause.disabled = true
  btnPause.textContent = 'Pause'
}

function startGame() {
  if (running) return
  running = true
  paused = false
  btnStart.disabled = true
  btnPause.disabled = false
  btnPause.textContent = 'Pause'
  lastTime = performance.now()
  spawnCar()
  frameId = requestAnimationFrame(loop)
}

function loop(now) {
  if (!running) return

  let dt = Math.min((now - lastTime) / 1000, 0.05)
  lastTime = now

  if (!paused) {
    lights.south.update(dt)
    lights.north.update(dt)
    lights.east.update(dt)
    lights.west.update(dt)

    spawnTimer += dt
    if (spawnTimer >= 1.1) {
      spawnCar()
      spawnTimer = 0
    }

    let laneMap = { north: [], south: [], east: [], west: [] }
    for (let c of cars) laneMap[c.dir].push(c)

    for (let i = cars.length - 1; i >= 0; i--) {
      let c = cars[i]
      c.move(dt, laneMap[c.dir], lights[c.dir].state)
      c.draw()

      if (c.outOfScreen()) {
        c.remove()
        cars.splice(i, 1)
        score++
        scoreEl.textContent = score
      }
    }

    if (checkCrash()) return
    if (!updateBars()) return
  }

  frameId = requestAnimationFrame(loop)
}

btnStart.addEventListener('click', startGame)

btnPause.addEventListener('click', () => {
  if (!running) return
  paused = !paused
  btnPause.textContent = paused ? 'Resume' : 'Pause'
  if (!paused) lastTime = performance.now()
})

btnReset.addEventListener('click', resetGame)

btnRetry.addEventListener('click', () => {
  resetGame()
  startGame()
})
