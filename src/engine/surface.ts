import { FULLSCREEN_VERT, SURFACE_FRAG } from './surface-shaders';

type Theme = 'light' | 'dark';

interface SpringState {
  value: number;
  target: number;
  velocity: number;
}

/** Engraved line width, in CSS pixels. */
const LINE_WIDTH = 0.7;
/** The viewport short side, in CSS pixels, at which the underprint is drawn as designed. */
const DESIGN_SIZE = 900;
/** Caps the drawing buffer on very large displays. */
const MAX_PIXELS = 8_000_000;
/** Serene baseline frame rate at rest; ramps to native display rate while interacting. */
const IDLE_FPS = 30;

const REST_LIGHT = normalize3(-0.55, 0.6, 0.6);

/**
 * Draws the engraved page and drives its subtle motion and optics:
 * - raking cursor light modulating helical cord stroke weights, OVI sheen, and watermark
 * - rose-engine scroll-wheel flywheel with smooth momentum and adaptive 30<->native VRR
 */
export class Surface {
  private readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private uResolution: WebGLUniformLocation | null = null;
  private uTheme: WebGLUniformLocation | null = null;
  private uLineWidth: WebGLUniformLocation | null = null;
  private uDensity: WebGLUniformLocation | null = null;
  private uPhase: WebGLUniformLocation | null = null;
  private uLight: WebGLUniformLocation | null = null;

  private theme: Theme;
  private scale = 1;
  private shortSide = DESIGN_SIZE;

  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly capture = document.documentElement.dataset.capture === 'true';

  private frame = 0;
  private lastTick = 0;
  private lastRender = -Infinity;
  private lastInteractionAt = -Infinity;
  private phase = 0;
  private flywheelVel = 0;

  private readonly lightX = createSpring(REST_LIGHT[0]);
  private readonly lightY = createSpring(REST_LIGHT[1]);
  private readonly lightZ = createSpring(REST_LIGHT[2]);

  constructor(canvas: HTMLCanvasElement, theme: Theme) {
    this.canvas = canvas;
    this.theme = theme;
    if (!this.initGL()) return;

    this.bindEvents();
    this.resize();
    this.render();
    this.start();
  }

  public isSupported(): boolean {
    return this.gl !== null;
  }

  public setTheme(theme: Theme): void {
    this.theme = theme;
    this.render();
  }

  private get moving(): boolean {
    return !this.capture && !this.reducedMotion.matches;
  }

  private bindEvents(): void {
    new ResizeObserver(() => {
      this.resize();
      this.render();
    }).observe(this.canvas);

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.stop();
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.initGL();
      this.resize();
      this.render();
      this.start();
    });

    this.reducedMotion.addEventListener('change', () => {
      this.stop();
      if (this.reducedMotion.matches) {
        this.flywheelVel = 0;
      }
      this.render();
      this.start();
    });

    if (this.capture) return;

    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', this.onPointerLeave);
    window.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('blur', this.onBlur);
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    this.lastInteractionAt = performance.now();
    this.updateLightTarget(e.clientX, e.clientY);
    this.wake();
  };

  private readonly onPointerLeave = (): void => {
    this.resetLightTarget();
    this.lastInteractionAt = performance.now();
    this.wake();
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (!this.moving) return;
    e.preventDefault();

    const unitScale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 240 : 1;
    const delta = (e.deltaY + e.deltaX * 0.5) * unitScale;
    this.flywheelVel = clamp(this.flywheelVel + delta * 0.028, -20, 20);
    this.lastInteractionAt = performance.now();
    this.wake();
  };

  private readonly onBlur = (): void => {
    this.resetLightTarget();
    this.wake();
  };

  private updateLightTarget(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(rect.width, 1);
    const h = Math.max(rect.height, 1);
    const nx = clamp(((clientX - rect.left) / w) * 2 - 1, -1, 1);
    const ny = clamp(1 - ((clientY - rect.top) / h) * 2, -1, 1);

    const [lx, ly, lz] = normalize3(
      -0.35 + nx * 0.68,
      0.42 + ny * 0.56,
      0.6 - 0.1 * Math.min(Math.hypot(nx, ny), 1),
    );
    this.lightX.target = lx;
    this.lightY.target = ly;
    this.lightZ.target = lz;
  }

  private resetLightTarget(): void {
    this.lightX.target = REST_LIGHT[0];
    this.lightY.target = REST_LIGHT[1];
    this.lightZ.target = REST_LIGHT[2];
  }

  private hasActivePhysics(now: number): boolean {
    return (
      Math.abs(this.flywheelVel) > 0.01 ||
      !isSpringSettled(this.lightX) ||
      !isSpringSettled(this.lightY) ||
      !isSpringSettled(this.lightZ) ||
      now - this.lastInteractionAt < 1100
    );
  }

  private start(): void {
    if (this.capture || this.frame) return;
    if (!this.moving && !this.hasActivePhysics(performance.now())) return;
    this.lastTick = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private wake(): void {
    if (this.capture || this.frame) return;
    this.lastTick = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  // requestAnimationFrame pauses cleanly in background tabs.
  private readonly tick = (now: number): void => {
    const dt = Math.min(Math.max((now - this.lastTick) / 1000, 0), 0.05);
    this.lastTick = now;

    stepSpring(this.lightX, dt, 26, 10.2);
    stepSpring(this.lightY, dt, 26, 10.2);
    stepSpring(this.lightZ, dt, 26, 10.2);

    if (this.moving) {
      this.flywheelVel *= Math.exp(-dt * 2.6);
      if (Math.abs(this.flywheelVel) < 0.004) this.flywheelVel = 0;
      this.phase += (1 + this.flywheelVel) * dt;
    }

    const active = this.hasActivePhysics(now);
    if (!this.moving && !active) {
      this.render();
      this.frame = 0;
      return;
    }

    this.frame = requestAnimationFrame(this.tick);

    if (!active && now - this.lastRender < 1000 / IDLE_FPS - 4) {
      return;
    }

    this.lastRender = now;
    this.render();
  };

  private initGL(): boolean {
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) return false;

    const program = linkProgram(gl, FULLSCREEN_VERT, SURFACE_FRAG);
    if (!program) return false;

    this.gl = gl;
    this.program = program;
    this.uResolution = gl.getUniformLocation(program, 'uResolution');
    this.uTheme = gl.getUniformLocation(program, 'uTheme');
    this.uLineWidth = gl.getUniformLocation(program, 'uLineWidth');
    this.uDensity = gl.getUniformLocation(program, 'uDensity');
    this.uPhase = gl.getUniformLocation(program, 'uPhase');
    this.uLight = gl.getUniformLocation(program, 'uLight');
    gl.bindVertexArray(gl.createVertexArray());
    return true;
  }

  private resize(): void {
    const { width, height } = this.canvas.getBoundingClientRect();
    const area = Math.max(width * height, 1);
    this.scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / area));
    this.shortSide = Math.max(Math.min(width, height), 1);
    this.canvas.width = Math.max(1, Math.round(width * this.scale));
    this.canvas.height = Math.max(1, Math.round(height * this.scale));
  }

  private render(): void {
    const { gl, program } = this;
    if (!gl || !program || gl.isContextLost()) return;

    const { width, height } = this.canvas;
    const [lx, ly, lz] = normalize3(this.lightX.value, this.lightY.value, this.lightZ.value);

    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    gl.uniform2f(this.uResolution, width, height);
    gl.uniform1f(this.uTheme, this.theme === 'dark' ? 1 : 0);
    gl.uniform1f(this.uLineWidth, LINE_WIDTH * this.scale);
    gl.uniform1f(this.uDensity, clamp(this.shortSide / DESIGN_SIZE, 0.55, 1.3));
    gl.uniform1f(this.uPhase, this.moving ? this.phase : 0);
    gl.uniform3f(this.uLight, lx, ly, lz);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

function linkProgram(gl: WebGL2RenderingContext, vert: string, frag: string): WebGLProgram | null {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (import.meta.env.DEV && !gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(shader));
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function createSpring(initial: number): SpringState {
  return { value: initial, target: initial, velocity: 0 };
}

function stepSpring(s: SpringState, dt: number, stiffness: number, damping: number): void {
  if (dt <= 0) return;
  const substeps = dt > 0.02 ? 2 : 1;
  const h = dt / substeps;
  for (let i = 0; i < substeps; i++) {
    const accel = -stiffness * (s.value - s.target) - damping * s.velocity;
    s.velocity += accel * h;
    s.value += s.velocity * h;
  }
  if (isSpringSettled(s)) {
    s.value = s.target;
    s.velocity = 0;
  }
}

function isSpringSettled(s: SpringState): boolean {
  return Math.abs(s.value - s.target) < 5e-4 && Math.abs(s.velocity) < 5e-4;
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}
