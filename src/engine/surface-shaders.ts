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
 * engraved as helical lines whose weight models its form, the falling cord
 * laid over the rising one. They divide the page into four fields: a guilloché
 * net above and below, fine waves to either side, printed in a second, paler ink.
 * Over time the cords turn on their axes and the underprint drifts; at uTime = 0
 * it is the still print.
 */
export const SURFACE_FRAG = /* glsl */ `#version 300 es
precision highp float;

out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTheme;     // 0 = paper, 1 = night
uniform float uLineWidth; // engraved line width, in drawing-buffer pixels
uniform float uDensity;   // scales the underprint with the viewport so lines stay fine
uniform float uTime;      // seconds; zero draws the still print

const float PI = 3.14159265;

// Lengths are in units of the viewport's short side.
const vec2 RISING = vec2(0.5812, 0.8137);
const float HALF_WIDTH = 0.072;
const float TWIST = 9.0;     // radians of helix per unit of length
const float LINES = 48.0;    // helical lines per cord
const float GAP_PX = 4.0;    // paper left around the upper cord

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

// A cord seen side-on, engraved as helical lines. The near lines swell where the
// cord turns away from a light at the upper left, the way an engraver models
// form; the far lines show through, finer and fainter. Turning the cord by spin
// radians carries its lines along it, as a rope's strands travel when it turns.
float cord(vec2 p, vec2 dir, float spin, float px, float w) {
  vec2 across = vec2(-dir.y, dir.x);
  float u = dot(p, dir);
  float v = dot(p, across);
  float inside = 1.0 - smoothstep(-0.5, 0.5, (abs(v) - HALF_WIDTH) / px);
  if (inside <= 0.0) return 0.0;

  float s = clamp(v / HALF_WIDTH, -0.9995, 0.9995);
  float c = sqrt(1.0 - s * s);
  float a = asin(s);
  float spacing = 2.0 * PI / LINES;
  float gpx = sqrt(TWIST * TWIST + 1.0 / (HALF_WIDTH * HALF_WIDTH * c * c)) / spacing * px;

  float lit = max(dot(vec3(across * s, c), normalize(vec3(-0.55, 0.6, 0.6))), 0.0);
  float near = engrave((a - TWIST * u - spin) / spacing, gpx, w * mix(2.2, 0.45, lit));
  float far = engrave((PI - a - TWIST * u - spin) / spacing, gpx, w * 0.6) * 0.6 * (1.0 - 0.6 * lit);
  float edge = 1.0 - smoothstep(-0.5, 0.5, (HALF_WIDTH - abs(v)) / px - 1.0);
  return max(max(near, far), edge) * inside;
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
  float turn = uTime * 0.045;
  return max(rings(p, r, th, 1.0, turn, pitch, px, w),
             rings(p, r, th, -1.0, -turn, pitch, px, w));
}

// Fine vertical waves, travelling slowly upward.
float waves(vec2 p, float px, float w) {
  float k = 210.0 * uDensity;
  float ph = p.y * 11.0 + sin(p.x * 4.0) * 2.0 - uTime * 0.06;
  float f = (p.x + 0.016 * sin(ph)) * k;
  return engrave(f, length(vec2(1.0, 0.176 * cos(ph))) * k * px, w);
}

void main() {
  float px = 1.0 / min(uResolution.x, uResolution.y);
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) * px;
  float w = uLineWidth;

  vec2 falling = vec2(RISING.x, -RISING.y);
  float sdFalling = abs(dot(p, vec2(-falling.y, falling.x))) - HALF_WIDTH;
  float sdRising = abs(dot(p, vec2(-RISING.y, RISING.x))) - HALF_WIDTH;
  float gap = GAP_PX * px;

  // The cords turn slowly and at different rates, so they never fall into step.
  float lines = max(cord(p, falling, uTime * 0.025, px, w),
                    cord(p, RISING, -uTime * 0.019, px, w) * smoothstep(gap - px, gap + px, sdFalling));

  // Above and below the crossing take the net; either side takes the waves.
  bool vertical = dot(p, vec2(-RISING.y, RISING.x)) * dot(p, vec2(-falling.y, falling.x)) > 0.0;
  float tint = vertical ? net(p, px, w * 1.1) * 0.8 : waves(p, px, w * 0.9) * 0.6;
  tint *= smoothstep(gap - px, gap + px, min(sdFalling, sdRising));

  float fibre = noise(gl_FragCoord.xy * 0.35) * 0.5 + noise(gl_FragCoord.xy * 0.06) * 0.5;
  vec3 paper = mix(vec3(0.93, 0.948, 0.955), vec3(0.035, 0.06, 0.115), uTheme) * (0.99 + 0.02 * fibre);
  vec3 blue = mix(vec3(0.09, 0.14, 0.38), vec3(0.82, 0.87, 0.96), uTheme);
  vec3 teal = mix(vec3(0.1, 0.52, 0.58), vec3(0.24, 0.6, 0.64), uTheme);

  // Ink darkens paper by day; at night the inks sit on dark stock.
  vec3 day = paper * mix(vec3(1.0), teal, tint * 0.75) * mix(vec3(1.0), blue, lines);
  vec3 night = mix(mix(paper, teal, tint * 0.65), blue, lines * 0.92);
  fragColor = vec4(mix(day, night, uTheme), 1.0);
}
`;
