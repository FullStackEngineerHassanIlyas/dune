// Terrain shading injected into MeshStandardMaterial so PBR lighting and shadows still apply
// (spec §5.2): sand with wind ripples, lit dune crests, cracked rock, banded mountains, speckled
// spice that follows the live spice texture, concrete slabs with seams, decals and soft shroud.
const HEAD = /* glsl */ `
uniform sampler2D uSpice;
uniform sampler2D uConcrete;
uniform sampler2D uShroud;
uniform sampler2D uDecals;
uniform sampler2D uRockTex;
uniform vec2 uMapSize;
uniform float uTime;
uniform vec2 uApron;   // the apron's albedo and brightness against the map's: darker in a game, the same in the menu's battle
varying vec3 vTerrain;
varying vec3 vWorldPos;

float tHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float tNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float tFbm(vec2 p) { return 0.5 * tNoise(p) + 0.25 * tNoise(p * 2.03 + 7.1) + 0.125 * tNoise(p * 4.07 + 3.3); }
// Long wind-scoured streaks broken by patches of fine, asymmetric ripples. Fade out
// wavelengths smaller than a few pixels when zooming out or looking toward the horizon.
vec3 terrainAlbedo(vec2 p, inout float rough, out float slope) {
  vec2 wind = vec2(dot(p, vec2(0.84, 0.54)), dot(p, vec2(-0.54, 0.84)));
  float drift = tFbm(wind * vec2(0.46, 0.17));
  float gust = tNoise(wind * vec2(1.5, 1.1));
  float phase = wind.x * 27.0 + drift * 19.0 + 5.5 * gust;
  float bands = (1.0 - smoothstep(0.85, 2.7, fwidth(phase))) * smoothstep(0.18, 0.82, gust);
  float wave = cos(phase);
  slope = bands * (wave + 0.36 * (2.0 * wave * wave - 1.0));
  vec3 sand = mix(vec3(0.76, 0.52, 0.29), vec3(0.96, 0.80, 0.54), smoothstep(0.04, 0.88, drift));
  sand *= 0.94 + 0.12 * tNoise(p * 12.0) + 0.02 * slope;
  sand *= 1.0 + 0.15 * vTerrain.z * clamp(vWorldPos.y * 3.0, 0.0, 1.0);
  slope *= (1.0 - vTerrain.x) * (1.0 - vTerrain.y);
  vec3 rock = mix(vec3(0.45, 0.37, 0.28), vec3(0.62, 0.52, 0.40), tFbm(p * 0.7));
  rock *= 0.9 + 0.16 * tFbm(p * 1.6 + 3.0);
  // grain, pebbles, craters and cracks; a second rotated sample hides the texture repeat
  vec2 fault = p + vec2(drift, tNoise(p * 0.32)) * 0.48;
  rock *= texture2D(uRockTex, fault * 0.29).r * texture2D(uRockTex, vec2(p.y, -p.x) * 0.113 + 0.31).r * 3.3;
  rock *= vec3(0.96, 0.98, 1.05);
  vec3 mtn = mix(vec3(0.27, 0.21, 0.17), vec3(0.45, 0.35, 0.27), tFbm(p * vec2(0.6, 2.4)));
  mtn *= 0.93 + 0.07 * sin(vWorldPos.y * 9.0 + tFbm(p * 0.7) * 5.0);
  mtn *= texture2D(uRockTex, p * 0.45 + 0.37).r * 1.8;
  vec3 col = mix(sand, rock, vTerrain.x);
  col = mix(col, mtn, vTerrain.y);
  rough = mix(0.97, 0.88, vTerrain.x);
#ifndef APRON
  vec2 uv = p / uMapSize;
  float s = texture2D(uSpice, uv).r;
  float edge = s + (tFbm(p * 1.7) - 0.5) * 0.3;
  float spiceAmt = smoothstep(0.18, 0.34, edge) * (1.0 - vTerrain.x);
  slope *= 1.0 - 0.6 * spiceAmt;
  vec3 spice = mix(vec3(0.80, 0.43, 0.22), vec3(0.64, 0.26, 0.12), smoothstep(0.55, 0.95, s));
  spice *= 0.9 + 0.2 * tNoise(p * 9.0);
  spice = mix(spice, vec3(0.95, 0.66, 0.42), step(0.88, tNoise(p * 16.0)) * 0.55);
  col = mix(col, spice, spiceAmt);
  float concrete = texture2D(uConcrete, (floor(p) + 0.5) / uMapSize).r;
  if (concrete > 0.5) {   // Genesis slabs: dark olive plates, bevel lit on the north-west, shaded on the south-east
    vec2 f = fract(p);
    float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
    float rim = 1.0 - smoothstep(0.035, 0.075, edge);
    float seam = 1.0 - smoothstep(0.0, 0.018, edge);
    float lit = step(min(f.x, f.y), min(1.0 - f.x, 1.0 - f.y));
    vec3 plate = vec3(0.34, 0.35, 0.21) * (0.9 + 0.14 * tNoise(p * 6.0));
    vec3 bevel = mix(vec3(0.22, 0.22, 0.13), vec3(0.60, 0.60, 0.46), lit);
    col = mix(mix(plate, bevel, rim), vec3(0.12, 0.12, 0.07), seam);
    rough = 0.8;
    slope = 0.0;
  }
#endif
  col = pow(col, vec3(2.2));   // the colours above are authored in sRGB; lighting works in linear
#ifndef APRON
  col *= pow(texture2D(uDecals, p / uMapSize).rgb, vec3(2.2));   // the marks are sRGB bytes (decals.js)
#else
  col *= uApron.x;
#endif
  return col;
}

vec3 perturbTerrainNormal(vec3 n, vec2 p, float slope) {
  float e = 0.02;
  vec3 d = -vec3(0.84, 0.0, 0.54) * (0.13 * slope);
  float r = vTerrain.x * 0.05;
  float bx = tNoise((p + vec2(e, 0.0)) * 3.0) - tNoise((p - vec2(e, 0.0)) * 3.0);
  float bz = tNoise((p + vec2(0.0, e)) * 3.0) - tNoise((p - vec2(0.0, e)) * 3.0);
  d += vec3(-bx, 0.0, -bz) / (2.0 * e) * r;
  return normalize(n + mat3(viewMatrix) * d);
}

float terrainShroud(vec2 p) {
  float n = (tNoise(p * 2.5) - 0.5) * 0.25;
#ifdef APRON
  // Off the map the apron takes the shroud of the nearest edge tiles. Taken as it is, the line between an
  // explored and an unexplored edge tile would run on to the horizon as a hard black curtain, so the
  // farther out a point lies, the wider the stretch of edge it averages.
  vec2 edge = clamp(p, vec2(0.0), uMapSize);
  float r = length(p - edge) * 0.55;
  float e = 0.0;
  for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) e += texture2D(uShroud, clamp((edge + vec2(i, j) * r * 0.5) / uMapSize, 0.0, 1.0)).r;
  return smoothstep(0.2, 0.8, e / 25.0 + n) * uApron.y;
#else
  vec2 sh = texture2D(uShroud, clamp(p / uMapSize, 0.0, 1.0)).rg;
  float explored = smoothstep(0.2, 0.8, sh.r + n);
  float visible = smoothstep(0.2, 0.8, sh.g + n);
  return explored * mix(0.62, 1.0, visible);
#endif
}
`;

export function injectTerrainShader(material, uniforms, { apron = false } = {}) {
  if (apron) material.defines = { ...(material.defines ?? {}), APRON: 1 };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aTerrain;\nvarying vec3 vTerrain;\nvarying vec3 vWorldPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTerrain = aTerrain;\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <map_fragment>', 'float tRough = 0.95;\nfloat tSlope;\ndiffuseColor.rgb = terrainAlbedo(vWorldPos.xz, tRough, tSlope);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = perturbTerrainNormal(normal, vWorldPos.xz, tSlope);')
      .replace('#include <dithering_fragment>', 'gl_FragColor.rgb *= terrainShroud(vWorldPos.xz);\n#include <dithering_fragment>');
  };
  material.customProgramCacheKey = () => (apron ? 'terrain-apron' : 'terrain');
  return material;
}
