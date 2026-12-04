export const FULLSCREEN_VERT = /* glsl */ `#version 300 es
precision highp float;

void main() {
  float x = float((gl_VertexID & 1) << 2) - 1.0;
  float y = float((gl_VertexID & 2) << 1) - 1.0;
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

/**
 * An engraved print in two inks. Two cords cross the page edge to edge, each
 * engraved as helical lines whose weight models its form under raking light,
 * the falling cord laid over the rising one. They divide the page into four
 * fields: a guilloché net above and below, fine waves to either side, printed
 * in a second, paler ink.
 *
 * Tactile optics modulate the ink without extra chrome: raking cursor light
 * shifts helical stroke weights, reveals subtle OVI crest sheen and a latent
 * crossing rosette, and scrolling spins the rose-engine phase flywheel.
 */
export const SURFACE_FRAG = /* glsl */ `#version 300 es
precision highp float;

out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTheme;     // 0 = paper, 1 = night
uniform float uLineWidth; // engraved line width, in drawing-buffer pixels
uniform float uDensity;   // scales the underprint with the viewport so lines stay fine
uniform float uPhase;     // integrated phase in seconds; zero draws the still print
uniform vec3 uLight;      // normalized raking light vector

const float PI = 3.14159265;

// Lengths are in units of the viewport's short side.
const vec2 RISING = vec2(0.5812, 0.8137);
const float HALF_WIDTH = 0.072;
const float TWIST = 9.0;     // radians of helix per unit of length
const float LINES = 48.0;    // helical lines per cord
const float GAP_PX = 4.0;    // paper left around the upper cord
const vec3 REST_LIGHT = normalize(vec3(-0.55, 0.6, 0.6));

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

// Box-filtered lines at the integer values of f, w pixels wide. gpx is how much
// f changes per pixel; lines packed tighter than about two pixels fade to their
// average ink instead of aliasing.
float engrave(float f, float gpx, float w) {
  float d = abs(fract(f + 0.5) - 0.5) / max(gpx, 1e-6);
  float c = clamp(min(d + 0.5, 0.5 * w) - max(d - 0.5, -0.5 * w), 0.0, 1.0);
  return mix(c, clamp(w * gpx, 0.0, 1.0), smoothstep(0.25, 0.5, gpx));
}

// A cord seen side-on, engraved as helical lines. Returns (inkMask, oviSheen).
vec2 cord(vec2 p, vec2 dir, float spin, float px, float w, vec3 lightDir) {
  vec2 across = vec2(-dir.y, dir.x);
  float u = dot(p, dir);
  float v = dot(p, across);
  float inside = 1.0 - smoothstep(-0.5, 0.5, (abs(v) - HALF_WIDTH) / px);
  if (inside <= 0.0) return vec2(0.0);

  float s = clamp(v / HALF_WIDTH, -0.9995, 0.9995);
  float c = sqrt(1.0 - s * s);
  float a = asin(s);
  float spacing = 2.0 * PI / LINES;
  float gpx = sqrt(TWIST * TWIST + 1.0 / (HALF_WIDTH * HALF_WIDTH * c * c)) / spacing * px;

  vec3 N = vec3(across * s, c);
  float lit = max(dot(N, lightDir), 0.0);
  vec3 H = normalize(lightDir + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(N, H), 0.0), 18.0);

  float near = engrave((a - TWIST * u - spin) / spacing, gpx, w * mix(2.2, 0.45, lit));
  float far = engrave((PI - a - TWIST * u - spin) / spacing, gpx, w * 0.6) * 0.6 * (1.0 - 0.6 * lit);
  float edge = 1.0 - smoothstep(-0.5, 0.5, (HALF_WIDTH - abs(v)) / px - 1.0);

  float mask = max(max(near, far), edge) * inside;
  return vec2(mask, spec * mask);
}

// One family of lobed rings, its lobes turned by phase.
float rings(vec2 p, float r, float th, float sign, float phase, float pitch, float px, float w) {
  float lobes = 24.0;
  float amp = 2.4 * smoothstep(0.02, 0.22, r);
  vec2 er = p / max(r, 1e-4);
  vec2 et = vec2(-er.y, er.x) * amp * lobes * cos(lobes * th + phase) / max(r, 1e-4);
  return engrave(r * pitch + sign * amp * sin(lobes * th + phase), length(er * pitch + sign * et) * px, w);
}

// Two families of lobed rings that weave into a net, centred on the crossing.
// They turn against each other, so the weave slowly re-forms.
float net(vec2 p, float px, float w) {
  float r = length(p);
  float th = atan(p.y, p.x);
  float pitch = 150.0 * uDensity;
  float turn = uPhase * 0.045;
  return max(rings(p, r, th, 1.0, turn, pitch, px, w),
             rings(p, r, th, -1.0, -turn, pitch, px, w));
}

// Fine vertical waves, travelling slowly upward.
float waves(vec2 p, float px, float w) {
  float k = 210.0 * uDensity;
  float ph = p.y * 11.0 + sin(p.x * 4.0) * 2.0 - uPhase * 0.06;
  float f = (p.x + 0.016 * sin(ph)) * k;
  return engrave(f, length(vec2(1.0, 0.176 * cos(ph))) * k * px, w);
}

// Latent 16-lobe intaglio rosette watermark behind the crossing, emerging under oblique light.
float latentWatermark(vec2 p, float px, float w, vec3 lightDir) {
  float tilt = length(lightDir.xy - REST_LIGHT.xy);
  float reveal = smoothstep(0.10, 0.60, tilt);
  if (reveal <= 0.001) return 0.0;

  float r = length(p);
  float envelope = smoothstep(0.055, 0.13, r) * (1.0 - smoothstep(0.24, 0.35, r));
  if (envelope <= 0.001) return 0.0;

  float th = atan(p.y, p.x);
  float lobes = 16.0;
  float pitch = 128.0 * uDensity;
  float amp = 1.35 * smoothstep(0.04, 0.17, r);
  vec2 er = p / max(r, 1e-4);
  vec2 et = vec2(-er.y, er.x) * amp * lobes * cos(lobes * th - uPhase * 0.025) / max(r, 1e-4);
  float rosette = engrave(
    r * pitch + amp * sin(lobes * th - uPhase * 0.025),
    length(er * pitch + et) * px,
    w * 0.8
  );

  float catchAngle = 0.35 + 0.65 * abs(dot(normalize(p + vec2(1e-4)), normalize(lightDir.xy + vec2(1e-4))));
  return rosette * envelope * reveal * catchAngle;
}

// World-space cotton paper grain anchored to the sheet.
float paperFiber(vec2 p) {
  return noise(p * 315.0) * 0.5 + noise(p * 54.0) * 0.5;
}

void main() {
  float px = 1.0 / min(uResolution.x, uResolution.y);
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) * px;
  float w = uLineWidth;

  vec2 falling = vec2(RISING.x, -RISING.y);
  float sdFalling = abs(dot(p, vec2(-falling.y, falling.x))) - HALF_WIDTH;
  float sdRising = abs(dot(p, vec2(-RISING.y, RISING.x))) - HALF_WIDTH;
  float gap = GAP_PX * px;

  vec2 fallCord = cord(p, falling, uPhase * 0.025, px, w, uLight);
  vec2 riseCord = cord(p, RISING, -uPhase * 0.019, px, w, uLight);
  float riseMask = smoothstep(gap - px, gap + px, sdFalling);
  riseCord *= riseMask;

  // Top falling cord takes precedence cleanly over the crossing
  float lines = max(fallCord.x, riseCord.x);
  float spec = mix(riseCord.y, fallCord.y, smoothstep(0.15, 0.65, fallCord.x));

  // Above and below the crossing take the net; either side takes the waves.
  bool vertical = dot(p, vec2(-RISING.y, RISING.x)) * dot(p, vec2(-falling.y, falling.x)) > 0.0;
  float underprint = vertical ? net(p, px, w * 1.1) * 0.8 : waves(p, px, w * 0.9) * 0.6;
  float latent = latentWatermark(p, px, w, uLight);
  float clearMask = smoothstep(gap - px, gap + px, min(sdFalling, sdRising));
  float tint = max(underprint, latent * mix(0.32, 0.42, uTheme)) * clearMask;

  float fibre = paperFiber(p);
  float paperRake = 0.985 + 0.03 * max(dot(normalize(vec3(-p * 0.42, 1.0)), uLight), 0.0);
  vec3 paper = mix(vec3(0.93, 0.948, 0.955), vec3(0.035, 0.06, 0.115), uTheme)
    * (0.99 + 0.02 * fibre)
    * paperRake;

  vec3 blue = mix(vec3(0.09, 0.14, 0.38), vec3(0.82, 0.87, 0.96), uTheme);
  vec3 teal = mix(vec3(0.1, 0.52, 0.58), vec3(0.24, 0.6, 0.64), uTheme);

  // Subtle Optically Variable Ink (OVI) iridescent sheen across cord crests
  vec3 oviTint = mix(vec3(0.16, 0.56, 0.64), vec3(0.56, 0.88, 0.95), uTheme);
  vec3 cordInk = mix(blue, oviTint, spec * 0.46);

  vec3 day = paper * mix(vec3(1.0), teal, tint * 0.75) * mix(vec3(1.0), cordInk, lines);
  vec3 night = mix(mix(paper, teal, tint * 0.65), cordInk, lines * 0.92);
  fragColor = vec4(mix(day, night, uTheme), 1.0);
}
`;
