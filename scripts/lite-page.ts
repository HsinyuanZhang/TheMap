import type { Position } from 'geojson';
import type { Dataset, DatasetName } from '../src/dataset-loader';
import { FAST_RAIL, METRO_COLORS, WORLD_NAMES } from '../src/map-overlays';
import { COUNTRY_COLORS } from '../src/map-style';
import { DISTRICT_LENS_COLORS } from '../src/map-lenses';
import { segmentDistance, toKm, type XY } from '../src/world-model';
import { stadiums } from '../data/stadiums';

/**
 * The lightest way to look at the map: one page that holds the whole schematic as a drawing of its own. It needs no map library and
 * no further files (one line of script only brings the city to the middle of a narrow screen), so it opens at once on any phone. It is drawn from the same data as the full map whenever the site is built.
 */
type Data = Record<DatasetName, Dataset>;

/** The path without the points that lie within `tolerance` km of what is left. */
function thin(path: readonly XY[], tolerance: number): XY[] {
  const kept = new Set([0, path.length - 1]), open: [number, number][] = [[0, path.length - 1]];
  while (open.length) {
    const [from, to] = open.pop()!; let far = 0, distance = tolerance;
    for (let i = from + 1; i < to; i++) { const d = segmentDistance(...path[i]!, path[from]!, path[to]!); if (d > distance) { distance = d; far = i; } }
    if (far) { kept.add(far); open.push([from, far], [far, to]); }
  }
  return path.filter((_, i) => kept.has(i));
}
/** Draws in whole units, `scale` of them to a kilometre, north up. */
function pen(scale: number, tolerance: number) {
  const point = ([x, y]: XY): [number, number] => [Math.round(x * scale), Math.round(-y * scale)];
  const line = (positions: readonly Position[], closed = false): string => {
    const km = positions.map(toKm), half = km.length >> 1;
    const path = (closed ? [...thin(km.slice(0, half + 1), tolerance), ...thin(km.slice(half), tolerance).slice(1, -1)] : thin(km, tolerance)).map(point);
    let [x, y] = path[0]!, text = `M${x} ${y}l`, first = true;
    for (const [u, v] of path.slice(1)) { if (u === x && v === y) continue; text += `${first || u - x < 0 ? '' : ' '}${u - x}${v - y < 0 ? '' : ' '}${v - y}`; first = false; x = u; y = v; }
    return first ? '' : text + (closed ? 'z' : '');
  };
  return { point, line };
}
/** The colour laid thinly on white paper. */
const tint = (hex: string, share: number): string => '#' + [1, 3, 5].map((i) => Math.round(255 + (parseInt(hex.slice(i, i + 2), 16) - 255) * share).toString(16).padStart(2, '0')).join('');
const escape = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export function litePage(data: Data): string {
  const rings = (name: DatasetName, keep: (p: Dataset['features'][number]['properties']) => boolean): { p: Dataset['features'][number]['properties']; c: Position[] }[] => data[name].features.flatMap(({ geometry, properties: p }) => keep(p) && geometry.type === 'Polygon' ? [{ p, c: geometry.coordinates[0]! }] : []);
  const lines = (name: DatasetName, keep: (p: Dataset['features'][number]['properties']) => boolean): { p: Dataset['features'][number]['properties']; c: Position[] }[] => data[name].features.flatMap(({ geometry, properties: p }) => keep(p) && geometry.type === 'LineString' ? [{ p, c: geometry.coordinates }] : []);
  const path = (d: string, attributes: string): string => d ? `<path d="${d}" ${attributes}/>` : '';
  const text = (at: [number, number], name: string, kind = '', right = false): string => `<text${right ? ' text-anchor="start"' : ''} x="${at[0]}" y="${at[1]}"${kind ? ` class="${kind}"` : ''}>${escape(name)}</text>`;
  const link = (id: string, inner: string): string => `<a href="/#place=${id}">${inner}</a>`;

  // ------------------------------------------------------------------ the city
  const city = pen(10, 0.07), near = ([x, y]: XY): boolean => x > -34 && x < 70 && y > -12 && y < 50;
  const inFrame = (c: Position[]): boolean => c.some((p) => near(toKm(p)));
  const metro = lines('metro_lines', () => true);
  const stops = data.metro_stations.features.flatMap(({ geometry, properties: p }) => geometry.type === 'Point' ? [{ at: toKm(geometry.coordinates), p }] : []);
  // Where the names stand, chosen by hand so that none covers another. A name with a side starts to the right of its place.
  const districts: [string, string, XY][] = [['fleet-port', '舰队港', [5.2, 31.4]], ['reserve', '保留地', [20, 29.2]], ['reserve', '保留地', [33, 15.4]], ['uptown', '上城区', [3.9, 23.4]], ['brooklyn', '布鲁克林区', [14.8, 19.2]], ['richmond', 'Richmond', [29, 22.8]], ['st-germain', '圣日尔曼区', [5.5, 10.9]], ['the-market', 'The Market', [12, 15.5]], ['harlem', '哈林区', [25, 9.3]], ['manhattan', '曼哈顿区', [2.9, 5.6]], ['central', '中央区', [8.3, 4.5]], ['beverly', '比弗利区', [21, 4.6]], ['hollywood', '好莱坞区', [-25, 9.6]]];
  const places: [string, string, XY, true?][] = [['strait-exchange', '海峡交易所', [1.4, -1], true], ['city-hall', '市政府', [7.4, 19]], ['airport', '机场', [24.4, 11.3], true], ['disneyland', '迪士尼乐园', [-16.3, 6.1]], ['baltimore-island', '巴尔的摩岛（港）', [-14.4, -0.1]], ['monaco-station', '摩纳哥车站', [16.1, 11.1], true], ['north-checkpoint', '北部口岸', [13, 35.4]]];
  const stadiumNames: Record<string, [XY, true?]> = { 'west-monaco-stadium': [[-15.5, 14.8]], stadium: [[5.6, 14]], 'united-park-stadium': [[17.1, 14], true], 'united-health-stadium': [[18.2, 21.5]] };
  const badges: [string, XY][] = [['U1', [-2.2, -1.7]], ['U2', [17, 16.5]], ['U3', [19.7, 26.8]], ['U4', [12.8, -0.5]], ['U5', [-20.3, 12.1]], ['U6', [10.5, -0.2]], ['U7', [9.7, 27.6]], ['U8', [20.6, 6.9]], ['U9', [24.6, 28.2]], ['U10', [1.5, 18.9]]];
  const plan = [
    ...rings('land', () => true).filter(({ c }) => inFrame(c)).map(({ p, c }) => path(city.line(c, true), `fill="${p.kind === 'monaco' || p.kind === 'hollywood' ? '#eef3e4' : '#f5f0e2'}" stroke="#c9cfc0"`)),
    ...rings('districts', () => true).map(({ p, c }) => link(String(p.id), path(city.line(c, true), `fill="${tint(DISTRICT_LENS_COLORS[String(p.id)]!.color, 0.24)}" stroke="#fff" stroke-width="2"`))),
    `<g fill="none" stroke="#8fc3ee" stroke-linejoin="round">`, ...['river-north', 'river-east'].map((id) => path(city.line(lines('terrain', (p) => p.river === id).flatMap(({ c }, i) => i ? c.slice(1) : c)), 'stroke-width="4"')), '</g>',
    `<g fill="none" stroke="#fff" stroke-width="2">`, path(lines('roads', (p) => p.class === 'arterial').map(({ c }) => city.line(c)).join(''), ''), '</g>',
    `<g fill="none" stroke="#f0c04e" stroke-width="3">`, path(lines('roads', (p) => p.class === 'motorway' || p.class === 'tunnel').map(({ c }) => city.line(c)).join(''), ''), '</g>',
    `<g fill="none" stroke="#4d5263" stroke-width="2.4">`, path(lines('roads', (p) => p.class === 'rail').filter(({ c }) => inFrame(c)).map(({ c }) => city.line(c)).join(''), ''), path(lines('roads', (p) => p.class === 'rail-tunnel').map(({ c }) => city.line(c)).join(''), 'stroke-dasharray="6 6"'), '</g>',
    `<g fill="none" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">`, ...metro.map(({ p, c }) => path(city.line(c), `stroke="${METRO_COLORS[String(p.id) as keyof typeof METRO_COLORS]}"`)), '</g>',
    `<g fill="#fff" stroke="#333">`, ...stops.map(({ at, p }) => { const [x, y] = city.point(at); return `<circle cx="${x}" cy="${y}" r="${p.transfer ? 2.8 : 1.3}"${p.transfer ? ' stroke-width="1.2"' : ' stroke-width=".7"'}><title>${escape(String(p.name))}</title></circle>`; }), '</g>',
    ...stadiums.map(({ id, name, center }) => { const [x, y] = city.point(center), [at, right] = stadiumNames[id]!; return link(id, `<ellipse cx="${x}" cy="${y}" rx="8" ry="6" fill="#3fa557" stroke="#fff" stroke-width="2"/>` + text(city.point(at), name, 's', right)); }),
    (() => { const [x, y] = city.point([15.2, 12.46]); return `<rect x="${x - 4}" y="${y - 6}" width="8" height="12" fill="#4d5263" stroke="#fff" stroke-width="2"/>`; })(),
    ...districts.map(([id, name, at]) => link(id, text(city.point(at), name, 'd'))),
    ...places.map(([id, name, at, right]) => link(id, text(city.point(at), name, 's', right))),
    ...badges.map(([id, at]) => { const [x, y] = city.point(at); return `<rect x="${x - 10}" y="${y - 6}" width="20" height="12" rx="3" fill="${METRO_COLORS[id as keyof typeof METRO_COLORS]}"/><text x="${x}" y="${y + 3}" class="l">${id}</text>`; }),
    text(city.point([-5.5, 6]), '海峡', 'w'), text(city.point([20, -5.2]), '太平洋', 'w'), text(city.point([20, 41]), '奥斯曼', 'c'), text(city.point([51, 7]), '马赛', 'c'), text(city.point([51.5, -7.4]), '滨海铁路 → 马赛', 's'),
  ].join('');

  // ------------------------------------------------------------------ the world
  const world = pen(4, 0.55);
  const globe = [
    ...rings('land', () => true).map(({ p, c }) => { const id = String(p.id ?? 'monaco'); return path(world.line(c, true), `fill="${tint(COUNTRY_COLORS[id as keyof typeof COUNTRY_COLORS] ?? COUNTRY_COLORS.monaco, id === 'monaco' || id === 'hollywood' ? 0.7 : 0.34)}" stroke="#fff" stroke-width="2"`); }),
    `<g fill="none" stroke="#7fb8e8" stroke-linejoin="round">`, ...lines('terrain', (p) => p.kind === 'world-river' && (p.great === 1 || Number(p.flow) > 900)).map(({ p, c }) => path(world.line(c), `stroke-width="${p.great ? 5 : 2}"`)), '</g>',
    `<g fill="#9fd0f5">`, ...rings('terrain', (p) => p.kind === 'world-lake').map(({ c }) => path(world.line(c, true), '')), '</g>',
    // The ways across the borders: roads, railways and ferries.
    ...([['#e39b2d', 'stroke-width="2.4"', ['motorway', 'trunk', 'bridge']], ['#5f6474', 'stroke-width="2"', ['rail']], [FAST_RAIL, 'stroke-width="2.6"', ['highspeed']], ['#2f7fc4', 'stroke-width="2" stroke-dasharray="9 7"', ['ferry']]] as const)
      .map(([color, style, classes]) => path(lines('roads', (p) => p.route === 1 && (classes as readonly unknown[]).includes(p.class)).map(({ c }) => world.line(c)).join(''), `fill="none" stroke="${color}" ${style}`)),
    // Germany's cities: a dot each, the capital's with a ring, and the name to its right.
    ...data.pois.features.flatMap(({ geometry, properties: p }) => {
      if (geometry.type !== 'Point' || p.district !== '德意志' || p.category !== '城市') return [];
      const [x, y] = world.point(toKm(geometry.coordinates)), capital = p.id === 'berlin', dot = (r: number, style: string): string => `<circle cx="${x}" cy="${y}" r="${r}" ${style}/>`;
      return link(String(p.id), dot(capital ? 11 : 7, 'fill="#fff" stroke="#3d3a44" stroke-width="3.5"') + (capital ? dot(4.5, 'fill="#3d3a44"') : '') + text([x + 16, y + 9], String(p.name), 't', true));
    }),
    ...WORLD_NAMES.map(({ name, at, kind }) => kind === 'tall' ? `<g>${[...name].map((letter, i) => text([world.point(at)[0], world.point(at)[1] + (i - 2.5) * 54], letter, 'w')).join('')}</g>` : text(world.point(at), name, kind === 'sea' || kind === 'continent' ? 'w' : kind === 'home' ? 'h' : kind === 'river' ? 'r' : 'n')),
  ].join('');

  const key = (color: string, name: string, round = ''): string => `<span><i style="background:${color}${round}"></i>${name}</span>`;
  const legend = `<p>${metro.map(({ p }) => key(METRO_COLORS[String(p.id) as keyof typeof METRO_COLORS], String(p.id))).join('')}${key('#f0c04e', '高速')}${key('#4d5263', '铁路')}${key('#3fa557', '球场', ';height:9px;border-radius:50%')}</p>`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=12"><title>摩纳哥示意地图 · 轻量版</title><meta name="description" content="摩纳哥的轻量二维示意地图：城区、地铁、铁路、球场与世界全图，无需加载即可查看。"><link rel="icon" href="/icons/favicon.svg"><style>
*{box-sizing:border-box}body{margin:0;background:#cfe6f9;color:#222;font:15px/1.5 system-ui,"PingFang SC","Microsoft YaHei",sans-serif}
header{position:sticky;top:0;left:0;display:flex;gap:8px;align-items:center;padding:8px 12px;background:#fffffff0;border-bottom:1px solid #0001;z-index:1}b{margin-right:auto}
label,header a{padding:5px 12px;border-radius:8px;border:1px solid #0002;background:#fff;color:#0a6fe0;text-decoration:none;cursor:pointer;white-space:nowrap}input{position:absolute;opacity:0}
#c:checked~header [for=c],#w:checked~header [for=w]{background:#0a6fe0;color:#fff}input:focus-visible~header label{outline:2px solid #0a6fe055}
section{display:none}#c:checked~.city,#w:checked~.world{display:block}svg{display:block;width:100%;height:calc(100vh - 88px)}.world svg{height:calc(100vh - 52px)}
p{display:flex;flex-wrap:wrap;gap:2px 14px;margin:0;padding:6px 12px;background:#fff;font-size:13px}span{white-space:nowrap}i{display:inline-block;width:16px;height:4px;border-radius:2px;margin-right:5px;vertical-align:middle}
text{text-anchor:middle;paint-order:stroke;stroke:#fffd;stroke-width:3px;stroke-linejoin:round;fill:#333}text[text-anchor]{text-anchor:start}.d{font-size:14px;font-weight:600}.s{font-size:9px}.c{font-size:18px;fill:#8a8676}.w{font-size:22px;fill:#4d83b5;stroke:none;letter-spacing:.3em}.l{font-size:8px;fill:#fff;stroke:none;font-weight:600}.n{font-size:36px;stroke-width:7px}.t{font-size:27px;stroke-width:6px}.r{font-size:30px;fill:#2f6ea8;stroke-width:5px}.h{font-size:38px;font-weight:700;fill:#a32c17;stroke-width:7px}.world .w{font-size:46px}a:hover text{fill:#0a6fe0}
@media(max-width:700px){.pan{overflow-x:auto}.city svg{width:auto;height:calc(100vh - 150px)}.world svg{width:170vw;height:auto}}
</style></head><body><input type="radio" name="v" id="c" checked><input type="radio" name="v" id="w"><header><b>摩纳哥示意图</b><label for="c">城市</label><label for="w">世界</label><a href="/">完整地图</a></header>
<section class="city"><div class="pan" data-at=".475"><svg viewBox="-310 -430 950 490" role="img" aria-label="摩纳哥城市示意图">${plan}</svg></div>${legend}</section>
<section class="world"><div class="pan" data-at=".36"><svg viewBox="-830 -1010 2160 2030" role="img" aria-label="世界示意图">${globe}</svg></div></section>
<script>(onchange=()=>{for(const p of document.querySelectorAll('.pan'))if(!p.x&&p.clientWidth){p.x=1;p.scrollLeft=p.scrollWidth*p.dataset.at-p.clientWidth/2}})()</script></body></html>
`;
}
