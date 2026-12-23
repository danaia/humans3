import { MeshStandardMaterial } from 'three'

// The weave is sampled before skinning so the dye follows the folds. Attenuate
// small details as they fall below a pixel, especially on distant moving limbs.
export const fabric = { none: 0, cotton: 1, denim: 2, nylon: 3, wool: 4 }

export function bodyMaterial() {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.84 })
  material.onBeforeCompile = (shader) => {
    const varying = 'varying vec4 clothPoint;\n'
    shader.vertexShader =
      varying +
      'attribute float fabric;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nclothPoint = vec4(position, fabric);',
      )
    shader.fragmentShader =
      varying +
      shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
      vec3 cloth = clothPoint.xyz;
      float footprint = max(length(dFdx(cloth)), length(dFdy(cloth)));
      float kind = clothPoint.w;
      if (kind > 0.5) {
        bool denim = abs(kind - 2.) < 0.5;
        bool nylon = abs(kind - 3.) < 0.5;
        bool wool = kind > 3.5;
        roughnessFactor = nylon ? 0.52 : denim ? 0.81 : wool ? 1. : 0.93;
        if (footprint < 0.006) {
          vec3 cell = floor(cloth * 480.);
          vec3 seed = fract(cell * vec3(.1031,.1030,.0973));
          seed += dot(seed, seed.yzx + 33.33);
          float grain = fract((seed.x + seed.y) * seed.z) - 0.5;
          float warp = (cloth.x + cloth.z * 0.83) * 2600.;
          float weft = cloth.y * 2300.;
          float thread = denim ? sin(warp + weft) : sin(warp) * cos(weft);
          float fibre = (1. - smoothstep(0.00045, 0.0015, footprint)) * thread;
          float fade = 1. - smoothstep(0.001, 0.006, footprint);
          float dye = sin(79.*cloth.y + 3.*sin(cloth.z*98.)) * sin(114.*cloth.x + sin(54.*cloth.y));
          diffuseColor.rgb *= 1. + (nylon ? 0.35 : 1.) *
            (fade * ((denim ? 0.35 : wool ? 0.30 : 0.21) * grain + 0.035 * dye) + 0.095 * fibre);
        }
      }`,
      )
  }
  return material
}
