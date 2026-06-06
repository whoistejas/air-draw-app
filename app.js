// app.js - Main dashboard controller for AirSketch Pro

document.addEventListener('DOMContentLoaded', () => {
  // DOM Elements
  const webcamVideo = document.getElementById('webcam');
  const paintCanvas = document.getElementById('paint-canvas');
  const debugCanvas = document.getElementById('debug-canvas');
  const modalOverlay = document.getElementById('modal-overlay');
  const startAppBtn = document.getElementById('start-app-btn');
  
  const statusWebcam = document.getElementById('status-webcam');
  const statusModel = document.getElementById('status-model');
  const hudGesture = document.getElementById('hud-gesture');
  const hudHandX = document.getElementById('hud-hand-x');
  const hudHandY = document.getElementById('hud-hand-y');
  const hudFps = document.getElementById('hud-fps');
  
  const colorOptions = document.querySelectorAll('.color-option');
  const brushSizeInput = document.getElementById('brush-size');
  const brushSizeVal = document.getElementById('brush-size-val');
  const styleBtns = document.querySelectorAll('.style-btn');
  
  const btnUndo = document.getElementById('btn-undo');
  const btnRedo = document.getElementById('btn-redo');
  const btnClear = document.getElementById('btn-clear');
  const btnDownload = document.getElementById('btn-download');
  
  const btnToggleVideo = document.getElementById('btn-toggle-video');
  const btnToggleTracking = document.getElementById('btn-toggle-tracking');
  
  // Custom cursor element
  const cursorEl = document.getElementById('airsketch-cursor');

  // Core Painting Settings
  let activeColor = '#00f2fe';
  let activeSize = 8;
  let activeStyle = 'neon'; // solid, neon, calligraphy, depth
  let isVideoVisible = true;
  let isTrackingActive = true;
  
  // Canvas Contexts
  const paintCtx = paintCanvas.getContext('2d');
  const debugCtx = debugCanvas.getContext('2d');
  
  // Undo/Redo Stacks (Store ImageData)
  const undoStack = [];
  const redoStack = [];
  const maxStackSize = 25;

  // Drawing Path State
  let pathPoints = []; // Holds points for the current active stroke
  let lastActiveCoordinates = null;
  let speedWidth = activeSize; // Calligraphy width interpolation
  
  // Particle Emitter System
  let particles = [];
  
  // Hover Click System State
  let hoverTimer = 0;
  const hoverThreshold = 1000; // 1 second hover to click
  let lastHoveredElement = null;
  let lastTime = performance.now();
  
  // FPS calculation
  let frameCount = 0;
  let fpsTimer = 0;
  let currentFps = 0;

  // Particle Class definitions
  class Particle {
    constructor(x, y, color) {
      this.x = x;
      this.y = y;
      this.color = color;
      this.size = Math.random() * 5 + 3;
      this.speedX = (Math.random() - 0.5) * 3;
      this.speedY = (Math.random() - 0.5) * 3;
      this.alpha = 1;
      this.decay = Math.random() * 0.03 + 0.015;
    }
    
    update() {
      this.x += this.speedX;
      this.y += this.speedY;
      this.alpha -= this.decay;
      if (this.size > 0.1) this.size -= 0.08;
    }
    
    draw(ctx) {
      ctx.save();
      ctx.globalAlpha = this.alpha;
      ctx.shadowBlur = 6;
      ctx.shadowColor = this.color;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Set up SDK instance
  const sdk = new AirSketchSDK({
    videoElement: webcamVideo,
    width: 640,
    height: 480,
    smoothingFactor: 0.65,
    minDetectionConfidence: 0.7,
    minTrackingConfidence: 0.7
  });

  // Handle Resize of canvas physically
  function resizeCanvases() {
    const rect = paintCanvas.parentElement.getBoundingClientRect();
    
    // Create temporary canvases to save current state
    const tempPaint = document.createElement('canvas');
    tempPaint.width = paintCanvas.width;
    tempPaint.height = paintCanvas.height;
    const tempCtx = tempPaint.getContext('2d');
    tempCtx.drawImage(paintCanvas, 0, 0);

    // Apply dimensions to physical elements
    paintCanvas.width = rect.width;
    paintCanvas.height = rect.height;
    debugCanvas.width = rect.width;
    debugCanvas.height = rect.height;

    // Restore painting canvas state
    paintCtx.drawImage(tempPaint, 0, 0, rect.width, rect.height);
    
    // Re-apply properties
    paintCtx.lineCap = 'round';
    paintCtx.lineJoin = 'round';
  }

  window.addEventListener('resize', resizeCanvases);

  // Initialize Canvas Snapshots
  function saveState() {
    if (undoStack.length >= maxStackSize) undoStack.shift();
    undoStack.push(paintCtx.getImageData(0, 0, paintCanvas.width, paintCanvas.height));
    redoStack.length = 0; // Clear redo history
    btnUndo.disabled = false;
    btnRedo.disabled = true;
  }

  // Trigger Undo
  function undo() {
    if (undoStack.length > 0) {
      const currentState = paintCtx.getImageData(0, 0, paintCanvas.width, paintCanvas.height);
      redoStack.push(currentState);
      btnRedo.disabled = false;

      const previousState = undoStack.pop();
      paintCtx.putImageData(previousState, 0, 0);

      if (undoStack.length === 0) {
        btnUndo.disabled = true;
      }
    }
  }

  // Trigger Redo
  function redo() {
    if (redoStack.length > 0) {
      const nextState = redoStack.pop();
      undoStack.push(paintCtx.getImageData(0, 0, paintCanvas.width, paintCanvas.height));
      btnUndo.disabled = false;

      paintCtx.putImageData(nextState, 0, 0);

      if (redoStack.length === 0) {
        btnRedo.disabled = true;
      }
    }
  }

  // Start System Button Trigger
  startAppBtn.addEventListener('click', async () => {
    modalOverlay.style.opacity = 0;
    setTimeout(() => modalOverlay.style.display = 'none', 500);
    
    try {
      statusWebcam.querySelector('.status-dot').style.background = '#f59e0b'; // orange loading
      statusWebcam.querySelector('.status-dot').style.boxShadow = '0 0 10px #f59e0b';
      
      await sdk.start();
      
      statusWebcam.querySelector('.status-dot').className = 'status-dot active';
      statusModel.querySelector('.status-dot').className = 'status-dot active';
      
      resizeCanvases();
      // Initialize with empty screen on stack
      undoStack.push(paintCtx.getImageData(0, 0, paintCanvas.width, paintCanvas.height));
    } catch (err) {
      console.error("Initialization Failed:", err);
      alert("Could not access your camera. Please ensure permissions are granted and no other app is using it.");
      statusWebcam.querySelector('.status-dot').style.background = '#ef4444';
      modalOverlay.style.display = 'flex';
      modalOverlay.style.opacity = 1;
    }
  });

  // DOM Elements for custom color picker
  const customColorPicker = document.getElementById('custom-color-picker');
  const customColorBtn = document.querySelector('.custom-picker-btn');

  // UI Colors Configuration
  colorOptions.forEach(opt => {
    opt.addEventListener('click', (e) => {
      colorOptions.forEach(o => o.classList.remove('active'));
      if (customColorBtn) {
        customColorBtn.classList.remove('active');
        customColorBtn.style.borderColor = 'rgba(255, 255, 255, 0.2)';
        customColorBtn.style.boxShadow = 'none';
        customColorBtn.style.color = 'var(--text-secondary)';
      }
      opt.classList.add('active');
      activeColor = window.getComputedStyle(opt).backgroundColor;
    });
  });

  // Custom Color Picker Integration
  if (customColorPicker && customColorBtn) {
    customColorPicker.addEventListener('input', (e) => {
      colorOptions.forEach(o => o.classList.remove('active'));
      customColorBtn.classList.add('active');
      
      activeColor = e.target.value;
      
      // Update custom button styles to show current selection
      customColorBtn.style.borderColor = activeColor;
      customColorBtn.style.boxShadow = `0 0 12px ${activeColor}`;
      customColorBtn.style.color = activeColor;
    });
  }

  // Brush Size Configuration
  brushSizeInput.addEventListener('input', (e) => {
    activeSize = parseInt(e.target.value);
    brushSizeVal.textContent = `${activeSize}px`;
  });

  // Brush Style Configuration
  styleBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      styleBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeStyle = btn.dataset.style;
    });
  });

  // Clear Canvas Screen
  btnClear.addEventListener('click', () => {
    saveState();
    paintCtx.clearRect(0, 0, paintCanvas.width, paintCanvas.height);
  });

  btnUndo.addEventListener('click', undo);
  btnRedo.addEventListener('click', redo);

  // Download Art Image
  btnDownload.addEventListener('click', () => {
    // Generate output with black background or transparency
    const outputCanvas = document.createElement('canvas');
    outputCanvas.width = paintCanvas.width;
    outputCanvas.height = paintCanvas.height;
    const outputCtx = outputCanvas.getContext('2d');

    // Make beautiful pitch black background
    outputCtx.fillStyle = '#07070c';
    outputCtx.fillRect(0, 0, outputCanvas.width, outputCanvas.height);
    outputCtx.drawImage(paintCanvas, 0, 0);

    const link = document.createElement('a');
    link.download = `AirSketch-${Date.now()}.png`;
    link.href = outputCanvas.toDataURL('image/png');
    link.click();
  });

  // Toggle Video Layer
  btnToggleVideo.addEventListener('click', () => {
    isVideoVisible = !isVideoVisible;
    if (isVideoVisible) {
      paintCanvas.parentElement.classList.remove('camera-hidden');
      btnToggleVideo.innerHTML = '<i class="fas fa-video"></i> Hide Camera';
      btnToggleVideo.classList.remove('active');
    } else {
      paintCanvas.parentElement.classList.add('camera-hidden');
      btnToggleVideo.innerHTML = '<i class="fas fa-video-slash"></i> Show Camera';
      btnToggleVideo.classList.add('active');
    }
  });

  // Toggle Tracking Pause
  btnToggleTracking.addEventListener('click', () => {
    isTrackingActive = !isTrackingActive;
    if (isTrackingActive) {
      sdk.start();
      btnToggleTracking.innerHTML = '<i class="fas fa-pause"></i> Pause Tracking';
      btnToggleTracking.classList.remove('active');
      statusModel.querySelector('.status-dot').className = 'status-dot active';
    } else {
      sdk.stop();
      btnToggleTracking.innerHTML = '<i class="fas fa-play"></i> Resume Tracking';
      btnToggleTracking.classList.add('active');
      statusModel.querySelector('.status-dot').className = 'status-dot';
      hudGesture.textContent = 'PAUSED';
      cursorEl.style.display = 'none';
      debugCtx.clearRect(0, 0, debugCanvas.width, debugCanvas.height);
    }
  });

  // Main Hand Tracking Callback Event
  sdk.addEventListener('handupdate', (event) => {
    const { hands } = event.detail;
    
    // FPS Math
    frameCount++;
    const now = performance.now();
    const dt = now - lastTime;
    lastTime = now;
    fpsTimer += dt;
    if (fpsTimer >= 1000) {
      currentFps = Math.round((frameCount * 1000) / fpsTimer);
      hudFps.textContent = currentFps;
      frameCount = 0;
      fpsTimer = 0;
    }

    // Reset overlay debug drawings
    debugCtx.clearRect(0, 0, debugCanvas.width, debugCanvas.height);
    
    if (hands.length === 0) {
      hudGesture.textContent = 'NONE';
      hudGesture.className = 'hud-gesture-badge';
      cursorEl.style.display = 'none';
      
      // If we were drawing, finish path
      if (pathPoints.length > 0) {
        pathPoints = [];
      }
      resetHoverTimer();
      return;
    }

    // Standardize Left/Right mirror representation for UX
    const primaryHand = hands[0]; 
    const handX = Math.round(primaryHand.pointer.x * 100);
    const handY = Math.round(primaryHand.pointer.y * 100);
    
    hudHandX.textContent = `${handX}%`;
    hudHandY.textContent = `${100 - handY}%`;
    
    hudGesture.textContent = primaryHand.gesture;
    
    // Styling badge based on gesture
    if (primaryHand.gesture === 'DRAW') {
      hudGesture.className = 'hud-gesture-badge';
      hudGesture.style.background = 'var(--neon-green)';
      hudGesture.style.color = '#000';
    } else if (primaryHand.gesture === 'ERASE') {
      hudGesture.className = 'hud-gesture-badge';
      hudGesture.style.background = 'var(--neon-pink)';
      hudGesture.style.color = '#fff';
    } else if (primaryHand.gesture === 'POINTER') {
      hudGesture.className = 'hud-gesture-badge';
      hudGesture.style.background = 'var(--primary-glow)';
      hudGesture.style.color = '#000';
    } else {
      hudGesture.className = 'hud-gesture-badge';
      hudGesture.style.background = 'rgba(255,255,255,0.15)';
      hudGesture.style.color = 'var(--text-primary)';
    }

    // Map pointer to Canvas dimensions
    const canvasX = primaryHand.pointer.x * paintCanvas.width;
    const canvasY = primaryHand.pointer.y * paintCanvas.height;

    // Draw MediaPipe Hand skeleton on debug layer if camera feed visible
    if (isVideoVisible) {
      drawHandSkeleton(primaryHand.landmarks);
    }

    // Gesture Handlers
    if (primaryHand.gesture === 'DRAW') {
      resetHoverTimer();
      cursorEl.style.display = 'none';
      
      // If this is the start of a stroke, save current state to undo history
      if (pathPoints.length === 0) {
        saveState();
      }
      
      pathPoints.push({ x: canvasX, y: canvasY, z: primaryHand.pointer.z });
      drawSmoothingLine(paintCtx, pathPoints);
      
      // Spawn magical glow particles at drawing index tip
      if (activeStyle === 'neon' || Math.random() < 0.4) {
        particles.push(new Particle(canvasX, canvasY, activeColor));
      }
    } else {
      // Stroke ended
      if (pathPoints.length > 0) {
        pathPoints = [];
      }
    }

    if (primaryHand.gesture === 'ERASE') {
      resetHoverTimer();
      cursorEl.style.display = 'none';
      
      // Display big eraser ring
      const eraseRadius = activeSize * 6;
      debugCtx.save();
      debugCtx.strokeStyle = 'var(--neon-pink)';
      debugCtx.lineWidth = 2;
      debugCtx.beginPath();
      // Since debugCanvas is mirrored scaling, draw eraser at mirrored coordinates physically
      // Wait, primaryHand.pointer.x is raw mirrored. DebugCanvas is scaled -1 visually. 
      // So pointer.x * width must be corrected.
      // Actually, since debugCanvas has `transform: scaleX(-1)`, coordinates drawn in context
      // will be automatically flipped horizontally. 
      // Therefore, to place something physically matching the index finger in mirrored canvas:
      // Index landmark in mediaPipe coordinate matches unmirrored.
      // Let's get the landmark coordinates, map to width/height, and draw them!
      const wristX = primaryHand.landmarks[9].x * debugCanvas.width;
      const wristY = primaryHand.landmarks[9].y * debugCanvas.height;
      
      debugCtx.beginPath();
      debugCtx.arc(wristX, wristY, eraseRadius, 0, Math.PI * 2);
      debugCtx.stroke();
      
      // Draw eraser background hatch
      debugCtx.fillStyle = 'rgba(255, 0, 127, 0.15)';
      debugCtx.fill();
      debugCtx.restore();

      // Perform actual pixel erasing on Paint Canvas
      // In Paint Canvas, coordinates are normal. Pointer has 1-x.
      paintCtx.save();
      paintCtx.globalCompositeOperation = 'destination-out';
      paintCtx.beginPath();
      paintCtx.arc(canvasX, canvasY, eraseRadius, 0, Math.PI * 2);
      paintCtx.fill();
      paintCtx.restore();
    }

    if (primaryHand.gesture === 'POINTER') {
      // Map back to screen viewport to interact with HTML UI Buttons!
      // In POINTER mode, we reveal a futuristic reticle
      cursorEl.style.display = 'block';
      
      // Find canvas absolute offset in window
      const rect = paintCanvas.getBoundingClientRect();
      const screenX = rect.left + (primaryHand.pointer.x * rect.width);
      const screenY = rect.top + (primaryHand.pointer.y * rect.height);
      
      cursorEl.style.left = `${screenX}px`;
      cursorEl.style.top = `${screenY}px`;

      // Check what DOM element is under this cursor
      // Temporarily hide cursor so we don't pick it up
      cursorEl.style.pointerEvents = 'none';
      const hitElement = document.elementFromPoint(screenX, screenY);

      if (hitElement && hitElement.classList.contains('hover-trigger')) {
        cursorEl.classList.add('loading');
        
        if (hitElement === lastHoveredElement) {
          hoverTimer += dt;
          if (hoverTimer >= hoverThreshold) {
            // Trigger hover action!
            hitElement.click();
            playClickRipple(screenX, screenY);
            resetHoverTimer();
          }
        } else {
          lastHoveredElement = hitElement;
          hoverTimer = 0;
        }
      } else {
        resetHoverTimer();
      }
    } else {
      cursorEl.style.display = 'none';
      resetHoverTimer();
    }
  });

  function resetHoverTimer() {
    hoverTimer = 0;
    lastHoveredElement = null;
    cursorEl.classList.remove('loading');
  }

  // Draw circular click visual ripple effect
  function playClickRipple(x, y) {
    const ripple = document.createElement('div');
    ripple.className = 'ripple-effect';
    ripple.style.position = 'fixed';
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    ripple.style.width = '20px';
    ripple.style.height = '20px';
    ripple.style.borderRadius = '50%';
    ripple.style.border = '2px solid var(--neon-pink)';
    ripple.style.transform = 'translate(-50%, -50%)';
    ripple.style.boxShadow = '0 0 10px var(--neon-pink)';
    ripple.style.pointerEvents = 'none';
    ripple.style.zIndex = '10001';
    ripple.style.transition = 'all 0.5s ease-out';
    
    document.body.appendChild(ripple);
    
    setTimeout(() => {
      ripple.style.width = '80px';
      ripple.style.height = '80px';
      ripple.style.opacity = 0;
    }, 10);
    
    setTimeout(() => ripple.remove(), 600);
  }

  // Core Drawing line interpolator (Quadratic Curves)
  function drawSmoothingLine(ctx, points) {
    if (points.length < 2) return;

    ctx.save();
    
    // Apply style operations
    if (activeStyle === 'neon') {
      // First pass: Thick outer blur stroke
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = activeSize * 2.2;
      ctx.shadowBlur = activeSize * 2.5;
      ctx.shadowColor = activeColor;
    } else {
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = activeSize;
      ctx.shadowBlur = 0;
    }

    // Calligraphy style varies thickness organically by velocity
    if (activeStyle === 'calligraphy') {
      const p1 = points[points.length - 2];
      const p2 = points[points.length - 1];
      const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      // Faster = Thinner
      const targetSize = Math.max(2, activeSize * (1.2 - Math.min(d / 22, 0.95)));
      speedWidth = speedWidth * 0.75 + targetSize * 0.25; // Smooth transitions
      ctx.lineWidth = speedWidth;
    }

    // Z-Depth brush varies based on Z dimension (distance to cam)
    if (activeStyle === 'depth') {
      const currentPoint = points[points.length - 1];
      // MediaPipe Z coordinates are usually small values centering near -0.05 to 0.05
      // Map closer Z values (larger size)
      const mappedZ = currentPoint.z !== undefined ? currentPoint.z : 0;
      const depthFactor = Math.min(Math.max((mappedZ + 0.15) * 4.5, 0.2), 3.0);
      ctx.lineWidth = activeSize * depthFactor;
    }

    ctx.beginPath();
    
    // Smooth Bezier calculations
    ctx.moveTo(points[0].x, points[0].y);
    
    let i;
    for (i = 1; i < points.length - 2; i++) {
      const xc = (points[i].x + points[i+1].x) / 2;
      const yc = (points[i].y + points[i+1].y) / 2;
      ctx.quadraticCurveTo(points[i].x, points[i].y, xc, yc);
    }
    
    // Curve through the last two points
    if (points.length > 2) {
      ctx.quadraticCurveTo(
        points[i].x, 
        points[i].y, 
        points[i+1].x, 
        points[i+1].y
      );
    } else {
      ctx.lineTo(points[points.length-1].x, points[points.length-1].y);
    }
    
    ctx.stroke();

    // Second pass for Neon style (White high-intensity center core)
    if (activeStyle === 'neon') {
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = activeSize * 0.5;
      ctx.stroke();
    }

    ctx.restore();
  }

  // Draw hand connections on debug layer
  function drawHandSkeleton(landmarks) {
    debugCtx.save();
    debugCtx.fillStyle = 'rgba(0, 242, 254, 0.8)';
    debugCtx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    debugCtx.lineWidth = 3;

    // Joint connection maps
    const connections = [
      [0, 1], [1, 2], [2, 3], [3, 4], // Thumb
      [0, 5], [5, 6], [6, 7], [7, 8], // Index
      [5, 9], [9, 10], [10, 11], [11, 12], // Middle
      [9, 13], [13, 14], [14, 15], [15, 16], // Ring
      [13, 17], [17, 18], [18, 19], [19, 20], // Pinky
      [0, 17] // Palm wrap
    ];

    // Draw connection lines
    connections.forEach(([p1, p2]) => {
      const pt1 = landmarks[p1];
      const pt2 = landmarks[p2];
      
      debugCtx.beginPath();
      debugCtx.moveTo(pt1.x * debugCanvas.width, pt1.y * debugCanvas.height);
      debugCtx.lineTo(pt2.x * debugCanvas.width, pt2.y * debugCanvas.height);
      debugCtx.stroke();
    });

    // Draw joint dot markers
    landmarks.forEach(joint => {
      debugCtx.beginPath();
      debugCtx.arc(joint.x * debugCanvas.width, joint.y * debugCanvas.height, 5, 0, Math.PI * 2);
      debugCtx.fill();
    });

    debugCtx.restore();
  }

  // Independent Particle Render Animation Loop
  function animateParticles() {
    // Clear debug and redraw particles
    // Render particles directly on the paint canvas? No! Drawing them on the paint canvas
    // would permanently bake them.
    // Instead, we can draw them on the DEBUG overlay canvas! Since the debug canvas is cleared
    // every hand frame anyway, we can clear and update particles inside our global animation loop!
    
    particles.forEach((p, idx) => {
      p.update();
      if (p.alpha <= 0.02 || p.size <= 0.1) {
        particles.splice(idx, 1);
      }
    });

    // Wait, where to draw particles?
    // Since debugCanvas is scaled scaleX(-1), drawing normal coordinates (pointer.x * width)
    // would be mirrored. But since pointer coordinates inside the paint canvas are corrected (1-x),
    // and particles coordinates are based on paint canvas coordinates,
    // if we draw them in debugCanvas we must compensate for the scaleX(-1) transform!
    // Compensating is easy: inside debugCtx draw call, we can just temporarily scale/translate
    // OR we can mirror x back: x_debug = debugCanvas.width - p.x.
    // Let's do that! It is incredibly lightweight and reliable.
    particles.forEach(p => {
      const correctedX = debugCanvas.width - p.x;
      debugCtx.save();
      debugCtx.globalAlpha = p.alpha;
      debugCtx.shadowBlur = 8;
      debugCtx.shadowColor = p.color;
      debugCtx.fillStyle = p.color;
      debugCtx.beginPath();
      debugCtx.arc(correctedX, p.y, p.size, 0, Math.PI * 2);
      debugCtx.fill();
      debugCtx.restore();
    });

    requestAnimationFrame(animateParticles);
  }

  // Launch particle loop
  animateParticles();
});
