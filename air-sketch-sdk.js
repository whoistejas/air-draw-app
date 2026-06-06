/**
 * AirSketch SDK - Advanced Modular Hand-Tracking & In-Air Drawing Engine
 * 
 * This SDK wraps MediaPipe Hands to provide a modular, event-driven interface
 * for tracking hand landmarks, detecting gestures, and calculating smoothed,
 * normalized coordinates for in-air interactions.
 * 
 * Perfect for embedding in drawing apps, games, or UI navigation.
 */

class AirSketchSDK extends EventTarget {
  constructor(options = {}) {
    super();
    this.videoElement = options.videoElement || null;
    this.width = options.width || 640;
    this.height = options.height || 480;
    this.maxNumHands = options.maxNumHands || 2;
    this.modelComplexity = options.modelComplexity !== undefined ? options.modelComplexity : 1;
    this.minDetectionConfidence = options.minDetectionConfidence || 0.75;
    this.minTrackingConfidence = options.minTrackingConfidence || 0.75;
    
    // Smoothing factor (0 = no smoothing, 0.9 = very heavy smoothing)
    this.smoothingFactor = options.smoothingFactor !== undefined ? options.smoothingFactor : 0.65;
    
    // Active states
    this.handsTracker = null;
    this.camera = null;
    this.isActive = false;
    this.isLoaded = false;
    
    // Historical positions for smoothing (mapped by hand index/label)
    this.smoothedPositions = {}; 
    
    // Current state of tracked hands
    this.state = {
      hands: [] // List of active hands with landmarks, gestures, and smoothed pointers
    };
  }

  /**
   * Dynamically loads MediaPipe script dependencies if not already loaded on window.
   */
  async loadDependencies() {
    if (window.Hands && window.Camera) {
      this.isLoaded = true;
      return true;
    }

    const dependencies = [
      { id: 'mp-camera-utils', url: 'https://cdn.jsdelivr.net/npm/@mediapipe/camera_utils/camera_utils.js' },
      { id: 'mp-hands', url: 'https://cdn.jsdelivr.net/npm/@mediapipe/hands/hands.js' }
    ];

    for (const dep of dependencies) {
      if (!document.getElementById(dep.id)) {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.id = dep.id;
          script.src = dep.url;
          script.crossOrigin = 'anonymous';
          script.onload = resolve;
          script.onerror = () => reject(new Error(`Failed to load dependency: ${dep.url}`));
          document.head.appendChild(script);
        });
      }
    }

    this.isLoaded = true;
    return true;
  }

  /**
   * Initializes the MediaPipe Hands model and hooks up the camera stream.
   */
  async initialize() {
    try {
      await this.loadDependencies();
      
      if (!this.videoElement) {
        // Create an offscreen video element if not provided
        this.videoElement = document.createElement('video');
        this.videoElement.style.display = 'none';
        this.videoElement.width = this.width;
        this.videoElement.height = this.height;
        document.body.appendChild(this.videoElement);
      }

      this.handsTracker = new window.Hands({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
      });

      this.handsTracker.setOptions({
        maxNumHands: this.maxNumHands,
        modelComplexity: this.modelComplexity,
        minDetectionConfidence: this.minDetectionConfidence,
        minTrackingConfidence: this.minTrackingConfidence
      });

      this.handsTracker.onResults((results) => this._processResults(results));

      this.dispatchEvent(new CustomEvent('initialized', { detail: { sdk: this } }));
      return true;
    } catch (error) {
      this.dispatchEvent(new CustomEvent('error', { detail: error }));
      throw error;
    }
  }

  /**
   * Starts tracking the camera stream.
   */
  async start() {
    if (!this.isLoaded) {
      await this.initialize();
    }

    if (this.isActive) return;

    try {
      // Get webcam stream
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: this.width },
          height: { ideal: this.height },
          facingMode: 'user'
        },
        audio: false
      });

      this.videoElement.srcObject = stream;
      this.videoElement.setAttribute('playsinline', true);
      this.videoElement.muted = true;
      await this.videoElement.play();

      // Hook up the MediaPipe camera helper
      this.camera = new window.Camera(this.videoElement, {
        onFrame: async () => {
          if (this.isActive) {
            await this.handsTracker.send({ image: this.videoElement });
          }
        },
        width: this.width,
        height: this.height
      });

      this.isActive = true;
      await this.camera.start();
      
      this.dispatchEvent(new CustomEvent('started'));
    } catch (error) {
      this.dispatchEvent(new CustomEvent('error', { detail: error }));
      throw error;
    }
  }

  /**
   * Stops tracking and releases resources.
   */
  stop() {
    if (!this.isActive) return;

    this.isActive = false;
    if (this.camera) {
      this.camera.stop();
      this.camera = null;
    }

    if (this.videoElement && this.videoElement.srcObject) {
      const tracks = this.videoElement.srcObject.getTracks();
      tracks.forEach(track => track.stop());
      this.videoElement.srcObject = null;
    }

    this.smoothedPositions = {};
    this.state.hands = [];
    this.dispatchEvent(new CustomEvent('stopped'));
  }

  /**
   * Internal processor for hand tracking results.
   */
  _processResults(results) {
    const activeHands = [];
    
    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
      for (let i = 0; i < results.multiHandLandmarks.length; i++) {
        const landmarks = results.multiHandLandmarks[i];
        const handedness = results.multiHandedness[i];
        
        // Hand orientation: index is usually Right or Left
        const label = handedness.label; // "Left" or "Right"
        const confidence = handedness.score;
        
        // Generate a stable key for smoothing
        const handKey = `${label}_${i}`;

        // Get key points
        const indexTip = landmarks[8];
        const middleTip = landmarks[12];
        const ringTip = landmarks[16];
        const pinkyTip = landmarks[20];
        const thumbTip = landmarks[4];
        
        const wrist = landmarks[0];

        // 1. Smooth the index finger tip coordinates (Primary Drawing Coordinate)
        // Camera input is mirrored, so we invert X: x_mirrored = 1 - x
        const rawX = 1 - indexTip.x;
        const rawY = indexTip.y;
        const rawZ = indexTip.z;

        if (!this.smoothedPositions[handKey]) {
          this.smoothedPositions[handKey] = { x: rawX, y: rawY, z: rawZ };
        } else {
          const smooth = this.smoothingFactor;
          this.smoothedPositions[handKey].x = (this.smoothedPositions[handKey].x * smooth) + (rawX * (1 - smooth));
          this.smoothedPositions[handKey].y = (this.smoothedPositions[handKey].y * smooth) + (rawY * (1 - smooth));
          this.smoothedPositions[handKey].z = (this.smoothedPositions[handKey].z * smooth) + (rawZ * (1 - smooth));
        }

        const pointer = {
          x: this.smoothedPositions[handKey].x,
          y: this.smoothedPositions[handKey].y,
          z: this.smoothedPositions[handKey].z
        };

        // 2. Identify Gesture
        const gesture = this._detectGesture(landmarks);

        // 3. Assemble hand data
        activeHands.push({
          index: i,
          label: label,
          confidence: confidence,
          landmarks: landmarks,
          pointer: pointer, // Filtered index tip coordinate
          gesture: gesture,
          rawIndexTip: { x: rawX, y: rawY, z: rawZ }
        });
      }
    }

    this.state.hands = activeHands;

    // Dispatch global events
    this.dispatchEvent(new CustomEvent('handupdate', { 
      detail: { 
        hands: activeHands,
        image: results.image 
      } 
    }));
  }

  /**
   * Advanced hand gesture analyzer.
   */
  _detectGesture(landmarks) {
    // Helper to measure Euclidean distance in 3D
    const dist = (p1, p2) => {
      return Math.sqrt(
        Math.pow(p1.x - p2.x, 2) + 
        Math.pow(p1.y - p2.y, 2) + 
        Math.pow(p1.z - p2.z, 2)
      );
    };

    // Calculate vertical extensions relative to joint reference points
    // Y decreases towards top of image, so higher up means landmark.y < joint.y
    const isIndexUp = landmarks[8].y < landmarks[6].y;
    const isMiddleUp = landmarks[12].y < landmarks[10].y;
    const isRingUp = landmarks[16].y < landmarks[14].y;
    const isPinkyUp = landmarks[20].y < landmarks[18].y;
    
    // Thumb: Check if extended outwards horizontally relative to index base
    // Use X distance. 
    const thumbIndexBaseDist = Math.abs(landmarks[4].x - landmarks[5].x);
    const isThumbUp = thumbIndexBaseDist > 0.09;

    // PINCH: Distance between index tip (8) and thumb tip (4) is extremely small
    const pinchDistance = dist(landmarks[8], landmarks[4]);
    const isPinching = pinchDistance < 0.038;

    // 1. ERASE Gesture: All 5 fingers extended open
    if (isIndexUp && isMiddleUp && isRingUp && isPinkyUp) {
      return 'ERASE';
    }

    // 2. PINCH / SELECT Gesture
    if (isPinching) {
      return 'PINCH';
    }

    // 3. POINTER / HOVER Gesture: Index and Middle up (Peace Sign)
    if (isIndexUp && isMiddleUp && !isRingUp && !isPinkyUp) {
      return 'POINTER';
    }

    // 4. DRAW Gesture: ONLY index is extended up, others curled in
    if (isIndexUp && !isMiddleUp && !isRingUp && !isPinkyUp) {
      return 'DRAW';
    }

    // Default gesture
    return 'NONE';
  }
}

// Export SDK to window scope for easy global loading
window.AirSketchSDK = AirSketchSDK;
