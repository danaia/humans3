const shared = /* glsl */ `
  varying vec2 coord;
  uniform vec2 pixel, clipRange, rayScale;
  uniform sampler2D depthMap;
  uniform float phase;
  uniform bool fast;

  float distanceAt(vec2 uv) {
    float d = texture2D(depthMap, uv).r;
    return clipRange.x * clipRange.y / mix(clipRange.y, clipRange.x, d);
  }
  vec3 viewAt(vec2 uv) {
    // Match the ray to the actual depth texel, including at half resolution.
    uv = (floor(uv / pixel) + .5) * pixel;
    return vec3((uv - .5) * rayScale, -1.) * distanceAt(uv);
  }
  float noiseAt(vec2 p) {
    return fract(52.982 * fract(dot(p, vec2(.06711056, .00583715))));
  }
`

// Sample a spiral in view space. The shorter depth difference on each axis
// gives a one-sided normal at silhouettes without an extra geometry pass.
export const occlusion = shared + /* glsl */ `
  vec3 slope(vec2 uv, vec3 p, vec2 axis) {
    vec3 a = viewAt(uv + axis) - p;
    vec3 b = p - viewAt(uv - axis);
    return abs(a.z) < abs(b.z) ? a : b;
  }
  void main() {
    vec2 uv = (floor(coord / pixel) + .5) * pixel;
    vec3 p = viewAt(uv);
    vec3 n = normalize(cross(slope(uv, p, vec2(pixel.x, 0.)), slope(uv, p, vec2(0., pixel.y))));
    float radius = clamp(-p.z * .057, .05, .64);
    float spin = 6.2831853 * (noiseAt(gl_FragCoord.xy) + phase * .375);
    vec2 dir = vec2(cos(spin), sin(spin));
    int count = fast ? 8 : 16;
    float blocked = 0.;
    for (int i = 0; i < 16; i++) {
      if (i >= count) break;
      float t = (float(i) + .5) / float(count);
      vec2 offset = dir * (pixel * 1.5 + t * t * radius / (-p.z * rayScale));
      vec3 delta = viewAt(clamp(uv + offset, pixel * .5, 1. - pixel * .5)) - p;
      float r = max(length(delta), .0001);
      float cosine = (dot(n, delta) + p.z * .00022) / r;
      blocked += max(0., cosine - .08) * max(0., 1. - r * r / (radius * radius));
      dir = mat2(-.73737, .67549, -.67549, -.73737) * dir;
    }
    gl_FragColor = vec4(min(1., blocked * 4. / float(count)), -p.z, 0., 1.);
  }
`

export const resolve = shared + /* glsl */ `
  uniform sampler2D colorMap, ambientMap, historyMap;
  uniform float feedback, shading;
  uniform bool still, trackHead;
  uniform vec3 headCenter;
  uniform mat4 reprojection, headReprojection;

  // Depth-weighted upsampling prevents a dark fringe on the sky and walls.
  float ambient(float z) {
    vec2 acc = vec2(0., .1);
    for (int i = 0; i < 4; i++) {
      vec2 d = vec2(i % 2, i / 2) * 2. - 1.;
      vec2 tap = texture2D(ambientMap, coord + d * pixel).rg;
      float diff = (tap.y - z) / (.012 * z);
      acc += vec2(tap.x, 1.) / (1. + diff * diff);
    }
    return acc.x / acc.y;
  }

  vec3 readColor(vec2 offset) {
    return texture2D(colorMap, coord + offset * pixel).rgb;
  }
  void main() {
    vec3 p = viewAt(coord);
    vec3 light = vec3(1.);
    if (shading > 0.) light -= vec3(.88, .84, .78) * (shading * ambient(-p.z));
    vec3 current = readColor(vec2(0.)) * light;
    // Lens blur is proportional to inverse depth. Store that quantity so
    // filtering across a silhouette or resizing the image preserves coverage.
    float inverseDepth = -1. / p.z;
    vec4 oldClip = reprojection * vec4(p, 1.);
    if (trackHead) {
      // Fade to camera motion at the neck and outer hair. Depth and colour
      // rejection still handle blinking, loose ends and crossing objects.
      vec3 delta = p - headCenter;
      float weight = 1. - smoothstep(.015625, .0361, dot(delta, delta));
      oldClip = mix(oldClip, headReprojection * vec4(p, 1.), weight);
    }
    vec2 uv = .5 + .5 * oldClip.xy / max(.001, oldClip.w);
    if (still && feedback > 0.) {
      vec4 history = textureLod(historyMap, coord, 0.);
      current = mix(current, history.rgb, feedback);
      // Keep thin foreground features in focus even if the final jittered
      // sample landed between two strands of hair.
      inverseDepth = max(inverseDepth, history.a);
    } else if (feedback > 0. && oldClip.w > 0. && all(lessThan(abs(uv - .5), vec2(.5)))) {
      vec4 history = textureLod(historyMap, uv, 0.);
      float error = abs(history.a * oldClip.w - 1.);
      // No per-limb motion vectors. Reject disocclusions and constrain moving
      // features to the current neighbourhood, even on a nearly planar face.
      vec3 l = readColor(vec2(-1., 0.)), r = readColor(vec2(1., 0.));
      vec3 t = readColor(vec2(0., 1.)), b = readColor(vec2(0., -1.));
      vec3 lo = min(current, min(min(l,r), min(t,b)) * light);
      vec3 hi = max(current, max(max(l,r), max(t,b)) * light);
      vec3 slack = .003 + .045 * current;
      vec3 prior = clamp(history.rgb, lo - slack, hi + slack);
      float change = length(prior - current) / (.12 + length(current) + length(prior));
      float trust = (1. - smoothstep(.003, .018, error)) * (1. - .86 * smoothstep(.10, .42, change));
      // If an edge has just moved, use a small spatial filter in place of
      // stale history. Avoid spreading bright pavement into dark clothing.
      vec3 neighbour = .25 * (sqrt(l) + sqrt(r) + sqrt(t) + sqrt(b)) * sqrt(light);
      float edge = smoothstep(.08, .32, length(hi - lo));
      current = mix(current, neighbour * neighbour, .38 * edge * (1. - trust));
      current = mix(current, prior, feedback * trust);
    }
    gl_FragColor = vec4(current, inverseDepth);
  }
`

export const lens = shared + /* glsl */ `
  uniform sampler2D image;
  uniform float focusDistance, aperture, glow, exposure, amount, reconstruction;

  vec3 defocus(vec4 center) {
    // A broad in-focus zone keeps a walking pair or a tilted phone readable.
    float separation = abs(focusDistance * center.a - 1.);
    float blur = max(0., separation - .22) * min(.017, .027 / focusDistance);
    float radius = min(18., blur * aperture / pixel.y);
    if (radius < .5) return center.rgb;
    float level = max(0., log2(radius * .48));
    float angle = 6.2831853 * noiseAt(gl_FragCoord.xy);
    vec2 dir = vec2(cos(angle), sin(angle));
    vec4 sum = vec4(center.rgb, 1.);
    // Small circles only cover a few texels. Save the full spiral for
    // broad blur, where sparse taps produce visible rings.
    int count = radius < 1.5 ? 4 : (fast ? 6 : 12);
    for (int i = 0; i < 12; i++) {
      if (i >= count) break;
      vec2 offset = dir * radius * sqrt((float(i) + .5) / float(count));
      vec4 tap = textureLod(image, coord + offset * pixel, level);
      // Distant surfaces can be metres apart but equally out of focus.
      // Reject foreground spill by the change in focus, not a depth ratio.
      float nearer = focusDistance * (tap.a - center.a);
      float weight = 1. - smoothstep(.035, .19, nearer);
      sum += vec4(tap.rgb, 1.) * weight;
      dir = mat2(-.73737, .67549, -.67549, -.73737) * dir;
    }
    return mix(center.rgb, sum.rgb / sum.a, smoothstep(.5, 1.5, radius));
  }

  vec3 film(vec3 c) {
    // Gentle toe and a continuous shoulder for sunlit shirts and pavement.
    c = max(vec3(0.), c * exposure);
    vec3 toe = c * (c + .012) / (c + .021);
    vec3 x = toe * 1.14;
    vec3 excess = max(x - .56, 0.);
    return min(x, .56) + .44 * excess / (.44 + excess);
  }
  void main() {
    // A mild cubic remap preserves fine edges during Retina enlargement
    // with one bilinear fetch. Reconstruct colour and depth at the same UV.
    vec2 f = fract(coord / pixel - .5);
    vec2 uv = coord + (smoothstep(0., 1., f) - f) * pixel * reconstruction;
    vec4 center = textureLod(image, uv, 0.);
    vec3 c = defocus(center);
    // Use the history pyramid for soft highlight diffusion at two scales.
    if (glow > 0.) {
      vec3 nearLight = textureLod(image, coord, 2.5).rgb;
      vec3 farLight = textureLod(image, coord, 4.5).rgb;
      c += glow * (.26 * max(nearLight - .52, 0.) + .21 * max(farLight - .37, 0.));
    }
    vec2 edge = coord - .5;
    c *= 1. - .46 * dot(edge, edge);
    c = film(c);
    gl_FragColor = vec4(mix(clamp(center.rgb, 0., 1.), c, amount), 1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb += (noiseAt(gl_FragCoord.xy) - .5) * amount / 255.;
  }
`
