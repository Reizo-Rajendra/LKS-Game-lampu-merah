const board = document.getElementById('game-board');
const scoreEl = document.getElementById('score');
const btnStart = document.getElementById('btn-start');
const btnPause = document.getElementById('btn-pause');
const btnReset = document.getElementById('btn-reset');
const modal = document.getElementById('game-over-modal');
const reasonEl = document.getElementById('game-over-reason');
const finalScoreEl = document.getElementById('final-score');
const btnRetry = document.getElementById('btn-retry');

const BOARD_SIZE = 700;
const INTERSECTION_MIN = 270;
const INTERSECTION_MAX = 430;
const CAR_SPEED = 140;      // pixel per detik (kecepatan konstan)
const SAFE_GAP = 14;        // jarak aman antar mobil agar tidak menumpuk
const STOP_GAP = 6;         // jarak berhenti sebelum garis stop
const MAX_QUEUE = 10;       // batas antrean per jalur
const YELLOW_DURATION = 2;  // durasi lampu kuning wajib 2 detik

const LANES = {
  south: { x: 370, y: -60, dx: 0,  dy: 1,  w: 40, h: 60 }, // atas -> bawah
  north: { x: 290, y: 700, dx: 0,  dy: -1, w: 40, h: 60 }, // bawah -> atas
  east:  { x: -60, y: 290, dx: 1,  dy: 0,  w: 60, h: 40 }, // kiri -> kanan
  west:  { x: 700, y: 370, dx: -1, dy: 0,  w: 60, h: 40 }, // kanan -> kiri
};

const barElements = {
  north: document.getElementById('bar-north'),
  south: document.getElementById('bar-south'),
  east: document.getElementById('bar-east'),
  west: document.getElementById('bar-west'),
};

class TrafficLight {
  constructor(direction, el) {
    this.direction = direction;
    this.el = el;
    this.state = 'red'; // 'red' | 'yellow' | 'green'
    this.yellowTimer = 0;

    this.bulbs = {
      red: el.querySelector('.bulb.red'),
      yellow: el.querySelector('.bulb.yellow'),
      green: el.querySelector('.bulb.green'),
    };

    this.el.addEventListener('click', () => {
      if (!isRunning || isPaused) return;
      this.toggle();
    });

    this.render();
  }

  toggle() {
    if (this.state === 'red') {
      this.state = 'green';
      this.render();
    } else if (this.state === 'green') {
      // Wajib melewati fase Kuning 2 detik dari Hijau -> Merah
      this.state = 'yellow';
      this.yellowTimer = YELLOW_DURATION;
      this.render();
    }
  }

  update(dt) {
    if (this.state === 'yellow') {
      this.yellowTimer -= dt;
      if (this.yellowTimer <= 0) {
        this.state = 'red';
        this.yellowTimer = 0;
        this.render();
      }
    }
  }

  reset() {
    this.state = 'red';
    this.yellowTimer = 0;
    this.render();
  }

  render() {
    Object.entries(this.bulbs).forEach(([color, bulb]) => {
      bulb.classList.toggle('active', color === this.state);
    });
  }
}

class Car {
  constructor(direction, spawnOffsetPos = null) {
    const cfg = LANES[direction];
    this.direction = direction;
    this.x = cfg.x;
    this.y = cfg.y;
    this.dx = cfg.dx;
    this.dy = cfg.dy;
    this.width = cfg.w;
    this.height = cfg.h;

    if (spawnOffsetPos !== null) {
      if (this.dy !== 0) this.y = spawnOffsetPos;
      if (this.dx !== 0) this.x = spawnOffsetPos;
    }

    this.el = document.createElement('img');
    this.el.src = `./assets/car-${direction}.svg`;
    this.el.className = 'car';
    this.el.style.width = `${this.width}px`;
    this.el.style.height = `${this.height}px`;
    board.appendChild(this.el);
    this.render();
  }

  hasPassedStopLine() {
    switch (this.direction) {
      case 'south': return this.y + this.height > INTERSECTION_MIN;
      case 'north': return this.y < INTERSECTION_MAX;
      case 'east':  return this.x + this.width > INTERSECTION_MIN;
      case 'west':  return this.x < INTERSECTION_MAX;
    }
  }

  isInIntersection() {
    return (
      this.x + this.width > INTERSECTION_MIN &&
      this.x < INTERSECTION_MAX &&
      this.y + this.height > INTERSECTION_MIN &&
      this.y < INTERSECTION_MAX
    );
  }

  // Posisi tepi depan mobil di sumbu geraknya
  getFrontEdge() {
    if (this.direction === 'south') return this.y + this.height;
    if (this.direction === 'north') return this.y;
    if (this.direction === 'east')  return this.x + this.width;
    return this.x; // west
  }

  // Hitung batas posisi maksimal agar tidak nabrak mobil depan atau lampu merah
  update(dt, carsInLane, lightState) {
    const step = CAR_SPEED * dt;

    // 1. Cek mobil terdekat di depan pada jalur yang sama (Smart Queueing)
    let frontCar = null;
    let closestDist = Infinity;

    for (const other of carsInLane) {
      if (other === this) continue;
      let dist = Infinity;
      if (this.direction === 'south' && other.y > this.y) {
        dist = other.y - (this.y + this.height);
      } else if (this.direction === 'north' && other.y < this.y) {
        dist = this.y - (other.y + other.height);
      } else if (this.direction === 'east' && other.x > this.x) {
        dist = other.x - (this.x + this.width);
      } else if (this.direction === 'west' && other.x < this.x) {
        dist = this.x - (other.x + other.width);
      }

      if (dist < closestDist) {
        closestDist = dist;
        frontCar = other;
      }
    }

    // Jika terlalu dekat dengan mobil di depan, berhenti instan
    if (frontCar && closestDist <= SAFE_GAP) {
      return;
    }

    // 2. Cek aturan lampu lalu lintas (hanya jika belum melewati stop line)
    const shouldStopAtLight = !this.hasPassedStopLine() && lightState !== 'green';

    let nextX = this.x + this.dx * step;
    let nextY = this.y + this.dy * step;

    // Batasi gerak agar tidak menembus jarak aman mobil di depan
    if (frontCar) {
      if (this.direction === 'south') {
        nextY = Math.min(nextY, frontCar.y - this.height - SAFE_GAP);
      } else if (this.direction === 'north') {
        nextY = Math.max(nextY, frontCar.y + frontCar.height + SAFE_GAP);
      } else if (this.direction === 'east') {
        nextX = Math.min(nextX, frontCar.x - this.width - SAFE_GAP);
      } else if (this.direction === 'west') {
        nextX = Math.max(nextX, frontCar.x + frontCar.width + SAFE_GAP);
      }
    }

    // Batasi gerak agar berhenti sebelum garis stop jika lampu Merah/Kuning
    if (shouldStopAtLight) {
      if (this.direction === 'south') {
        nextY = Math.min(nextY, INTERSECTION_MIN - this.height - STOP_GAP);
      } else if (this.direction === 'north') {
        nextY = Math.max(nextY, INTERSECTION_MAX + STOP_GAP);
      } else if (this.direction === 'east') {
        nextX = Math.min(nextX, INTERSECTION_MIN - this.width - STOP_GAP);
      } else if (this.direction === 'west') {
        nextX = Math.max(nextX, INTERSECTION_MAX + STOP_GAP);
      }
    }

    this.x = nextX;
    this.y = nextY;
  }

  render() {
    this.el.style.left = `${this.x}px`;
    this.el.style.top = `${this.y}px`;
  }

  isOutOfBounds() {
    return (
      (this.direction === 'east'  && this.x > BOARD_SIZE + 10) ||
      (this.direction === 'west'  && this.x + this.width < -10) ||
      (this.direction === 'south' && this.y > BOARD_SIZE + 10) ||
      (this.direction === 'north' && this.y + this.height < -10)
    );
  }

  destroy() {
    this.el.remove(); // Hapus DOM segera untuk mencegah memory leak
  }
}

const lights = {
  south: new TrafficLight('south', document.getElementById('light-south')),
  north: new TrafficLight('north', document.getElementById('light-north')),
  east:  new TrafficLight('east', document.getElementById('light-east')),
  west:  new TrafficLight('west', document.getElementById('light-west')),
};

let cars = [];
let score = 0;
let isRunning = false;
let isPaused = false;
let lastTime = 0;
let spawnTimer = 0;
let animId = null;

function isColliding(a, b) {
  const pad = 4; // sedikit margin agar tabrakan pas dengan bodi SVG
  return (
    a.x + pad < b.x + b.width - pad &&
    a.x + a.width - pad > b.x + pad &&
    a.y + pad < b.y + b.height - pad &&
    a.y + a.height - pad > b.y + pad
  );
}

function spawnCar() {
  const dirs = ['north', 'south', 'east', 'west'];
  const dir = dirs[Math.floor(Math.random() * dirs.length)];
  const cfg = LANES[dir];
  const laneCars = cars.filter((c) => c.direction === dir);

  // Pastikan mobil baru tidak muncul bertumpuk dengan mobil terakhir di jalur
  let spawnOffset = null;
  if (laneCars.length > 0) {
    if (dir === 'south') {
      const minY = Math.min(...laneCars.map((c) => c.y));
      spawnOffset = Math.min(cfg.y, minY - cfg.h - SAFE_GAP);
    } else if (dir === 'north') {
      const maxY = Math.max(...laneCars.map((c) => c.y));
      spawnOffset = Math.max(cfg.y, maxY + cfg.h + SAFE_GAP);
    } else if (dir === 'east') {
      const minX = Math.min(...laneCars.map((c) => c.x));
      spawnOffset = Math.min(cfg.x, minX - cfg.w - SAFE_GAP);
    } else if (dir === 'west') {
      const maxX = Math.max(...laneCars.map((c) => c.x));
      spawnOffset = Math.max(cfg.x, maxX + cfg.w + SAFE_GAP);
    }
  }

  cars.push(new Car(dir, spawnOffset));
}

function updateLaneBars() {
  const counts = { north: 0, south: 0, east: 0, west: 0 };

  for (const car of cars) {
    if (!car.hasPassedStopLine()) {
      counts[car.direction]++;
    }
  }

  for (const dir of Object.keys(counts)) {
    const count = counts[dir];
    const bar = barElements[dir];
    bar.textContent = `${count}/${MAX_QUEUE}`;
    bar.style.width = `${Math.min(count / MAX_QUEUE, 1) * 100}%`;

    if (count >= MAX_QUEUE) {
      triggerGameOver(`Antrean jalur ${dir.toUpperCase()} penuh (10 mobil)!`);
      return false;
    }
  }
  return true;
}

function checkCollisions() {
  const inIntersection = cars.filter((c) => c.isInIntersection());
  for (let i = 0; i < inIntersection.length; i++) {
    for (let j = i + 1; j < inIntersection.length; j++) {
      if (isColliding(inIntersection[i], inIntersection[j])) {
        triggerGameOver('Terjadi tabrakan di persimpangan!');
        return true;
      }
    }
  }
  return false;
}

function triggerGameOver(reason) {
  isRunning = false;
  cancelAnimationFrame(animId);
  btnPause.disabled = true;
  reasonEl.textContent = reason;
  finalScoreEl.textContent = score;
  modal.classList.remove('hidden');
}

function resetGame() {
  isRunning = false;
  isPaused = false;
  cancelAnimationFrame(animId);

  cars.forEach((c) => c.destroy());
  cars = [];
  score = 0;
  spawnTimer = 0;
  scoreEl.textContent = '0';

  Object.values(lights).forEach((light) => light.reset());
  updateLaneBars();

  modal.classList.add('hidden');
  btnStart.disabled = false;
  btnPause.disabled = true;
  btnPause.textContent = 'Pause';
}

function startGame() {
  if (isRunning) return;
  isRunning = true;
  isPaused = false;
  btnStart.disabled = true;
  btnPause.disabled = false;
  btnPause.textContent = 'Pause';
  lastTime = performance.now();
  spawnCar();
  animId = requestAnimationFrame(gameLoop);
}

function gameLoop(timestamp) {
  if (!isRunning) return;

  const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
  lastTime = timestamp;

  if (!isPaused) {
    Object.values(lights).forEach((light) => light.update(dt));

    spawnTimer += dt;
    if (spawnTimer >= 1.1) {
      spawnCar();
      spawnTimer = 0;
    }

    // Group mobil per jalur untuk pengecekan antrean
    const byLane = { north: [], south: [], east: [], west: [] };
    cars.forEach((c) => byLane[c.direction].push(c));

    for (let i = cars.length - 1; i >= 0; i--) {
      const car = cars[i];
      car.update(dt, byLane[car.direction], lights[car.direction].state);
      car.render();

      if (car.isOutOfBounds()) {
        car.destroy();
        cars.splice(i, 1);
        score++;
        scoreEl.textContent = score;
      }
    }

    if (checkCollisions()) return;
    if (!updateLaneBars()) return;
  }

  animId = requestAnimationFrame(gameLoop);
}

btnStart.addEventListener('click', startGame);

btnPause.addEventListener('click', () => {
  if (!isRunning) return;
  isPaused = !isPaused;
  btnPause.textContent = isPaused ? 'Resume' : 'Pause';
  if (!isPaused) {
    lastTime = performance.now();
  }
});

btnReset.addEventListener('click', resetGame);

btnRetry.addEventListener('click', () => {
  resetGame();
  startGame();
});
