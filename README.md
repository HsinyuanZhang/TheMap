# 摩纳哥地图

这是一个纯静态的单页地图。地图数据、地点文字、样式和字体字形都随仓库提供；浏览器运行时只从当前站点读取资源，不使用在线底图、瓦片、字体、API 或遥测服务。

## 本地运行与构建

需要 Node.js 22 和 npm。

```sh
npm ci
npm run dev
```

构建前端并生成、校验数据：

```sh
npm run build:data
npm run validate
npm test
npm run build
```

构建产物位于 `dist/`。`npm run build` 会先运行 `npm run check`，再执行 TypeScript 检查和 Vite 构建。

`npm run check`（`scripts/checked.ts`）只重做确实需要重做的检查。生成地图数据、校验数据和检验地面底图要好几分钟，而输入不变时结果也不变，所以每项通过以后会把它读过的所有文件的指纹记在 `data/checked.json`。下一次构建（包括 Vercel 上的）指纹相同就跳过，不同就完整重跑。地点文字的校验和其余测试每次都运行。

修改 `data/`、地面绘制规则或相关测试以后，在本地运行一次 `npm run check`，把更新后的 `public/data/` 和 `data/checked.json` 一起提交，部署就仍然只需几秒；不提交也不会出错，只是那次部署会慢。`npm run check -- --force` 全部重跑。

## 地图数据

`data/source.ts` 是规范源定义，坐标单位为公里，原点海峡交易所对应 `(-150.0, 40.0)`。运行 `npm run build:data` 会用固定种子生成 `public/data/` 中的十三个 GeoJSON 文件。不要直接编辑生成文件。街区、树木、区域标签、边界和地表数据分别写入 `blocks`、`trees`、`labels`、`boundaries` 和 `surface`；地表集合包含农田、湖泊和码头。

地图由本地 MapLibre GL 样式渲染。首屏先请求陆地、行政区、公园、道路、地铁、地点、标签和边界数据；楼房和树木使用空数据源占位，放大到 10.8 级左右才下载，早于它们开始显示的 12 级。单个文件失败会显示可重试提示，不会阻止其他图层显示。8.2 级以下是世界地图，只有海陆、国界和国名；从 8.2 级起逐步显示城市的道路、公园、街区、楼房和树木；楼房在 12 至 13 级之间长高。运行时不请求第三方地图、字体、瓦片或 API 服务。

地形、海岸线和街区形态仍是虚构世界观的示意数据，不代表现实地图，也不增加新的设定文本或地点。

## 数据的传输格式

正式构建时，`scripts/map-data-plugin.ts` 把 `public/data/` 的 GeoJSON 转成紧凑格式放进 `dist/assets/data/`，文件名带内容哈希，浏览器可以长期缓存。格式和还原方法在 `src/dataset-codec.ts`，还原后的坐标与送出的逐位相同。道路、地铁线和街区在送出前去掉多余的点，偏差不到半米；陆地、城区和边界共用边线，保持原样。页面自己不画的内容（树林、农田、跑道等已经画在地面底图里的形状，`DRAWN_KINDS` 以外的类别，以及楼房的校验编号）不发送；街区、楼房和树木在放大到约 11 级时才加载。开发服务器和 `npm run build:map` 仍直接读取 GeoJSON。

## 地面底图

地面由 `src/terrain-painter.ts` 按瓦片绘制，在本机离线完成（见下面的“瓦片包”）。每个像素只取那里的地表颜色，再按地形加上明暗，上面不叠任何小图形；颜色先在 8 像素一格的网上计算，只在地面有变化的地方逐级细分到每个像素，中间平滑过渡，所以开阔的海和田野几乎不花时间；街道和田埂按像素面积过滤，缩小以后融成一片色调。地表是什么由 `src/world-model.ts` 决定：

- 海岸线、陆地边界、城市与保留地的界线都来自 `data/source.ts`，画成不规则的自然线形。曼哈顿区的岸线保持原样。
- 城区的建筑密度在商业核心、地标和地铁站附近最高，向保留地的界线变疏。建成区的边缘不与界线重合，最多后退两公里左右。
- 地形和地表在陆地边界两侧是连续的，边界只是画在上面的一条线。
- 好莱坞区在海峡对岸，单独手工布置：商业区、迪士尼乐园、影视工业区和巴尔的摩岛（港）的位置在 `data/hollywood-sites.ts`，岛的海岸、道路、铁路、跨海隧道和地名在 `data/hollywood.ts`；规则由 `scripts/hollywood-validation.ts` 检查，城区原有的规则不套用到它。
- 摩纳哥以外的世界按作者手绘示意图布局，单位同为公里。`scripts/survey-world.ts` 里写着两块大陆的轮廓、山脉走向和国界的交点；运行 `npm run survey:world`（约十秒）会用水流侵蚀模拟算出海岸、山脉、河流和湖泊，并让国界沿山脊与河流走，结果存入 `data/world-survey.json`。改动布局后要重新运行并提交这个文件。`data/world.ts` 再把它拼成各国，接到摩纳哥的海岸和边界上。摩纳哥、好莱坞区和马赛按实际大小画，其余按示意图放大一倍。干旱的北方由 `src/world-model.ts` 的 `aridityAt` 决定，国名位置在 `src/map-overlays.ts` 的 `WORLD_NAMES`，各国颜色在 `src/map-style.ts` 的 `COUNTRY_COLORS`。
- 世界位于所在星球的南半球：北热南冷，纬度线画在世界地图上（摩纳哥约在南纬 38 度，见 `src/map-overlays.ts` 的 `southernLatitude`）。摩纳哥以外按十分之一绘制，所以世界视图的比例尺按十倍计算（`WORLD_SCALE`），放大到城市后恢复实际长度。气候写在 `src/world-model.ts` 的 `aridityAt`、`savannaAt`、`rainforestAt`、`coldAt`，降水写在 `scripts/survey-world.ts` 的 `dryness`，两处应保持一致。
- 阿尔及利亚是唯一的内陆国，轮廓由 `scripts/survey-world.ts` 的 `ALGERIA` 给出，位于奥斯曼与埃塞俄比亚之间，北到尼日利亚，南到德意志，把两国完全隔开。德意志的九个大城市只用点表示，位置和连接它们的新世纪高铁都在 `data/germany.ts`；跨境的公路、大桥和航线在 `data/crossings.ts`。
- `ottomanMonaco` 和 `monacoMarseille` 两条边界不随重新测绘变化，因为城市已经按它们建好（`SETTLED`）。
- 两条未命名的河流定义在 `data/source.ts` 的 `rivers` 中，随 `terrain` 数据输出，由样式里的 `rivers` 图层绘制。
- 中央公园是中央区里一条纵向的长公园，南端到海岸，范围由 `data/source.ts` 的 `centralPark` 给出；园内的湖定义在 `data/generate.ts` 的 `parkLakes` 中。
- 街区的用途和楼房轮廓在 `src/city-fabric.ts`：曼哈顿区和中央区以写字楼为主、夹一些高层公寓；上城区和圣日尔曼区是围合式老住宅与花园广场；比弗利区的山坡上是带泳池的别墅；哈林区和布鲁克林区是密集民居，夹着成片的工业街区；Richmond 是低密度住宅、少量工业和待开发的空地。约 13 级以上才显出轮廓，再远只剩底色。地名下的一行说明来自 `data/source.ts` 里城区的 `note`。
- 区名的位置在 `src/map-overlays.ts` 的 `districtAnchors`：每个城区有远、近两个位置，都避开地铁线和地标牌；调整区划或线路后要一起检查。
- `npm run build:map` 生成只有地图的版本（`dist-map/`）：相对路径、不含地点文字和图志，可以放在任意目录下。
- 保留地有四个小镇（莱茵贝克、汉诺威、伯利恒、新不伦瑞克），位置在 `reserveTownCenters`，名字在 `points` 里，两处坐标要一致。
- 四支球队的球场定义在 `data/stadiums.ts`：位置、外形、大小和高度都在那里。俯视图由 `src/city-fabric.ts` 的 `stadiumAt` 画在地面上，倾斜视角里的看台和顶棚由 `data/generate.ts` 按同样的外形生成。
- 保留地分两部分：平原（`reservePlain`，树林、农田和小镇都布置在这里）和东北的山地（`reserveUplands`，按地形和气候绘制）。东界先沿平原边缘，再沿东河上溯，然后走分水岭和山脊，走向由 `scripts/survey-world.ts` 的 `monacoMarseille` 求出。
- 配色是浅色的：米白的城区、白色的街道、黄色的高速公路、浅绿的公园和林地、浅蓝的海。地面的颜色在 `src/ground-colors.ts`，矢量图层和图例的颜色在 `src/map-style.ts` 与 `src/map-overlays.ts`，界面的颜色在 `src/style.css` 开头的变量里。

`npx tsx scripts/render-terrain.ts [目录]` 可以不开浏览器，直接把几个参考视角画成 PNG，用来在改动地表规则后快速查看效果。

### 瓦片包

地面全部离线画好，手机和电脑上不再现场绘制：浏览器只取图片，缩放由 MapLibre 在显卡上完成。

- 图片在 `ground/`（约 4500 张 WebP，按 `级/列/行` 存放，`index.json` 记着每张图所依据的数据的指纹）：全世界到 11 级，摩纳哥到 14 级，城区到 15 级，滨海高速、马赛和亚历山大港附近也更细；另有一套不带楼房的近景，关闭“街区与建筑”时使用。没有更细一级的地方，MapLibre 把上一级拉伸开。
- 构建时 `scripts/tile-pack.ts` 把它们合成一个标准的 [PMTiles](https://github.com/protomaps/PMTiles) v3 文件 `dist/assets/ground-<哈希>.pmtiles`，其他 PMTiles 工具也能打开。不带楼房的那一套放在同一个文件里，列号加半圈（`plainColumn`）。
- 目录直接写在网页脚本里，省去读文件头的往返。`src/ground-store.ts` 按字节范围（HTTP Range）读取：同一画面的瓦片在文件中大多相邻，会合并成少数几个请求；每张图到齐就先显示；画面移走后不再需要的请求会中断。看过的图片存在浏览器的 Cache Storage 里，键随图片内容变化，所以更新网站后只有重画过的图要重新下载。
- 一个画面显示完以后，会在后台预取画面中央再近一级的图（浏览器开启省流量模式时不取）。

改动地图数据或绘制代码后要运行 `npm run build:ground` 并提交 `ground/`；只有受影响的图会重画，全部重画约需一小时。`npm run build` 会检查有没有过期的图，并抽几张重画核对。改了代码但画面不变时（例如改名、搬文件），用 `npm run build:ground -- --same` 抽查六十张，相同就只更新指纹。

瓦片包默认与网页放在同一个网站。要改由别处（例如 Cloudflare R2）提供，把同名文件放到那里，再在 `ground/hosts.json` 里列出地址，例如 `["https://tiles.example.com/"]`；对方要允许跨域的 Range 请求。列出的地址先用，失败或五秒没有回应时自动改用本站的同一个文件。

## 轻量示意图

`/lite` 是一张独立的二维示意图：不加载地图引擎、数据文件或字体，整页压缩后约 15 KB，手机上可直接用两指放大。构建网站时由 `scripts/lite-page.ts` 根据 `public/data` 画出，城区、地铁、铁路、球场和国界会随数据自动更新；文字位置在该文件中手工指定。开发服务器不提供这一页，请先 `npx vite build` 再用 `npm run preview` 查看。

## 铁路

铁路写在 `data/railways.ts`，摩纳哥车站的位置与尺寸写在 `data/stations-main.ts`。滨海铁路从 The Market 的摩纳哥车站沿海岸到马赛；舰队港支线向北到港区；港口支线经海底铁路隧道通往好莱坞区与巴尔的摩岛。`scripts/railway-validation.ts` 检查线路连通、不落水、不急转，并始终靠近海岸。

## 新增地点

1. 在 `content/places/<id>.md` 新建文件，使用 `id`、`name`、`type`、`district` 四个 frontmatter 字段。
2. 正文只加入经作者确认的设定文字；未知的所属区填写「待定」。
3. 在 `data/source.ts` 的对应要素定义中使用相同 `id` 和 `name`。点位加入 `points`，公园加入 `parks`，街道加入 `roads`；行政区和邻区分别加入 `districts` 或 `land`。地点地标的尺寸、高度和位置配置在 `data/generate.ts` 中按点位 id 推导。
4. 若改动了经确认的介绍文字，同时更新 `tests/content.fixture.json` 中的核对项。

城区与邻区由 `districts`、`land` 定义；点位在 `points` 中定义，公园在 `parks` 中定义，道路在 `roads` 中定义。一个地点可同时对应点位和地标建筑或道路，以便在不同缩放级别点击。

## 修改地铁

全网共十条线（U1–U10）。圣日尔曼区、中央区和 The Market 的站点很密，比弗利区只有北缘的北比弗利站；U7 沿西海岸从曼哈顿到舰队港，U8 从北比弗利经哈林、布鲁克林到 Richmond，U9 从汉诺威经 Richmond、伯利恒到机场，U10 从 Richmond 北经布鲁克林的联合健康球场和市政府到上城西，与 U7 相接；`npm run validate` 会检查这两点。曼哈顿区内的线路必须沿道路走，区外的线路只在车站相交。新站的站名按所在街道或城区方位暂时命名，待作者确认。

在 `data/source.ts` 修改 `stations` 中的坐标或 `transitLines` 中的站点顺序和线路颜色。线路几何按站点顺序从 `stations` 坐标自动生成，不要维护重复的线路坐标。站点线路归属、换乘关系及前后站顺序都从这份定义生成。站名、颜色或站点次序有经作者确认的变化时，也更新 `tests/transit.fixture.json`。运行 `npm run build:data`、`npm run validate` 和 `npm test`。

## 地图文字与字体

地点 Markdown 由 Vite 作为本地原文打包。界面使用系统字体；中文地图字形由浏览器本地汉字字体渲染。拉丁地图字形采用仓库内的 DejaVu Sans 字体生成，PBF 字形位于 `public/fonts/DejaVu Sans/`。`npm run build:fonts` 可从 `assets/fonts/DejaVuSans.ttf` 重建该字形范围。字体来源与授权文本见 `assets/fonts/LICENSE.txt`；字体项目来源为 [DejaVu Fonts](https://dejavu-fonts.github.io/)。

## 部署

仓库包含 Vercel Vite 预设配置，静态输出目录为 `dist/`。在 Vercel 项目设置中连接仓库并选择 `main` 分支作为生产分支；推送到该分支后由 Vercel 自动构建。无需配置 API key、环境变量或后端服务。

## 依赖与用途

运行时依赖均随站点构建，不会从第三方域名动态加载：

- `maplibre-gl`：交互式矢量地图渲染、相机、图层和比例尺；BSD-3-Clause。
- `marked`：本地 Markdown 渲染；MIT。
- `dompurify`：清理渲染后的 HTML；Apache-2.0 或 MPL-2.0。

开发依赖：

- `vite`（MIT）、`typescript`（Apache-2.0）、`tsx`（MIT）：开发服务器、构建及 TypeScript 数据脚本。
- `@turf/turf`：构建时 GeoJSON 几何有效性、覆盖关系和相交校验；MIT。
- `fontnik`：把授权字体生成 MapLibre 所需的本地 PBF 字形；随包提供 BSD 许可证文本。
- `@types/geojson`、`@types/node`：开发期类型定义；MIT。

地图范围、各区与地点的描述、地铁和公路名称均来自随项目给定的设定文本。未知的行政归属在地点元数据中标记为「待定」，未扩写设定。
