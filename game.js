(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  // HUD elements
  const scoreEl = document.getElementById("score-val");
  const highEl = document.getElementById("high-val");
  const waveEl = document.getElementById("wave-val");
  const timeEl = document.getElementById("time-val");
  const healthBar = document.getElementById("health-bar");
  const chargeBar = document.getElementById("charge-bar");

  // Overlays & buttons
  const startOverlay = document.getElementById("start-overlay");
  const pauseOverlay = document.getElementById("pause-overlay");
  const winOverlay = document.getElementById("win-overlay");
  const gameoverOverlay = document.getElementById("gameover-overlay");
  const startBtn = document.getElementById("start-btn");
  const resumeBtn = document.getElementById("resume-btn");
  const winRestartBtn = document.getElementById("win-restart-btn");
  const restartBtn = document.getElementById("restart-btn");
  const pauseBtn = document.getElementById("pause-btn");
  const restartLevelBtn = document.getElementById("restart-level-btn");
  const soundBtn = document.getElementById("sound-btn");

  const finalScoreEl = document.getElementById("final-score");
  const finalWaveEl = document.getElementById("final-wave");
  const finalPacketsEl = document.getElementById("final-packets");
  const finalThreatsEl = document.getElementById("final-threats");

  const winScoreEl = document.getElementById("win-score");
  const winTimeEl = document.getElementById("win-time");
  const winPacketsEl = document.getElementById("win-packets");
  const winThreatsEl = document.getElementById("win-threats");

  const HIGH_SCORE_KEY = "cloud_balancer_high_score";
  let highScore = Number(localStorage.getItem(HIGH_SCORE_KEY) || 0);
  highEl.textContent = highScore;

  // Web Audio API synth
  let audioCtx = null;
  let soundEnabled = true;

  function playTone(freq, duration, type = "sine", volume = 0.08) {
    if (!soundEnabled) return;
    if (!audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) audioCtx = new AudioContext();
    }
    if (!audioCtx) return;
    if (audioCtx.state === "suspended") audioCtx.resume();

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }

  // Game state
  let width = 0;
  let height = 0;
  let state = "start"; // start | playing | paused | gameover
  let score = 0;
  let wave = 1;
  let elapsedTime = 0;
  let health = 100;
  let rebalanceCharge = 100;
  let packetsRouted = 0;
  let threatsBlocked = 0;
  let spawnTimer = 0;
  let gridOffset = 0;
  let pulseWave = null;

  const keys = { left: false, right: false };

  const player = {
    x: 0,
    y: 0,
    w: 116,
    h: 16,
    speed: 620,
    targetX: null
  };

  const nodeNames = ["EDGE-01", "API-02", "DB-03", "AUTH-04"];
  let nodes = [];
  let obstacles = [];
  let movingHazard = null;
  let packets = [];
  let particles = [];
  let floatingTexts = [];
  let selectedPacket = null;
  let draggingPacket = null;

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    player.y = height - 92;
    if (player.x === 0) player.x = width / 2;
    player.x = Math.max(player.w / 2, Math.min(width - player.w / 2, player.x));

    layoutNodes();
  }

  function layoutNodes() {
    if (wave === 1) {
      const panelW = Math.min(180, width * 0.28);
      const pad = 28;
      if (nodes.length !== 2) {
        nodes = [
          {
            name: "EDGE-01",
            x: pad + panelW / 2,
            y: height - 34,
            w: panelW,
            h: 42,
            load: 0,
            capacity: 100,
            maxAssign: 30,
            flash: 0
          },
          {
            name: "API-02",
            x: width - pad - panelW / 2,
            y: height - 34,
            w: panelW,
            h: 42,
            load: 0,
            capacity: 100,
            maxAssign: 50,
            flash: 0
          }
        ];
      } else {
        nodes[0].x = pad + panelW / 2;
        nodes[0].y = height - 34;
        nodes[0].w = panelW;
        nodes[1].x = width - pad - panelW / 2;
        nodes[1].y = height - 34;
        nodes[1].w = panelW;
      }
    } else {
      const count = nodeNames.length;
      const margin = Math.min(80, width * 0.08);
      const usable = width - margin * 2;
      const step = usable / count;

      if (nodes.length !== count) {
        nodes = nodeNames.map((name, i) => ({
          name,
          x: margin + step * i + step / 2,
          y: height - 34,
          w: Math.min(130, step - 16),
          h: 38,
          load: 15,
          capacity: 100,
          flash: 0
        }));
      } else {
        nodes.forEach((n, i) => {
          n.x = margin + step * i + step / 2;
          n.y = height - 34;
          n.w = Math.min(130, step - 16);
        });
      }
    }

    // Fixed firewall obstacles in the mid-playfield
    const obsW = Math.min(110, width * 0.14);
    const obsH = 16;
    obstacles = [
      { x: width * 0.28 - obsW / 2, y: height * 0.42, w: obsW, h: obsH },
      { x: width * 0.72 - obsW / 2, y: height * 0.56, w: obsW, h: obsH }
    ];

    // Moving latency surge hazard
    movingHazard = {
      x: width * 0.5 - 45,
      y: height * 0.28,
      w: 90,
      h: 14,
      vx: 135
    };
  }

  function spawnLevel1Workloads() {
    packets = [];
    const items = [
      { type: "compute", weight: 45 },
      { type: "http", weight: 24 },
      { type: "compute", weight: 35 },
      { type: "http", weight: 20 },
      { type: "http", weight: 15 },
      { type: "http", weight: 28 }
    ];
    const startX = width * 0.22;
    const endX = width * 0.78;
    const stepX = (endX - startX) / (items.length - 1);
    items.forEach((item, i) => {
      packets.push({
        x: startX + stepX * i,
        y: height * 0.24 + (i % 2 === 0 ? 0 : 28),
        vx: 0,
        vy: 0,
        r: item.type === "compute" ? 20 : 17,
        type: item.type,
        weight: item.weight,
        rot: 0,
        isStatic: true
      });
    });
  }

  function resetGame() {
    score = 0;
    wave = 1;
    elapsedTime = 0;
    health = 100;
    rebalanceCharge = 100;
    packetsRouted = 0;
    threatsBlocked = 0;
    spawnTimer = 0.4;
    pulseWave = null;
    packets = [];
    particles = [];
    floatingTexts = [];
    nodes = [];
    selectedPacket = null;
    draggingPacket = null;
    layoutNodes();
    spawnLevel1Workloads();
    player.x = width / 2;
    player.targetX = null;
    updateHUD();
  }

  function formatTime(sec) {
    const mins = Math.floor(sec / 60);
    const secs = Math.floor(sec % 60);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function updateHUD() {
    scoreEl.textContent = score;
    waveEl.textContent = wave;
    timeEl.textContent = formatTime(elapsedTime);
    healthBar.style.width = `${Math.max(0, Math.min(100, health))}%`;
    chargeBar.style.width = `${Math.max(0, Math.min(100, rebalanceCharge))}%`;
    if (score > highScore) {
      highScore = score;
      highEl.textContent = highScore;
      localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
    }
  }

  function spawnPacket() {
    const roll = Math.random();
    let type = "http";
    if (roll > 0.90) type = "coolant";
    else if (roll > 0.66) type = "ddos";
    else if (roll > 0.48) type = "compute";

    const radius = type === "compute" ? 16 : type === "ddos" ? 15 : 13;
    const speedBase = 155 + wave * 20;
    const speed = speedBase + Math.random() * 85 + (type === "ddos" ? 30 : 0);

    packets.push({
      x: 30 + Math.random() * (width - 60),
      y: -20,
      vx: (Math.random() - 0.5) * 45,
      vy: speed,
      r: radius,
      type,
      rot: Math.random() * Math.PI * 2
    });
  }

  function addParticles(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 180;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
        color,
        size: 2 + Math.random() * 3
      });
    }
  }

  function addFloatingText(x, y, text, color) {
    floatingTexts.push({ x, y, text, color, life: 0.85 });
  }

  function triggerRebalance() {
    if (state !== "playing" || rebalanceCharge < 100) return;
    rebalanceCharge = 0;
    pulseWave = { x: player.x, y: player.y, r: 10, maxR: Math.max(width, height) * 0.85 };
    playTone(520, 0.22, "triangle", 0.12);

    // Balance node loads
    const avg = nodes.reduce((sum, n) => sum + n.load, 0) / nodes.length;
    nodes.forEach((n) => {
      n.load = Math.max(5, avg * 0.75);
      n.flash = 1;
    });

    // Destroy all DDoS packets on screen
    for (let i = packets.length - 1; i >= 0; i--) {
      if (packets[i].type === "ddos") {
        const p = packets[i];
        addParticles(p.x, p.y, "#ff2a6d", 16);
        addFloatingText(p.x, p.y, "+30 PURGED", "#ff2a6d");
        score += 30;
        threatsBlocked++;
        packets.splice(i, 1);
      }
    }
    addFloatingText(player.x, player.y - 26, "CLUSTER REBALANCED!", "#00f0ff");
    updateHUD();
  }

  function getLeastLoadedNode() {
    return nodes.reduce((best, n) => (n.load < best.load ? n : best), nodes[0]);
  }

  function update(dt) {
    elapsedTime += dt;
    gridOffset = (gridOffset + dt * 45) % 40;

    // Player movement
    if (keys.left) {
      player.x -= player.speed * dt;
      player.targetX = null;
    }
    if (keys.right) {
      player.x += player.speed * dt;
      player.targetX = null;
    }
    if (player.targetX !== null) {
      const diff = player.targetX - player.x;
      player.x += diff * Math.min(1, dt * 16);
    }
    player.x = Math.max(player.w / 2, Math.min(width - player.w / 2, player.x));

    // Passive node cooling & charge regen
    rebalanceCharge = Math.min(100, rebalanceCharge + dt * 10);
    nodes.forEach((n) => {
      n.load = Math.max(0, n.load - dt * 4.5);
      n.flash = Math.max(0, n.flash - dt * 2.5);
    });

    // Level completion & wave progression
    const noOverload = nodes.every((n) => n.load < n.capacity);
    const targetsMet =
      wave === 1
        ? packetsRouted >= 4 && noOverload
        : packetsRouted >= wave * 12 &&
          nodes.length >= 4 &&
          Math.max(nodes[0].load, nodes[1].load) <= 75 &&
          Math.max(nodes[2].load, nodes[3].load) <= 75;

    if (targetsMet) {
      score += 50;
      if (wave === 1) {
        wave = 2;
        layoutNodes();
        addFloatingText(width / 2, height * 0.35, "LEVEL 1 COMPLETE! +50", "#00ff88");
        playTone(660, 0.25, "sine", 0.1);
      } else {
        winGame();
      }
    }

    // Spawning (Level 2+ only; Level 1 uses static draggable workloads)
    if (wave >= 2) {
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnPacket();
        const interval = Math.max(0.24, 0.95 - wave * 0.065);
        spawnTimer = interval * (0.75 + Math.random() * 0.5);
      }
    }

    // Update moving hazard (Level 2+)
    if (movingHazard && wave >= 2) {
      const speedMult = 1 + (wave - 2) * 0.15;
      movingHazard.x += movingHazard.vx * speedMult * dt;
      if (movingHazard.x <= 32) {
        movingHazard.x = 32;
        movingHazard.vx = Math.abs(movingHazard.vx);
      } else if (movingHazard.x + movingHazard.w >= width - 32) {
        movingHazard.x = width - 32 - movingHazard.w;
        movingHazard.vx = -Math.abs(movingHazard.vx);
      }
    }

    // Pulse wave animation
    if (pulseWave) {
      pulseWave.r += dt * 950;
      if (pulseWave.r >= pulseWave.maxR) pulseWave = null;
    }

    // Update packets
    for (let i = packets.length - 1; i >= 0; i--) {
      const p = packets[i];

      if (p.assignedNode) {
        const dx = p.assignedNode.x - p.x;
        const dy = p.assignedNode.y - p.y;
        const dist = Math.hypot(dx, dy);
        const flySpeed = 920;
        if (dist <= 18) {
          applyPacketToNode(p, p.assignedNode);
          packets.splice(i, 1);
        } else {
          p.x += (dx / dist) * flySpeed * dt;
          p.y += (dy / dist) * flySpeed * dt;
          p.rot += dt * 8;
        }
        continue;
      }

      if (p.isStatic) continue;

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += dt * 2.4;

      if (p.x < p.r || p.x > width - p.r) p.vx *= -1;

      // Deflect off fixed firewall obstacles and moving hazard (Level 2+)
      const allHazards = movingHazard && wave >= 2 ? [...obstacles, movingHazard] : obstacles;
      for (const obs of allHazards) {
        if (
          p.x + p.r > obs.x &&
          p.x - p.r < obs.x + obs.w &&
          p.y + p.r > obs.y &&
          p.y - p.r < obs.y + obs.h
        ) {
          p.y = obs.y - p.r;
          p.vx = (p.x < obs.x + obs.w / 2 ? -1 : 1) * (90 + Math.random() * 60);
          playTone(300, 0.04, "triangle", 0.03);
        }
      }

      // Check collision with player router
      const hitPlayer =
        p.y + p.r >= player.y - player.h / 2 &&
        p.y - p.r <= player.y + player.h / 2 &&
        p.x >= player.x - player.w / 2 - p.r &&
        p.x <= player.x + player.w / 2 + p.r;

      if (hitPlayer) {
        if (p.type === "http") {
          const target = getLeastLoadedNode();
          target.load = Math.min(100, target.load + 8);
          target.flash = 0.7;
          score += 15;
          packetsRouted++;
          rebalanceCharge = Math.min(100, rebalanceCharge + 4);
          addParticles(p.x, p.y, "#00f0ff", 10);
          addFloatingText(p.x, p.y - 10, "+15", "#00f0ff");
          playTone(540, 0.08, "sine", 0.06);
        } else if (p.type === "compute") {
          const target = getLeastLoadedNode();
          target.load = Math.min(100, target.load + 18);
          target.flash = 0.9;
          score += 40;
          packetsRouted++;
          rebalanceCharge = Math.min(100, rebalanceCharge + 7);
          addParticles(p.x, p.y, "#b026ff", 14);
          addFloatingText(p.x, p.y - 10, "+40", "#b026ff");
          playTone(420, 0.12, "triangle", 0.08);
          if (target.load >= 100) {
            health -= 12;
            addFloatingText(target.x, target.y - 30, "OVERLOAD!", "#ff2a6d");
            playTone(150, 0.2, "sawtooth", 0.09);
          }
        } else if (p.type === "coolant") {
          nodes.forEach((n) => (n.load = Math.max(0, n.load - 22)));
          health = Math.min(100, health + 10);
          score += 20;
          addParticles(p.x, p.y, "#00ff88", 14);
          addFloatingText(p.x, p.y - 10, "COOLED +10%", "#00ff88");
          playTone(760, 0.14, "sine", 0.08);
        } else if (p.type === "ddos") {
          health -= 16;
          addParticles(p.x, p.y, "#ff2a6d", 18);
          addFloatingText(p.x, p.y - 10, "DDoS HIT!", "#ff2a6d");
          playTone(130, 0.22, "sawtooth", 0.1);
        }
        packets.splice(i, 1);
        continue;
      }

      // Missed packet hits cluster floor
      if (p.y - p.r > height - 48) {
        if (p.type === "ddos") {
          health -= 14;
          const nearest = nodes.reduce((a, b) =>
            Math.abs(a.x - p.x) < Math.abs(b.x - p.x) ? a : b
          );
          nearest.load = Math.min(100, nearest.load + 20);
          nearest.flash = 1;
          addParticles(p.x, height - 45, "#ff2a6d", 14);
          addFloatingText(p.x, height - 60, "BREACH!", "#ff2a6d");
          playTone(140, 0.2, "sawtooth", 0.09);
        } else if (p.type === "http" || p.type === "compute") {
          health -= 5;
          addFloatingText(p.x, height - 60, "DROPPED", "#7f92b0");
        }
        packets.splice(i, 1);
      }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    // Update floating texts
    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.y -= dt * 38;
      ft.life -= dt;
      if (ft.life <= 0) floatingTexts.splice(i, 1);
    }

    if (health <= 0) {
      health = 0;
      endGame();
    }

    updateHUD();
  }

  function drawGrid() {
    ctx.strokeStyle = "rgba(0, 240, 255, 0.05)";
    ctx.lineWidth = 1;
    const spacing = 40;

    for (let x = 0; x < width; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = gridOffset; y < height; y += spacing) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Side server racks framing the playable area
    const rackW = Math.min(26, width * 0.03);
    if (rackW >= 14) {
      const timeSec = performance.now() / 1000;
      [0, width - rackW].forEach((rx, side) => {
        ctx.fillStyle = "rgba(8, 14, 30, 0.85)";
        ctx.fillRect(rx, 0, rackW, height);
        ctx.strokeStyle = "rgba(0, 240, 255, 0.16)";
        ctx.strokeRect(rx, 0, rackW, height);

        for (let y = 18; y < height - 70; y += 28) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
          ctx.fillRect(rx + 4, y, rackW - 8, 18);
          const blink = Math.sin(timeSec * 3 + y * 0.2 + side) > 0;
          ctx.fillStyle = blink ? "rgba(0, 240, 255, 0.55)" : "rgba(0, 255, 136, 0.35)";
          ctx.fillRect(rx + 6, y + 7, 4, 4);
        }
      });
    }
  }

  function drawNodes() {
    // Cluster workload panel backdrop
    ctx.fillStyle = "rgba(6, 11, 24, 0.78)";
    ctx.fillRect(0, height - 62, width, 62);
    ctx.strokeStyle = "rgba(0, 240, 255, 0.2)";
    ctx.beginPath();
    ctx.moveTo(0, height - 62);
    ctx.lineTo(width, height - 62);
    ctx.stroke();

    nodes.forEach((n) => {
      const x = n.x - n.w / 2;
      const y = n.y - n.h / 2;
      const loadRatio = Math.min(1, n.load / n.capacity);

      let stateText = "AVAILABLE";
      let stateColor = "#00ff88";
      if (n.load >= n.capacity) {
        stateText = "OVERLOADED";
        stateColor = "#ff2a6d";
      } else if (n.load > 60) {
        stateText = "PROCESSING";
        stateColor = "#b026ff";
      } else if (n.load >= 20) {
        stateText = "BALANCED";
        stateColor = "#00f0ff";
      }

      ctx.save();
      ctx.fillStyle = n.flash > 0 ? "rgba(0, 240, 255, 0.22)" : "rgba(12, 20, 40, 0.92)";
      ctx.strokeStyle = n.load >= n.capacity ? "#ff2a6d" : "rgba(0, 240, 255, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, n.w, n.h, 8);
      ctx.fill();
      ctx.stroke();

      // Status LED
      ctx.fillStyle = stateColor;
      ctx.beginPath();
      ctx.arc(x + 11, y + 12, 3, 0, Math.PI * 2);
      ctx.fill();

      // Load bar inside workload panel
      const barW = n.w - 16;
      ctx.fillStyle = "rgba(255,255,255,0.08)";
      ctx.fillRect(x + 8, y + n.h - 11, barW, 5);
      ctx.fillStyle = stateColor;
      ctx.fillRect(x + 8, y + n.h - 11, barW * loadRatio, 5);

      ctx.fillStyle = stateColor;
      ctx.font = "600 10px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      const infoText = n.maxAssign
        ? `${n.name} ${Math.round(n.load)}/${n.capacity} (≤${n.maxAssign})`
        : `${n.name} ${Math.round(n.load)}/${n.capacity} • ${stateText}`;
      ctx.fillText(infoText, n.x + 4, y + 15);
      ctx.restore();
    });
  }

  function drawPlayer() {
    ctx.save();
    const x = player.x - player.w / 2;
    const y = player.y - player.h / 2;

    ctx.shadowColor = "#00f0ff";
    ctx.shadowBlur = 16;
    const grad = ctx.createLinearGradient(x, y, x + player.w, y);
    grad.addColorStop(0, "#008cff");
    grad.addColorStop(0.5, "#00f0ff");
    grad.addColorStop(1, "#008cff");

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(x, y, player.w, player.h, 8);
    ctx.fill();

    ctx.fillStyle = "#041022";
    ctx.font = "bold 10px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("LOAD BALANCER", player.x, player.y + 3.5);
    ctx.restore();
  }

  function routePacketToNode(p, target) {
    if (p.assignedNode) return;
    if (target.maxAssign && p.weight && p.weight > target.maxAssign) {
      addFloatingText(target.x, target.y - 28, `MAX ≤${target.maxAssign}!`, "#ff2a6d");
      playTone(150, 0.14, "sawtooth", 0.08);
      return;
    }
    if (p.type !== "coolant" && target.load >= target.capacity) {
      addFloatingText(target.x, target.y - 28, "SERVER AT CAPACITY!", "#ff2a6d");
      playTone(150, 0.14, "sawtooth", 0.08);
      return;
    }
    const leastLoad = getLeastLoadedNode().load;
    p.assignedNode = target;
    p.wasOptimal = target.load <= leastLoad + 5;
    if (selectedPacket === p) selectedPacket = null;
    playTone(640, 0.06, "sine", 0.05);
  }

  function applyPacketToNode(p, target) {
    const isOptimal = p.wasOptimal;
    const bonus = isOptimal ? 10 : 0;
    const loadAdd = p.weight || (p.type === "compute" ? 18 : 8);

    if (p.type === "http") {
      target.load = Math.min(target.capacity, target.load + loadAdd);
      target.flash = 0.7;
      score += 15 + bonus;
      packetsRouted++;
      rebalanceCharge = Math.min(100, rebalanceCharge + 4);
      addParticles(target.x, target.y - 10, "#00f0ff", 10);
      addFloatingText(target.x, target.y - 26, isOptimal ? "+25 BALANCED!" : "+15 ROUTED", "#00f0ff");
      playTone(540, 0.08, "sine", 0.06);
    } else if (p.type === "compute") {
      target.load = Math.min(target.capacity, target.load + loadAdd);
      target.flash = 0.9;
      score += 40 + bonus;
      packetsRouted++;
      rebalanceCharge = Math.min(100, rebalanceCharge + 7);
      addParticles(target.x, target.y - 10, "#b026ff", 14);
      addFloatingText(target.x, target.y - 26, isOptimal ? "+50 BALANCED!" : "+40 ROUTED", "#b026ff");
      playTone(420, 0.12, "triangle", 0.08);
      if (target.load >= target.capacity) {
        health -= 12;
        addFloatingText(target.x, target.y - 42, "OVERLOAD!", "#ff2a6d");
        playTone(150, 0.2, "sawtooth", 0.09);
      }
    } else if (p.type === "coolant") {
      nodes.forEach((n) => (n.load = Math.max(0, n.load - 22)));
      health = Math.min(100, health + 10);
      score += 20;
      addParticles(target.x, target.y - 10, "#00ff88", 14);
      addFloatingText(target.x, target.y - 26, "COOLED +10%", "#00ff88");
      playTone(760, 0.14, "sine", 0.08);
    }
    updateHUD();
  }

  function drawObstacles() {
    obstacles.forEach((obs) => {
      ctx.save();
      ctx.fillStyle = "rgba(255, 166, 0, 0.14)";
      ctx.strokeStyle = "#ffa600";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(obs.x, obs.y, obs.w, obs.h, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffa600";
      ctx.font = "bold 9px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("FIREWALL", obs.x + obs.w / 2, obs.y + 11);
      ctx.restore();
    });

    if (movingHazard && wave >= 2) {
      ctx.save();
      ctx.fillStyle = "rgba(255, 42, 109, 0.2)";
      ctx.strokeStyle = "#ff2a6d";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(movingHazard.x, movingHazard.y, movingHazard.w, movingHazard.h, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ff2a6d";
      ctx.font = "bold 9px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("SURGE", movingHazard.x + movingHazard.w / 2, movingHazard.y + 10.5);
      ctx.restore();
    }
  }

  function drawPackets() {
    packets.forEach((p) => {
      if (p.assignedNode) {
        ctx.save();
        ctx.strokeStyle = "rgba(0, 240, 255, 0.45)";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.assignedNode.x, p.assignedNode.y);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      if (p === selectedPacket) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, p.r + 7, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.rotate(p.rot);

      if (p.type === "http") {
        ctx.shadowColor = "#00f0ff";
        ctx.shadowBlur = 12;
        ctx.fillStyle = "#00f0ff";
        ctx.fillRect(-p.r, -p.r, p.r * 2, p.r * 2);
      } else if (p.type === "compute") {
        ctx.shadowColor = "#b026ff";
        ctx.shadowBlur = 14;
        ctx.fillStyle = "#b026ff";
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const px = Math.cos(a) * p.r;
          const py = Math.sin(a) * p.r;
          i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      } else if (p.type === "coolant") {
        ctx.shadowColor = "#00ff88";
        ctx.shadowBlur = 12;
        ctx.fillStyle = "#00ff88";
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === "ddos") {
        ctx.shadowColor = "#ff2a6d";
        ctx.shadowBlur = 15;
        ctx.fillStyle = "#ff2a6d";
        ctx.beginPath();
        ctx.moveTo(0, -p.r * 1.2);
        ctx.lineTo(p.r * 1.1, p.r);
        ctx.lineTo(-p.r * 1.1, p.r);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();

      if (p.weight) {
        ctx.save();
        ctx.fillStyle = "#040814";
        ctx.font = "bold 11px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(p.weight), p.x, p.y);
        ctx.restore();
      }
    });
  }

  function drawEffects() {
    if (pulseWave) {
      ctx.save();
      ctx.strokeStyle = "rgba(0, 240, 255, 0.55)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pulseWave.x, pulseWave.y, pulseWave.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    particles.forEach((pt) => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
      ctx.restore();
    });

    floatingTexts.forEach((ft) => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, ft.life);
      ctx.fillStyle = ft.color;
      ctx.font = "bold 13px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    });
  }

  function drawLevelGuide() {
    if (state !== "playing") return;

    let msg = "";
    let borderColor = "rgba(0, 240, 255, 0.45)";
    let textColor = "#00f0ff";

    if (wave === 1) {
      msg = selectedPacket
        ? "LEVEL 1 — STEP 2: Assign to a suitable server (Click node or press 1–4)"
        : "LEVEL 1 — STEP 1: Select a workload unit (Click packet or press TAB)";
      if (selectedPacket) {
        borderColor = "rgba(0, 255, 136, 0.5)";
        textColor = "#00ff88";
      }
    } else {
      const feMax = Math.round(Math.max(nodes[0].load, nodes[1].load));
      const beMax = Math.round(Math.max(nodes[2].load, nodes[3].load));
      const feOk = feMax <= 75;
      const beOk = beMax <= 75;
      msg = `LEVEL ${wave} TARGETS — FE TIER (EDGE/API): ${feMax}/75 ${feOk ? "✓" : "⚠"}  |  BE TIER (DB/AUTH): ${beMax}/75 ${beOk ? "✓" : "⚠"}`;
      if (!feOk || !beOk) {
        borderColor = "rgba(255, 42, 109, 0.6)";
        textColor = "#ff2a6d";
      } else {
        borderColor = "rgba(0, 255, 136, 0.5)";
        textColor = "#00ff88";
      }
    }

    ctx.save();
    ctx.fillStyle = "rgba(6, 11, 24, 0.78)";
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    const boxW = Math.min(600, width - 80);
    const boxX = (width - boxW) / 2;
    ctx.beginPath();
    ctx.roundRect(boxX, 12, boxW, 28, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.font = "600 11px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(msg, width / 2, 30);
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, width, height);
    drawGrid();
    drawObstacles();
    drawNodes();
    drawPackets();
    drawPlayer();
    drawEffects();
    drawLevelGuide();
  }

  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (state === "playing") {
      update(dt);
    }
    render();
    requestAnimationFrame(loop);
  }

  function startGame() {
    resetGame();
    state = "playing";
    startOverlay.classList.remove("active");
    pauseOverlay.classList.remove("active");
    winOverlay.classList.remove("active");
    gameoverOverlay.classList.remove("active");
    playTone(440, 0.15, "sine", 0.08);
  }

  function togglePause() {
    if (state === "playing") {
      state = "paused";
      pauseOverlay.classList.add("active");
    } else if (state === "paused") {
      state = "playing";
      pauseOverlay.classList.remove("active");
    }
  }

  function winGame() {
    state = "win";
    winScoreEl.textContent = score;
    winTimeEl.textContent = formatTime(elapsedTime);
    winPacketsEl.textContent = packetsRouted;
    winThreatsEl.textContent = threatsBlocked;
    winOverlay.classList.add("active");
    playTone(784, 0.35, "triangle", 0.12);
    updateHUD();
  }

  function endGame() {
    state = "gameover";
    finalScoreEl.textContent = score;
    finalWaveEl.textContent = wave;
    finalPacketsEl.textContent = packetsRouted;
    finalThreatsEl.textContent = threatsBlocked;
    gameoverOverlay.classList.add("active");
    playTone(110, 0.45, "sawtooth", 0.12);
  }

  // Input listeners
  window.addEventListener("resize", resize);

  window.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") keys.left = true;
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") keys.right = true;
    if (e.key === " ") {
      e.preventDefault();
      triggerRebalance();
    }
    if (e.key === "Tab" && state === "playing") {
      e.preventDefault();
      const selectable = packets.filter((p) => p.type !== "ddos");
      if (selectable.length > 0) {
        const idx = selectable.indexOf(selectedPacket);
        selectedPacket = selectable[(idx + 1) % selectable.length];
      }
    }
    if (["1", "2", "3", "4"].includes(e.key) && state === "playing" && selectedPacket) {
      const nodeIdx = Number(e.key) - 1;
      if (nodes[nodeIdx]) routePacketToNode(selectedPacket, nodes[nodeIdx]);
    }
    if (e.key === "p" || e.key === "P" || e.key === "Escape") {
      if (state === "playing" || state === "paused") togglePause();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") keys.left = false;
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") keys.right = false;
  });

  canvas.addEventListener("mousemove", (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    player.targetX = mx;
    if (draggingPacket && state === "playing") {
      draggingPacket.x = mx;
      draggingPacket.y = my;
    }
  });

  canvas.addEventListener("mouseup", (e) => {
    if (!draggingPacket || state !== "playing") {
      draggingPacket = null;
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const targetNode = nodes.find(
      (n) =>
        mx >= n.x - n.w / 2 - 16 &&
        mx <= n.x + n.w / 2 + 16 &&
        my >= n.y - n.h / 2 - 24 &&
        my <= n.y + n.h / 2 + 16
    );
    if (targetNode) {
      routePacketToNode(draggingPacket, targetNode);
    }
    draggingPacket = null;
  });

  canvas.addEventListener("touchstart", (e) => {
    if (state !== "playing" || e.touches.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.touches[0].clientX - rect.left;
    const my = e.touches[0].clientY - rect.top;
    for (let i = packets.length - 1; i >= 0; i--) {
      const p = packets[i];
      if (p.isStatic && Math.hypot(mx - p.x, my - p.y) <= p.r + 16) {
        selectedPacket = p;
        draggingPacket = p;
        break;
      }
    }
  }, { passive: true });

  canvas.addEventListener("touchmove", (e) => {
    if (e.touches.length > 0) {
      const rect = canvas.getBoundingClientRect();
      const mx = e.touches[0].clientX - rect.left;
      const my = e.touches[0].clientY - rect.top;
      player.targetX = mx;
      if (draggingPacket && state === "playing") {
        draggingPacket.x = mx;
        draggingPacket.y = my;
      }
    }
  }, { passive: true });

  canvas.addEventListener("touchend", () => {
    if (!draggingPacket || state !== "playing") {
      draggingPacket = null;
      return;
    }
    const targetNode = nodes.find(
      (n) =>
        draggingPacket.x >= n.x - n.w / 2 - 16 &&
        draggingPacket.x <= n.x + n.w / 2 + 16 &&
        draggingPacket.y >= n.y - n.h / 2 - 24 &&
        draggingPacket.y <= n.y + n.h / 2 + 16
    );
    if (targetNode) routePacketToNode(draggingPacket, targetNode);
    draggingPacket = null;
  });

  canvas.addEventListener("mousedown", (e) => {
    if (state !== "playing") return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    // Click to zap DDoS threats or select/route workload units
    for (let i = packets.length - 1; i >= 0; i--) {
      const p = packets[i];
      const dist = Math.hypot(mx - p.x, my - p.y);
      if (p.type === "ddos" && dist <= p.r + 16) {
        addParticles(p.x, p.y, "#ff2a6d", 16);
        addFloatingText(p.x, p.y, "+25 ZAPPED", "#ff2a6d");
        score += 25;
        threatsBlocked++;
        rebalanceCharge = Math.min(100, rebalanceCharge + 6);
        playTone(720, 0.09, "square", 0.06);
        packets.splice(i, 1);
        updateHUD();
        return;
      } else if (p.type !== "ddos" && dist <= p.r + 14) {
        selectedPacket = p;
        if (p.isStatic) draggingPacket = p;
        playTone(620, 0.05, "sine", 0.04);
        return;
      }
    }

    // Click a server node to route the selected workload unit
    if (selectedPacket) {
      const clickedNode = nodes.find(
        (n) =>
          mx >= n.x - n.w / 2 &&
          mx <= n.x + n.w / 2 &&
          my >= n.y - n.h / 2 &&
          my <= n.y + n.h / 2
      );
      if (clickedNode) {
        routePacketToNode(selectedPacket, clickedNode);
      }
    }
  });

  function restartCurrentLevel() {
    const currentWave = wave;
    resetGame();
    wave = currentWave;
    state = "playing";
    startOverlay.classList.remove("active");
    pauseOverlay.classList.remove("active");
    winOverlay.classList.remove("active");
    gameoverOverlay.classList.remove("active");
    updateHUD();
    playTone(440, 0.12, "sine", 0.08);
  }

  startBtn.addEventListener("click", startGame);
  resumeBtn.addEventListener("click", togglePause);
  winRestartBtn.addEventListener("click", startGame);
  restartBtn.addEventListener("click", startGame);
  restartLevelBtn.addEventListener("click", restartCurrentLevel);
  pauseBtn.addEventListener("click", togglePause);

  soundBtn.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    soundBtn.textContent = soundEnabled ? "🔊" : "🔇";
  });

  resize();
  requestAnimationFrame(loop);
})();
