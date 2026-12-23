// Pattern, trouser cut, outer fabric and bottom dye. Select *after* the
// faces and outfits are shuffled, without consuming any gait randomness.
type Top = 'blouse' | 'mock' | 'zip' | 'tee' | 'hoodie' | 'field' | 'suit' | 'puffer'
type Bottom = 'pleats' | 'wide' | 'joggers' | 'jeans' | 'cargo' | 'tailored'
type Look = [Top, Bottom, string, string]

const women: Look[] = [
  ['blouse', 'pleats', '#eadbc4', '#695448'],
  ['zip', 'joggers', '#ccb79f', '#574d46'],
  ['tee', 'wide', '#e9ddcc', '#8d7964'],
  ['zip', 'wide', '#dccab0', '#5a4940'],
  ['blouse', 'wide', '#ac8970', '#e0d3be'],
  ['mock', 'tailored', '#524039', '#b49b80'],
  ['tee', 'jeans', '#e8d3b5', '#3e4653'],
  ['mock', 'wide', '#d4bca1', '#413833'],
  ['field', 'jeans', '#aa9781', '#293545'],
  ['mock', 'pleats', '#54453d', '#c1a486'],
  ['blouse', 'tailored', '#f2e6d4', '#847665'],
  ['hoodie', 'joggers', '#ad9b8b', '#625a53'],
  ['zip', 'joggers', '#887863', '#c6b398'],
  ['mock', 'wide', '#e7dbc7', '#91745e'],
  ['tee', 'jeans', '#b5977f', '#374151'],
  ['blouse', 'wide', '#bfa58a', '#59463a'],
  ['zip', 'jeans', '#d4c5b0', '#464440'],
  ['mock', 'tailored', '#756554', '#e0cfb7'],
]
const men: Look[] = [
  ['tee', 'jeans', '#2d3033', '#263348'],
  ['hoodie', 'jeans', '#404045', '#334256'],
  ['suit', 'tailored', '#202b43', '#202b43'],
  ['zip', 'cargo', '#d2c4ae', '#47433e'],
  ['tee', 'cargo', '#323542', '#74543e'],
  ['field', 'jeans', '#72745e', '#2e343d'],
  ['puffer', 'cargo', '#2e3037', '#56534e'],
  ['hoodie', 'cargo', '#223e35', '#363739'],
  ['suit', 'tailored', '#424144', '#424144'],
  ['tee', 'jeans', '#44342c', '#343538'],
  ['puffer', 'jeans', '#222c41', '#3c414a'],
  ['tee', 'cargo', '#293931', '#876349'],
  ['suit', 'tailored', '#293b38', '#293b38'],
  ['field', 'jeans', '#67564b', '#282a2d'],
  ['tee', 'jeans', '#2b3040', '#343740'],
  ['hoodie', 'joggers', '#222d46', '#37383e'],
  ['zip', 'jeans', '#ddceb9', '#32383f'],
  ['hoodie', 'cargo', '#513d35', '#292a2c'],
]

// These roles have fixed faces. Keep the seated reader in trousers.
const roles: Look[] = [
  ['blouse', 'pleats', '#f2e5d1', '#9c7f65'],
  ['tee', 'jeans', '#39393b', '#2a3449'],
  ['tee', 'wide', '#e9ddcc', '#8d7964'],
  ['zip', 'wide', '#cfbaa2', '#504139'],
  ['hoodie', 'cargo', '#254339', '#4c4947'],
  ['mock', 'tailored', '#57453b', '#bc9e81'],
  ['puffer', 'jeans', '#222c41', '#393d44'],
  ['mock', 'wide', '#853d38', '#d8c4a2'],
  ['field', 'jeans', '#3f5456', '#292e36'],
  ['hoodie', 'cargo', '#9d6843', '#373937'],
  ['blouse', 'tailored', '#728277', '#493532'],
  ['hoodie', 'joggers', '#18181b', '#192837'], // Kai
  ['field', 'tailored', '#837354', '#383e49'],
  ['tee', 'jeans', '#275963', '#282b3c'],
  ['zip', 'jeans', '#dc7088', '#354e79'],
  ['hoodie', 'joggers', '#e8a11b', '#25485a'],
  ['field', 'jeans', '#b85d3a', '#373f51'],
  ['puffer', 'cargo', '#536267', '#4e4639'],
  ['zip', 'jeans', '#936631', '#333c4c'],
  ['blouse', 'wide', '#ebddc8', '#6f5546'],
  ['mock', 'pleats', '#3c566d', '#cab4a0'],
  ['hoodie', 'jeans', '#98463e', '#373439'],
  ['field', 'tailored', '#a39a7a', '#414031'],
  ['tee', 'jeans', '#638981', '#252c39'],
  ['hoodie', 'jeans', '#414247', '#40536a'], // Smoker
  ['mock', 'jeans', '#f4e6d4', '#3b4350'],
  ['field', 'jeans', '#3a403c', '#2a3038'],
]

export function outfitFor(feminine: boolean, outfit: number) {
  const looks = feminine ? women : men
  const [topStyle, bottom, shirt, pants] = looks[outfit] ?? roles[outfit - looks.length]
  const jacket = topStyle === 'field' || topStyle === 'suit'
  const padded = topStyle === 'puffer' || topStyle === 'hoodie' || topStyle === 'zip'
  const tucked = (topStyle === 'mock' && outfit !== 43) || topStyle === 'blouse'
  return { topStyle, bottom, shirt, pants, jacket, padded, tucked }
}
