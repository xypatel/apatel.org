import { FULLSCREEN_VERT, SURFACE_FRAG } from './surface-shaders';

type Theme = 'light' | 'dark';

/** Engraved line width, in CSS pixels. */
const LINE_WIDTH = 0.7;
/** The viewport short side, in CSS pixels, at which the underprint is drawn as designed. */
const DESIGN_SIZE = 900;
/** Caps the drawing buffer on very large displays. */
const MAX_PIXELS = 8_000_000;
/** The motion is slow, so a modest frame rate keeps it smooth and spares the battery. */
const FPS = 30;

/**
 * Draws the engraved page. The cords turn and the underprint drifts, slowly;
 * with reduced motion, or when capturing the share image, it is drawn once and
 * again only when its size or theme changes.
 */
export class Surface {
  private readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private uResolution: WebGLUniformLocation | null = null;
  private uTheme: WebGLUniformLocation | null = null;
  private uLineWidth: WebGLUniformLocation | null = null;
  private uDensity: WebGLUniformLocation | null = null;
  private uTime: WebGLUniformLocation | null = null;
  private theme: Theme;
  private scale = 1;
  private shortSide = DESIGN_SIZE;

  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly capture = document.documentElement.dataset.capture === 'true';
  private readonly origin = performance.now();
  private frame = 0;
  private lastFrame = -Infinity;

  constructor(canvas: HTMLCanvasElement, theme: Theme) {
    this.canvas = canvas;
    this.theme = theme;
    if (!this.initGL()) return;

    new ResizeObserver(() => {
      this.resize();
      this.render();
    }).observe(canvas);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.stop();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.initGL();
      this.render();
      this.start();
    });
    this.reducedMotion.addEventListener('change', () => {
      this.stop();
      this.render();
      this.start();
    });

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

  private start(): void {
    if (this.moving && !this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  private stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  // requestAnimationFrame already pauses in background tabs.
  private readonly tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    if (now - this.lastFrame < 1000 / FPS - 4) return;
    this.lastFrame = now;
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
    this.uTime = gl.getUniformLocation(program, 'uTime');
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
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    gl.uniform2f(this.uResolution, width, height);
    gl.uniform1f(this.uTheme, this.theme === 'dark' ? 1 : 0);
    gl.uniform1f(this.uLineWidth, LINE_WIDTH * this.scale);
    gl.uniform1f(this.uDensity, Math.min(Math.max(this.shortSide / DESIGN_SIZE, 0.55), 1.3));
    gl.uniform1f(this.uTime, this.moving ? (performance.now() - this.origin) / 1000 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

function linkProgram(gl: WebGL2RenderingContext, vert: string, frag: string): WebGLProgram | null {
  const program = gl.createProgram();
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
