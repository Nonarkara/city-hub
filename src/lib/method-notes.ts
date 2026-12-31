/** One short method note per lens: what is measured, at what size, what it cannot say. */
import type { FormLens } from './form-layers'

export type NoteLang = 'en' | 'th' | 'zh'

export interface MethodNote {
  lens: string
  measured: string
  scale: string
  cannot: string
}

const NOTES: Record<NoteLang, Record<string, MethodNote>> = {
  en: {
    figure: {
      lens: 'Figure-ground',
      measured: 'Building outlines in the square: the share of ground they cover, how many stand per km², and the footprint of the middle building. Colour is height, in bands, where a height is on record.',
      scale: 'One 2 × 2 km square, central or chosen, the same size in every city; a dwelling cluster is one square of 500 × 500 m. A building the edge cuts counts as one, which weighs more in a small square. Outlines from Overture Maps and OpenStreetMap.',
      cannot: 'It cannot speak for the whole city, for a height nobody recorded, or for whether a machine-traced outline is exact.',
    },
    green: {
      lens: 'Green',
      measured: 'Trees, grass and shrubs as the satellite sees them, and how many buildings sit within 300 m of half a hectare of that green.',
      scale: 'The same square, from ESA WorldCover 2021 at 10 m.',
      cannot: 'It cannot count mapped parks, street trees smaller than a pixel, or the quality of the green.',
    },
    shade: {
      lens: 'Sun and shade',
      measured: 'Where the sun reaches the ground, hour by hour, from the buildings whose height is known.',
      scale: 'The same square, on each city’s own clock.',
      cannot: 'Trees, hills and buildings outside the square cast nothing here, except that buildings within 250 m of a 500 m square do. A building with no height on record is assumed to be a low house of 4.5 m so it can cast a shadow: that height is an assumption, not a record.',
    },
    move: {
      lens: 'Movement',
      measured: 'How far a person gets on foot from the centre along mapped streets, and which daily needs sit within that walk. The ring is the straight-line reach at the same minutes.',
      scale: 'Walked at 4.8 km/h from the centre of the 2 × 2 km square. Shown to 12 minutes (960 m). 5 and 10 minutes are marked.',
      cannot: 'Hills, waiting to cross, and paths nobody mapped are left out. 15 minutes would be 1,200 m, and this square only holds 1,000 m from the centre to the edge, so the walk stops at 12 minutes.',
    },
    syntax: {
      lens: 'Space syntax',
      measured: 'A model of how the street layout alone spreads walking: through-movement, and how little turning reaches a street from about 800 m around.',
      scale: 'The street network of the same 2 × 2 km square.',
      cannot: 'It is a model, not a count of people. Our thresholds are ours, not a published standard.',
    },
    image: {
      lens: 'City image',
      measured: 'Open-map stand-ins for the paths, edges, districts, nodes and landmarks people find their way by.',
      scale: 'A 4 × 4 km square. Our Lynch thresholds are ours, not Lynch’s.',
      cannot: 'Districts are places, not boundaries. Squares are missing. A missing feature may be unmapped.',
    },
    sat: {
      lens: 'Satellite',
      measured: 'The photograph or spectral picture of the ground, at the date chosen.',
      scale: 'The pane as framed. Coarse NASA lenses have pixels of 250 m or more.',
      cannot: 'A picture is not a measurement of the 2 × 2 km square.',
    },
    terrain: {
      lens: 'Terrain contours',
      measured: 'Elevation from Mapzen / AWS Terrain Tiles, drawn as contour lines on the measured square. This is elevation data, not a survey.',
      scale: 'Tiles at zoom 14. Native resolution is that of the underlying source, often about 30 m (SRTM) and coarser in some regions. The contour interval is the smallest of 1, 2, 5, 10, 20 or 50 m that keeps about 20 levels. Resampling the tiles does not improve accuracy. Tiles date from 2016–2017.',
      cannot: 'Not LiDAR, not a survey, and not suitable for drainage design or flood modelling. Artefacts appear near tall buildings and coasts. Gaps stay empty.',
    },
  },
  th: {
    figure: {
      lens: 'รูป-พื้น',
      measured: 'เส้นรอบอาคารในกรอบ: สัดส่วนพื้นที่ที่อาคารคลุม จำนวนต่อ ตร.กม. และขนาดฐานของอาคารกลาง สีคือความสูงเป็นช่วง เมื่อมีบันทึกความสูง',
      scale: 'กรอบ 2 × 2 กม. หนึ่งกรอบ ใจกลางหรือที่เลือก ขนาดเดียวกันทุกเมือง ส่วนย่านที่อยู่อาศัยใช้กรอบ 500 × 500 ม. อาคารที่ขอบกรอบตัดผ่านนับเป็นหนึ่งหลัง ซึ่งมีผลมากกว่าในกรอบเล็ก เส้นรอบจาก Overture Maps และ OpenStreetMap',
      cannot: 'บอกทั้งเมืองไม่ได้ บอกความสูงที่ไม่มีบันทึกไม่ได้ และบอกไม่ได้ว่าเส้นที่เครื่องวาดนั้นแม่น',
    },
    green: {
      lens: 'สีเขียว',
      measured: 'ต้นไม้ หญ้า และพุ่มไม้ตามที่ดาวเทียมเห็น และจำนวนอาคารที่อยู่ภายใน 300 ม. จากพื้นที่เขียวครึ่งเฮกตาร์',
      scale: 'กรอบเดียวกัน จาก ESA WorldCover 2021 ความละเอียด 10 ม.',
      cannot: 'นับสวนในแผนที่ไม่ได้ นับต้นไม้ริมทางที่เล็กกว่าหนึ่งพิกเซลไม่ได้ และบอกคุณภาพของพื้นที่เขียวไม่ได้',
    },
    shade: {
      lens: 'แดด-เงา',
      measured: 'พื้นดินที่แดดถึง ทีละชั่วโมง จากอาคารที่ทราบความสูง',
      scale: 'กรอบเดียวกัน ตามนาฬิกาของแต่ละเมือง',
      cannot: 'ต้นไม้ เนินเขา และอาคารนอกกรอบไม่ทอดเงาที่นี่ ยกเว้นอาคารในระยะ 250 ม. รอบกรอบ 500 ม. อาคารที่ไม่มีบันทึกความสูงถือเป็นบ้านเตี้ย 4.5 ม. เพื่อให้ทอดเงาได้ ซึ่งเป็นสมมติฐาน ไม่ใช่บันทึก',
    },
    move: {
      lens: 'การเดิน',
      measured: 'ระยะที่คนเดินจากจุดกลางตามถนนในแผนที่ และสิ่งจำเป็นรายวันที่อยู่ในระยะเดินนั้น วงประคือระยะเส้นตรงในนาทีเดียวกัน',
      scale: 'เดินที่ 4.8 กม./ชม. จากจุดกลางกรอบ 2 × 2 กม. แสดงถึง 12 นาที (960 ม.) มีเครื่องหมายที่ 5 และ 10 นาที',
      cannot: 'ไม่รวมเนินเขา การรอข้ามถนน และทางที่ไม่มีในแผนที่ 15 นาทีคือ 1,200 ม. แต่กรอบนี้มีเพียง 1,000 ม. จากจุดกลางถึงขอบ จึงหยุดที่ 12 นาที',
    },
    syntax: {
      lens: 'โครงข่ายถนน',
      measured: 'แบบจำลองว่าโครงถนนอย่างเดียวกระจายการเดินอย่างไร: การเดินผ่าน และต้องเลี้ยวน้อยแค่ไหนจึงถึงถนนจากรอบราว 800 ม.',
      scale: 'โครงข่ายถนนของกรอบ 2 × 2 กม. เดียวกัน',
      cannot: 'เป็นแบบจำลอง ไม่ใช่การนับคน เกณฑ์ของเราเป็นของเรา ไม่ใช่มาตรฐานที่ประกาศไว้',
    },
    image: {
      lens: 'ภาพเมือง',
      measured: 'ตัวแทนจากแผนที่เปิดของเส้นทาง ขอบเขต ย่าน จุดรวม และจุดหมายตาที่ผู้คนใช้หาทาง',
      scale: 'กรอบ 4 × 4 กม. เกณฑ์ Lynch ของเราเป็นของเรา ไม่ใช่ของ Lynch',
      cannot: 'ย่านเป็นสถานที่ ไม่ใช่เส้นแบ่งเขต จัตุรัสยังไม่มี สิ่งที่ไม่ปรากฏอาจยังไม่มีในแผนที่',
    },
    sat: {
      lens: 'ดาวเทียม',
      measured: 'ภาพถ่ายหรือภาพคลื่นของพื้นดิน ตามวันที่เลือก',
      scale: 'ตามกรอบของช่องแผนที่ เลนส์ NASA หยาบมีพิกเซล 250 ม. ขึ้นไป',
      cannot: 'ภาพไม่ใช่การวัดของกรอบ 2 × 2 กม.',
    },
    terrain: {
      lens: 'เส้นชั้นความสูง',
      measured: 'ความสูงจาก Mapzen / AWS Terrain Tiles วาดเป็นเส้นชั้นบนกรอบที่วัด นี่คือข้อมูลความสูง ไม่ใช่การสำรวจ',
      scale: 'ไทล์ที่ซูม 14 ความละเอียดจริงเป็นของแหล่งต้นทาง มักราว 30 ม. (SRTM) และหยาบกว่าในบางพื้นที่ ช่วงเส้นคือค่าน้อยสุดใน 1, 2, 5, 10, 20 หรือ 50 ม. ที่ให้ราว 20 ระดับ การสุ่มไทล์ใหม่ไม่ได้ทำให้แม่นขึ้น ไทล์มาจากปี 2016–2017',
      cannot: 'ไม่ใช่ไลดาร์ ไม่ใช่การสำรวจ และไม่เหมาะกับงานระบายน้ำหรือแบบจำลองน้ำท่วม มีความคลาดใกล้ตึกสูงและชายฝั่ง ช่องว่างคงว่าง',
    },
  },
  zh: {
    figure: {
      lens: '图底',
      measured: '方框内的建筑轮廓：覆盖地面的比例、每平方公里栋数，以及中间那栋的基底面积。有高度记录时，颜色按高度分段。',
      scale: '同一 2 × 2 公里方框，中心或所选，各城尺寸相同；居住街区用 500 × 500 米方框。被边框切到的建筑按一栋计，方框越小影响越大。轮廓来自 Overture Maps 与 OpenStreetMap。',
      cannot: '不能代表整座城市，不能给出没有记录的高度，也不能判断机器描绘的轮廓是否精确。',
    },
    green: {
      lens: '绿地',
      measured: '卫星所见的树木、草地和灌木，以及距半公顷此类绿地 300 米内的建筑数量。',
      scale: '同一方框，来自 ESA WorldCover 2021，10 米分辨率。',
      cannot: '不能统计地图上的公园，不能计入小于一个像素的行道树，也不能说明绿地质量。',
    },
    shade: {
      lens: '日照',
      measured: '阳光到达地面的范围，按小时计，依据已知高度的建筑。',
      scale: '同一方框，按各城当地时钟。',
      cannot: '树木、山体和方框外建筑在此不投影，500 米方框周围 250 米内的建筑除外。没有高度记录的建筑按 4.5 米矮房计，以便投影：这是假定，不是记录。',
    },
    move: {
      lens: '步行',
      measured: '从中心沿地图街道步行可达的范围，以及该步行范围内的日常所需。虚线圆是同一分钟数的直线距离。',
      scale: '以 4.8 公里/小时从 2 × 2 公里方框中心出发。显示至 12 分钟（960 米）。标出 5 分钟与 10 分钟。',
      cannot: '不含山坡、等候过街和未标注的小路。15 分钟为 1,200 米，而此方框从中心到边缘只有 1,000 米，因此止于 12 分钟。',
    },
    syntax: {
      lens: '空间句法',
      measured: '仅由街道布局推演步行如何分布：穿行，以及从周围约 800 米到达一条街需要转几次弯。',
      scale: '同一 2 × 2 公里方框的街道网络。',
      cannot: '这是模型，不是人数统计。所用阈值是本工具自定，并非已公布标准。',
    },
    image: {
      lens: '城市意象',
      measured: '开放地图中，人们用来辨路的道路、边界、区域、节点和地标的替代物。',
      scale: '4 × 4 公里方框。所用 Lynch 阈值是本工具自定，并非 Lynch 原阈值。',
      cannot: '区域是地点，不是边界。广场缺失。未出现的要素可能只是尚未标注。',
    },
    sat: {
      lens: '卫星',
      measured: '所选日期的地面照片或光谱影像。',
      scale: '按窗格取景。粗分辨率 NASA 图层的像素为 250 米或更大。',
      cannot: '影像不是对 2 × 2 公里方框的测量。',
    },
    terrain: {
      lens: '地形等高线',
      measured: '来自 Mapzen / AWS Terrain Tiles 的高程，在测量方框内画成等高线。这是高程数据，不是测量成果。',
      scale: '缩放级别 14 的瓦片。原始分辨率取决于底层来源，常见约 30 米（SRTM），部分地区更粗。等高距取 1、2、5、10、20 或 50 米中能把级数控制在约 20 以内的最小值。重采样不会提高精度。瓦片年代为 2016–2017。',
      cannot: '不是激光雷达，不是测量，也不适用于排水设计或洪水模拟。高层建筑附近和海岸会出现伪差。缺口保持空白。',
    },
  },
}

export function methodNote(lens: FormLens | 'image' | 'sat' | 'terrain' | null, lang: NoteLang): MethodNote {
  const key = lens ?? 'sat'
  return NOTES[lang][key] ?? NOTES.en[key] ?? NOTES.en.sat
}

export const NOTE_LANGS: Array<{ id: NoteLang; label: string; html: string }> = [
  { id: 'en', label: 'EN', html: 'en' },
  { id: 'th', label: 'TH', html: 'th' },
  { id: 'zh', label: '中文', html: 'zh-Hans' },
]
