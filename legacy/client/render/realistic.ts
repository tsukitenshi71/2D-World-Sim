// Realistic GPU terrain renderer. The world is uploaded as four small data
// textures (one texel per tile, linearly filtered) and a fragment shader turns
// them into a continuous, lit landscape: blended biomes with organic borders,
// relief lighting with rock on steep slopes, individual tree crowns with
// shadows and seasonal colour, animated water with depth colour, sun glints
// and shore foam, ice and snow, glowing lava, drifting clouds and their
// shadows, and a moving sun for day/night.
import { BufferImageSource, Mesh, MeshGeometry, Shader, type TextureSource } from 'pixi.js';
import type { ContentRegistry } from '../../../shared/content/registry.ts';
import { CHUNK, type WorldGrid } from '../../../shared/world.ts';
import { TILE_PX } from './tileArt.ts';

const VERT = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vWorld;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vWorld = aPosition / ${TILE_PX.toFixed(1)};
}
`;

const FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vWorld;
out vec4 finalColor;
uniform sampler2D uHeight; // r height, g water, b fresh water, a base temperature
uniform sampler2D uAlbedo; // rgb albedo, a vegetation
uniform sampler2D uMat;    // r canopy, g rock, b sand, a wetland
uniform sampler2D uKind;   // r conifer, g tropical, b lava, a open woodland
uniform vec2 uSize;
uniform float uTime;
uniform float uDay;
uniform float uSwing;
uniform float uSeason;
uniform float uSeed;
uniform float uCloud;
uniform float uZoom;
uniform float uQuality;

float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p, int oct) {
  float a = 0.5; float s = 0.0; float n = 0.0;
  for (int i = 0; i < 6; i++) { if (i >= oct) break; s += a * vnoise(p); n += a; p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s / n;
}
// Eroded ridges: each octave is weighted by the previous one so detail gathers on ridgelines.
float eroded(vec2 p) {
  vec2 q = p + vec2(fbm(p * 0.7, 2), fbm(p * 0.7 + 5.2, 2)) * 1.6;
  float s = 0.0; float w = 1.0; float a = 0.55; float n = 0.0;
  for (int i = 0; i < 5; i++) {
    float v = 1.0 - abs(vnoise(q) * 2.0 - 1.0);
    v = v * v;
    s += v * a * w; n += a;
    w = clamp(v * 1.6, 0.0, 1.0);
    q = q * 2.1 + vec2(1.7, 9.2); a *= 0.5;
  }
  return s / n;
}
float ridged(vec2 p, int oct) {
  float a = 0.5; float s = 0.0; float n = 0.0;
  for (int i = 0; i < 5; i++) { if (i >= oct) break; float v = 1.0 - abs(vnoise(p) * 2.0 - 1.0); s += a * v * v; n += a; p = p * 2.07 + vec2(3.1, 7.7); a *= 0.5; }
  return s / n;
}

vec2 toUV(vec2 p) { return p / uSize; }
float outside(vec2 p) {
  vec2 uv = toUV(p);
  float o = max(max(-uv.x, uv.x - 1.0), max(-uv.y, uv.y - 1.0));
  return clamp(o * uSize.x / 10.0, 0.0, 1.0);
}
vec4 sH(vec2 p) {
  vec4 v = texture(uHeight, toUV(p));
  float o = outside(p);
  return mix(v, vec4(0.18, 1.0, 0.0, v.a), o);
}
float hgt(vec2 p) { return sH(p).r * 255.0; }

const float SEA = 100.0;

void main() {
  vec2 p = vWorld;
  float px = max(length(dFdx(p)), length(dFdy(p))); // tiles per screen pixel
  float t = uTime;
  float seed = uSeed;
  bool hq = uQuality > 0.5;

  // ---------------------------------------------------------------- sun
  float ang = (uDay - 0.25) * 6.2831853;
  float elev = sin(ang);
  float daylight = smoothstep(-0.12, 0.22, elev);
  vec3 sunDir = normalize(vec3(-cos(ang) * 0.85, -0.45, max(elev, 0.0) * 1.1 + 0.18));
  float golden = (1.0 - smoothstep(0.05, 0.45, elev)) * daylight;
  vec3 sunCol = mix(vec3(1.05, 1.0, 0.94), vec3(1.25, 0.78, 0.48), golden) * daylight;
  vec3 ambient = mix(vec3(0.10, 0.13, 0.24), vec3(0.42, 0.46, 0.55), daylight);

  // --------------------------------------------------------- sampling
  vec2 warp = vec2(fbm(p * 0.11 + seed, 3), fbm(p * 0.11 + seed + 31.7, 3)) - 0.5;
  vec2 pw = p + warp * 2.2;
  vec2 pwW = p + warp * 1.0;
  vec4 H = sH(pwW);
  float water = H.g;
  float h = H.r * 255.0;
  vec4 A = texture(uAlbedo, toUV(pw));
  vec4 Mt = texture(uMat, toUV(pw));
  vec4 K = texture(uKind, toUV(pw));
  float oo = outside(p);
  A = mix(A, vec4(0.35, 0.33, 0.28, 0.0), oo);
  Mt = mix(Mt, vec4(0.0), oo);
  K = mix(K, vec4(0.0), oo);
  float landH = max(0.0, h - SEA) / 155.0;
  float effT = H.a - landH * 0.55 + uSwing * 0.12;

  // relief: smooth macro gradient + rock / ground detail
  float e = 1.0;
  float dhx = (hgt(p + vec2(e, 0.0)) - hgt(p - vec2(e, 0.0))) * 0.5;
  float dhy = (hgt(p + vec2(0.0, e)) - hgt(p - vec2(0.0, e))) * 0.5;
  float slope = length(vec2(dhx, dhy)) * 0.1;
  float rockiness = clamp(max(Mt.g, smoothstep(0.9, 1.9, slope)) , 0.0, 1.0) * (1.0 - step(0.5, water));
  if (hq && px < 1.5) {
    float de = 0.2;
    float amp = 1.0 + rockiness * 34.0 + landH * 10.0;
    float f0 = eroded(p * 0.16 + seed);
    float fx = eroded((p + vec2(de, 0.0)) * 0.16 + seed);
    float fy = eroded((p + vec2(0.0, de)) * 0.16 + seed);
    float mix0 = smoothstep(1.5, 0.4, px);
    dhx += (fx - f0) / de * amp * mix0;
    dhy += (fy - f0) / de * amp * mix0;
  }
  vec3 N = normalize(vec3(-dhx * 0.085, -dhy * 0.085, 1.0));

  // ------------------------------------------------------------- land
  vec3 col;
  float isWater = smoothstep(0.46, 0.54, water);
  vec3 albedo = A.rgb;
  float veg = A.a;
  // broad natural variation
  albedo *= 0.84 + 0.32 * fbm(p * 0.3 + seed * 2.0, 4);
  float grassy = clamp(1.0 - Mt.b - rockiness - Mt.r * 0.7, 0.0, 1.0);
  // fine ground texture (fades with distance)
  float fineMix = smoothstep(0.6, 0.1, px);
  albedo *= 1.0 + (fbm(p * 3.1, 3) - 0.5) * 0.25 * fineMix;
  // seasons on grassland
  float winter = smoothstep(0.2, 0.9, -uSwing);
  float autumnG = uSeason > 1.5 && uSeason < 2.5 ? 1.0 : 0.0;
  vec3 dormant = vec3(0.50, 0.47, 0.34) * (albedo.r + albedo.g + albedo.b) / 1.2;
  albedo = mix(albedo, dormant, grassy * (winter * 0.55 + autumnG * 0.25));
  // sand ripples
  float rip = sin(p.x * 2.6 + p.y * 1.1 + fbm(p * 0.6, 3) * 9.0) * 0.5 + 0.5;
  albedo = mix(albedo, albedo * (0.92 + rip * 0.12), Mt.b * fineMix);
  // rock with strata
  float strata = fbm(vec2(p.x * 0.35, p.y * 1.6) + seed, 4);
  vec3 rockCol = mix(vec3(0.36, 0.33, 0.30), vec3(0.58, 0.54, 0.48), strata);
  albedo = mix(albedo, rockCol, rockiness * 0.85);
  // wetland pools
  float pools = smoothstep(0.58, 0.64, fbm(p * 1.4 + seed, 4)) * Mt.a;
  // snow
  float snowN = (fbm(p * 0.9 + 3.0, 3) - 0.5) * 0.07;
  float snow = smoothstep(0.17, 0.125, effT + snowN) * (1.0 - smoothstep(1.4, 2.6, slope) * 0.7) * (1.0 - K.b);
  // wet shoreline
  float wetBand = smoothstep(0.30, 0.48, water) * (1.0 - isWater);
  albedo *= 1.0 - wetBand * 0.28;

  // --------------------------------------------------------- tree crowns
  float canopy = clamp(Mt.r * (0.35 + veg * 0.75), 0.0, 1.0);
  float open = K.a * veg * 0.35;
  float density = max(canopy, open);
  float conifer = K.r;
  float tropical = K.g;
  // Discrete spacing per forest type: a smoothly varying cell size would shear the grid into stripes.
  float cs = tropical > 0.5 ? 0.62 : conifer > 0.5 ? 0.36 : (K.a > 0.5 && canopy < 0.3) ? 0.68 : 0.5;
  vec3 crownCol = vec3(0.0);
  float crown = 0.0;
  float treeShadow = 0.0;
  vec3 avgCanopy = mix(mix(vec3(0.13, 0.25, 0.09), vec3(0.08, 0.17, 0.10), conifer), vec3(0.07, 0.22, 0.07), tropical);
  float autumn = (uSeason > 1.5 && uSeason < 2.5) ? 1.0 : 0.0;
  float bare = winter * (1.0 - conifer) * (1.0 - tropical);
  if (density > 0.02 && isWater < 0.5) {
    float farFade = smoothstep(cs * 0.22, cs * 0.75, px);
    if (farFade < 0.999) {
      vec2 q = p / cs;
      vec2 iq = floor(q);
      vec2 fq = fract(q);
      float best = 9.0;
      float bestShadow = 9.0;
      vec2 bestO = vec2(0.0);
      vec2 bestId = vec2(0.0);
      vec2 sOff = -sunDir.xy * 0.45;
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          vec2 id = iq + vec2(float(i), float(j));
          vec2 rnd = hash22(id + seed);
          vec2 c = vec2(float(i), float(j)) + 0.12 + rnd * 0.76;
          float r = 0.42 + 0.3 * hash12(id * 1.7 + seed);
          float dens = density;
          if (hq) {
            vec2 cw = (id + c - vec2(float(i), float(j))) * cs;
            vec4 m2 = texture(uMat, toUV(cw + warp * 2.2));
            vec4 k2 = texture(uKind, toUV(cw + warp * 2.2));
            float v2 = texture(uAlbedo, toUV(cw + warp * 2.2)).a;
            dens = max(clamp(m2.r * (0.35 + v2 * 0.75), 0.0, 1.0), k2.a * v2 * 0.35);
            if (texture(uHeight, toUV(cw + warp * 1.0)).g > 0.45) dens = 0.0;
          }
          if (hash12(id * 3.1 + seed + 7.0) > dens) continue;
          vec2 d = fq - c;
          float dist = length(d) / r;
          if (dist < best) { best = dist; bestO = d / r; bestId = id; }
          float ds = length(d - sOff * r) / r;
          bestShadow = min(bestShadow, ds);
        }
      }
      treeShadow = (1.0 - smoothstep(0.75, 1.15, bestShadow)) * (1.0 - farFade);
      if (best < 1.0) {
        float th = hash12(bestId * 5.3 + seed);
        // leafy lumps on the crown surface
        float leaf = vnoise(p * 9.0 + bestId * 3.0) - 0.5;
        float edge = best + leaf * 0.25;
        if (edge < 1.0) {
          float nz = sqrt(max(0.0, 1.0 - best * best));
          vec3 cn = normalize(vec3(bestO * (conifer > 0.5 ? 1.4 : 0.9) + leaf * 0.6, nz * 0.9 + 0.1));
          vec3 leafCol = mix(vec3(0.16, 0.30, 0.10), vec3(0.22, 0.36, 0.12), th);
          leafCol = mix(leafCol, mix(vec3(0.07, 0.19, 0.11), vec3(0.10, 0.24, 0.14), th), conifer);
          leafCol = mix(leafCol, mix(vec3(0.07, 0.25, 0.07), vec3(0.14, 0.34, 0.08), th), tropical);
          leafCol = mix(leafCol, vec3(0.27, 0.36, 0.12), K.a * (1.0 - canopy) * 0.55);
          vec3 fall = th < 0.33 ? vec3(0.62, 0.20, 0.07) : th < 0.7 ? vec3(0.76, 0.42, 0.10) : vec3(0.70, 0.58, 0.16);
          leafCol = mix(leafCol, fall, autumn * (1.0 - conifer) * (1.0 - tropical) * 0.9);
          if (uSeason < 0.5 && th > 0.975 && conifer < 0.5 && canopy > 0.4) leafCol = mix(leafCol, vec3(0.86, 0.66, 0.72), 0.75);
          float isBare = step(0.5, bare) * step(th, 0.92);
          vec3 lit = leafCol * (ambient * 1.1 + sunCol * max(dot(cn, sunDir), 0.0) * 1.25);
          float crownSnow = snow * smoothstep(0.1, 0.5, dot(cn, normalize(vec3(-0.3, -0.5, 0.8))));
          lit = mix(lit, vec3(0.92, 0.95, 1.0) * (ambient + sunCol * 0.95), crownSnow);
          float alpha = smoothstep(1.0, 0.85, edge);
          if (isBare > 0.5) {
            // leafless crown: radial twigs over a faint grey-brown haze
            float a = atan(bestO.y, bestO.x);
            float twig = smoothstep(0.82, 0.97, abs(sin(a * 6.0 + th * 6.28 + best * 4.0)));
            float core = smoothstep(0.22, 0.0, best);
            lit = vec3(0.24, 0.19, 0.15) * (ambient + sunCol * 0.75);
            lit = mix(lit, vec3(0.9, 0.93, 0.97) * (ambient + sunCol * 0.9), snow * 0.5);
            alpha *= clamp(0.22 + twig * 0.55 * (1.0 - best) + core * 0.7, 0.0, 1.0);
          }
          crownCol = lit;
          crown = alpha;
        }
      }
    }
    // far away: forests become a soft canopy texture
    float canopyTex = 0.85 + 0.3 * fbm(p * 1.2 + seed, 3);
    vec3 farCol = avgCanopy * canopyTex;
    farCol = mix(farCol, vec3(0.45, 0.22, 0.07), autumn * (1.0 - conifer) * (1.0 - tropical) * 0.6);
    farCol = mix(farCol, vec3(0.20, 0.16, 0.12), bare * 0.7);
    farCol = mix(farCol, vec3(0.85, 0.88, 0.92), snow * 0.6);
    float farF = smoothstep(cs * 0.22, cs * 0.75, px);
    albedo = mix(albedo, farCol, density * farF * 0.9);
  }

  // ---------------------------------------------------------- lighting
  albedo = mix(albedo, vec3(0.93, 0.95, 0.99), snow);
  float diff = max(dot(N, sunDir), 0.0);
  vec3 land = albedo * (ambient * 0.95 + sunCol * diff * 1.0);
  land *= 1.0 - treeShadow * mix(0.45, 0.22, snow) * daylight * (1.0 - bare * 0.6);
  land = mix(land, vec3(0.10, 0.22, 0.24) * (ambient + sunCol * 0.8), pools * (1.0 - snow));
  land = mix(land, crownCol, crown);
  // lava glows at all hours
  float lavaLines = smoothstep(0.92, 0.985, ridged(p * 0.9 + seed, 3)) * K.b * step(isWater, 0.5);
  vec3 lavaGlow = vec3(1.6, 0.45, 0.08) * lavaLines * (0.8 + 0.2 * sin(t * 2.0 + p.x));
  land = mix(land, vec3(0.08, 0.06, 0.06) * (ambient + sunCol * diff), K.b * 0.6) + lavaGlow;

  // ------------------------------------------------------------- water
  vec3 wcol = vec3(0.0);
  if (isWater > 0.0) {
    float fresh = H.b;
    float depth = fresh > 0.5 ? clamp((water - 0.5) * 1.1, 0.0, 0.5) : clamp((SEA - h) / 42.0, 0.0, 1.0);
    depth = clamp(depth + (fbm(p * 0.4, 3) - 0.5) * 0.08, 0.0, 1.0);
    vec3 shallow = mix(vec3(0.16, 0.56, 0.58), vec3(0.20, 0.45, 0.42), fresh);
    vec3 midC = vec3(0.04, 0.30, 0.46);
    vec3 deep = vec3(0.012, 0.10, 0.24);
    vec3 base = depth < 0.2 ? mix(shallow, midC, depth / 0.2) : mix(midC, deep, smoothstep(0.2, 0.8, depth));
    vec3 bottom = vec3(0.70, 0.62, 0.44);
    base = mix(bottom * 0.75, base, smoothstep(0.0, 0.12, depth) * 0.75 + 0.25);
    // animated waves
    float wa = (hq ? 0.3 : 0.2) * smoothstep(0.5, 0.08, px);
    vec2 w1 = vec2(t * 0.06, t * 0.035);
    vec2 w2 = vec2(-t * 0.045, t * 0.07);
    float wd = 0.08;
    float hf = 0.5 * smoothstep(0.3, 0.06, px);
    int wo = px < 0.12 ? 3 : 2;
    float wh0 = fbm(p * 1.1 + w1, wo) + hf * vnoise(p * 3.3 + w2);
    float whx = fbm((p + vec2(wd, 0.0)) * 1.1 + w1, wo) + hf * vnoise((p + vec2(wd, 0.0)) * 3.3 + w2);
    float why = fbm((p + vec2(0.0, wd)) * 1.1 + w1, wo) + hf * vnoise((p + vec2(0.0, wd)) * 3.3 + w2);
    vec3 Nw = normalize(vec3(-(whx - wh0) / wd * wa, -(why - wh0) / wd * wa, 1.0));
    float wdiff = max(dot(Nw, sunDir), 0.0);
    vec3 refl = reflect(-sunDir, Nw);
    vec3 view = vec3(0.0, 0.0, 1.0);
    float spec = pow(max(dot(refl, normalize(view + vec3(0.35, 0.2, 0.0))), 0.0), 40.0) * 0.35;
    vec3 sky = mix(vec3(0.05, 0.07, 0.14), vec3(0.55, 0.68, 0.85), daylight);
    wcol = base * (ambient * 1.1 + sunCol * (0.55 + 0.45 * wdiff)) + sky * clamp((1.0 - Nw.z) * 3.0, 0.0, 0.12);
    wcol += sunCol * spec * daylight * (0.4 + depth) * smoothstep(0.22, 0.04, px);
    // shore foam, breaking in bands
    float shore = 1.0 - smoothstep(0.5, 0.72, water);
    float bands = 0.5 + 0.5 * sin(water * 60.0 - t * 1.6 + vnoise(p * 2.0) * 6.0);
    float foam = shore * smoothstep(0.35, 0.8, bands * vnoise(p * 4.0 + t * 0.2) * 1.6) * (1.0 - fresh * 0.6);
    foam = max(foam, smoothstep(0.56, 0.5, water) * 0.85);
    wcol = mix(wcol, vec3(0.92, 0.96, 0.98) * (ambient + sunCol * 0.9), clamp(foam, 0.0, 1.0));
    // ice
    float frozen = fresh > 0.5 ? smoothstep(0.13, 0.10, effT) : smoothstep(0.035, 0.015, effT);
    if (frozen > 0.0) {
      float cracks = smoothstep(0.96, 0.99, ridged(p * 1.7, 3));
      vec3 ice = mix(vec3(0.78, 0.88, 0.94), vec3(0.94, 0.97, 1.0), fbm(p * 2.0, 3)) - cracks * 0.25;
      wcol = mix(wcol, ice * (ambient + sunCol * 0.95), frozen);
    }
  }
  col = mix(land, wcol, isWater);

  // ------------------------------------------------------------- clouds
  vec2 wind = vec2(t * 0.35, t * 0.12);
  float cov = mix(0.72, 0.5, uCloud);
  float cl = fbm((p + wind) * 0.03 + seed, 5);
  float cloud = smoothstep(cov, cov + 0.22, cl);
  float shadowCl = smoothstep(cov, cov + 0.22, fbm((p + wind + sunDir.xy * 18.0) * 0.03 + seed, 5));
  col *= 1.0 - shadowCl * 0.38 * daylight;
  float cloudVis = smoothstep(9.0, 2.0, uZoom);
  vec3 cloudCol = mix(vec3(0.78, 0.82, 0.88), vec3(1.0), cl) * (ambient * 1.3 + sunCol * 0.85);
  col = mix(col, cloudCol, cloud * cloudVis * 0.88);
  // atmospheric haze when zoomed far out
  col = mix(col, vec3(0.56, 0.66, 0.80) * (ambient + sunCol * 0.7), (1.0 - smoothstep(0.4, 2.5, uZoom)) * 0.07);

  // tone map
  col = col / (1.0 + col * 0.12);
  col = pow(max(col, 0.0), vec3(0.92));
  finalColor = vec4(col, 1.0);
}
`;

// ------------------------------------------------------------ CPU side
type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

interface BiomeMat {
  albedo: RGB;
  canopy: number;
  rock: number;
  sand: number;
  wet: number;
  conifer: number;
  tropical: number;
  lava: number;
  open: number;
  water: boolean;
  fresh: boolean;
}

/** Map a biome's tile style + tags to realistic surface materials. Content packs can set `albedo`. */
function materials(reg: ContentRegistry): BiomeMat[] {
  return reg.biomes.map((b) => {
    const s = b.style;
    const albedo = hex((b as { albedo?: string }).albedo ?? b.color);
    return {
      albedo,
      canopy: s === 'forest' || s === 'jungle' || s === 'conifer' ? 1 : s === 'swamp' ? 0.35 : s === 'grass' ? 0.07 : s === 'rock' ? 0.12 : 0,
      rock: s === 'rock' ? 0.85 : s === 'lava' ? 0.7 : s === 'snow' ? 0.25 : 0,
      sand: s === 'dunes' || s === 'sand' || s === 'beach' ? 1 : s === 'savanna' ? 0.15 : 0,
      wet: s === 'swamp' ? 1 : 0,
      conifer: s === 'conifer' || s === 'rock' || s === 'tundra' ? 1 : 0,
      tropical: s === 'jungle' ? 1 : 0,
      lava: s === 'lava' ? 1 : 0,
      open: s === 'savanna' ? 1 : 0,
      water: b.kind === 'water',
      fresh: b.tags.includes('fresh'),
    };
  });
}

export class RealisticTerrain {
  readonly mesh: Mesh<MeshGeometry, Shader>;
  private sources: BufferImageSource[];
  private data: Uint8Array[];
  private mats: BiomeMat[];
  private grid: WorldGrid;
  private dirty = false;
  private lastUpload = 0;
  readonly uniforms: Record<string, unknown>;

  constructor(grid: WorldGrid, reg: ContentRegistry, seed: number, mobile: boolean) {
    this.grid = grid;
    this.mats = materials(reg);
    const n = grid.width * grid.height;
    this.data = [0, 1, 2, 3].map(() => new Uint8Array(n * 4));
    this.writeRegion(0, 0, grid.width, grid.height);
    this.sources = this.data.map(
      (d) => new BufferImageSource({ resource: d, width: grid.width, height: grid.height, scaleMode: 'linear', addressMode: 'clamp-to-edge', alphaMode: 'no-premultiply-alpha' }),
    );
    const pad = Math.max(grid.width, grid.height) * TILE_PX * 0.6;
    const W = grid.width * TILE_PX;
    const H = grid.height * TILE_PX;
    const geometry = new MeshGeometry({
      positions: new Float32Array([-pad, -pad, W + pad, -pad, W + pad, H + pad, -pad, H + pad]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    const shader = Shader.from({
      gl: { vertex: VERT, fragment: FRAG, name: 'realistic-terrain' },
      resources: {
        uHeight: this.sources[0] as TextureSource,
        uAlbedo: this.sources[1] as TextureSource,
        uMat: this.sources[2] as TextureSource,
        uKind: this.sources[3] as TextureSource,
        terrain: {
          uSize: { value: new Float32Array([grid.width, grid.height]), type: 'vec2<f32>' },
          uTime: { value: 0, type: 'f32' },
          uDay: { value: 0.5, type: 'f32' },
          uSwing: { value: 0, type: 'f32' },
          uSeason: { value: 0, type: 'f32' },
          uSeed: { value: (seed % 997) + 0.5, type: 'f32' },
          uCloud: { value: 0.5, type: 'f32' },
          uZoom: { value: 1, type: 'f32' },
          uQuality: { value: mobile ? 0 : 1, type: 'f32' },
        },
      },
    });
    this.uniforms = (shader.resources.terrain as { uniforms: Record<string, unknown> }).uniforms;
    this.mesh = new Mesh({ geometry, shader });
  }

  /** Re-encode tiles of changed chunks; uploads are throttled. */
  updateChunks(chunks: number[]): void {
    const g = this.grid;
    for (const c of chunks) {
      // one-tile margin: the smoothed water mask reads neighbours
      const x0 = Math.max(0, (c % g.chunksX) * CHUNK - 1);
      const y0 = Math.max(0, Math.floor(c / g.chunksX) * CHUNK - 1);
      this.writeRegion(x0, y0, Math.min(g.width - x0, CHUNK + 2), Math.min(g.height - y0, CHUNK + 2));
    }
    this.dirty = true;
  }

  flush(now: number): void {
    if (!this.dirty || now - this.lastUpload < 150) return;
    this.dirty = false;
    this.lastUpload = now;
    for (const s of this.sources) s.update();
  }

  setFrame(u: { time: number; day: number; swing: number; season: number; zoomTilePx: number; cloud: number }): void {
    const U = this.uniforms as Record<string, number>;
    U.uTime = u.time;
    U.uDay = u.day;
    U.uSwing = u.swing;
    U.uSeason = u.season;
    U.uZoom = u.zoomTilePx;
    U.uCloud = u.cloud;
  }

  private writeRegion(x0: number, y0: number, w: number, h: number): void {
    const g = this.grid;
    const L = g.layers;
    const [dH, dA, dM, dK] = this.data as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const i = y * g.width + x;
        const o = i * 4;
        const m = this.mats[L.biome[i]!]!;
        dH[o] = L.height[i]!;
        // Smoothed water mask: rounds coastlines while keeping each tile's own side of the 0.5 threshold.
        let acc = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = Math.min(g.width - 1, Math.max(0, x + dx));
          const ny = Math.min(g.height - 1, Math.max(0, y + dy));
          const wgt = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
          if (this.mats[L.biome[ny * g.width + nx]!]!.water) acc += wgt;
        }
        const blur = acc / 16;
        dH[o + 1] = Math.round((m.water ? Math.max(blur, 0.64) : Math.min(blur, 0.4)) * 255);
        dH[o + 2] = m.water && m.fresh ? 255 : 0;
        dH[o + 3] = L.temperature[i]!;
        const a = m.water ? ([186, 168, 120] as RGB) : m.albedo;
        dA[o] = a[0];
        dA[o + 1] = a[1];
        dA[o + 2] = a[2];
        dA[o + 3] = L.vegetation[i]!;
        dM[o] = m.canopy * 255;
        dM[o + 1] = m.rock * 255;
        dM[o + 2] = m.sand * 255;
        dM[o + 3] = m.wet * 255;
        dK[o] = m.conifer * 255;
        dK[o + 1] = m.tropical * 255;
        dK[o + 2] = m.lava * 255;
        dK[o + 3] = m.open * 255;
      }
    }
  }

  destroy(): void {
    this.mesh.destroy();
    for (const s of this.sources) s.destroy();
  }
}
