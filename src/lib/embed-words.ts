/** The embed's words in Thai and Chinese (/embed?…&lang=th|zh). The key is the
 *  English; anywhere else, and for anything missing, the English stands. */
export type EmbedLang = 'en' | 'th' | 'zh'

const WORDS: Record<string, [th: string, zh: string]> = {
  Satellite: ['ดาวเทียม', '卫星'], 'Figure-ground': ['รูป-พื้น', '图底'], Green: ['สีเขียว', '绿地'], Sun: ['แดด-เงา', '日照'],
  Walking: ['การเดิน', '步行'], 'City image': ['ภาพเมือง', '城市意象'], 'Space syntax': ['โครงข่ายถนน', '空间句法'],
  Through: ['ทางผ่าน', '穿行'], To: ['ปลายทาง', '到达'], min: ['นาที', '分钟'],
  'Built on': ['พื้นที่อาคาร', '建筑覆盖'], 'of area': ['ของพื้นที่', '占面积'], Buildings: ['อาคาร', '建筑'], 'per km²': ['ต่อ ตร.กม.', '每平方公里'],
  Typical: ['ขนาดทั่วไป', '典型建筑'], 'm² footprint': ['ตร.ม.', '平方米基底'],
  'In {n} min': ['ใน {n} นาที', '{n} 分钟内'], ring: ['ของรัศมี', '占圆范围'], Detour: ['ทางอ้อม', '绕行系数'], 'vs line': ['เทียบเส้นตรง', '对直线'],
  Stops: ['ป้ายรถ', '车站'], mapped: ['ในแผนที่', '已标注'], Live: ['สด', '实时'], 'no open feed': ['ไม่มีข้อมูลเปิด', '无公开数据'],
  Transit: ['ขนส่ง', '公交'], Bikes: ['จักรยาน', '单车'], 'Free taxis': ['แท็กซี่ว่าง', '空出租车'], 'feed not working': ['ข้อมูลขัดข้อง', '数据中断'],
  now: ['ขณะนี้', '当前'], 'docked now': ['จอดอยู่', '在桩'], 'no docks here': ['ไม่มีจุดจอด', '此处无站点'], 'reported now': ['รายงานขณะนี้', '当前上报'],
  'Busiest 10%': ['10% ที่คนผ่านมากสุด', '最繁忙 10%'], 'of walking': ['ของการเดิน', '步行量'], Turning: ['การเลี้ยว', '转向'], 'right angles': ['มุมฉาก', '个直角'],
  'In reach': ['เข้าถึงได้', '可达'], Measured: ['ที่วัด', '已测'], 'street pieces': ['ช่วงถนน', '段街道'],
  'In shade': ['ในร่ม', '阴影'], Night: ['กลางคืน', '夜间'], 'sun is down': ['ดวงอาทิตย์ตกแล้ว', '太阳已落'], 'few heights': ['ข้อมูลความสูงน้อย', '高度数据少'],
  'open ground': ['ของที่โล่ง', '占空地'], 'Sun height': ['มุมแดด', '太阳高度'], 'above horizon': ['เหนือขอบฟ้า', '高于地平线'],
  'Sun from': ['แดดมาจาก', '太阳方位'], compass: ['ทิศ', '方向'], Heights: ['ความสูง', '建筑高度'], known: ['ที่ทราบ', '已知'],
  Trees: ['ต้นไม้', '树木'], 'Near green': ['ใกล้พื้นที่สีเขียว', '邻近绿地'], buildings: ['ของอาคาร', '建筑'], Water: ['แหล่งน้ำ', '水体'],
  // Plain names for the figures, used by the embed only (see PLAIN).
  'Top 10% of streets': ['ถนน 10% ที่พลุกพล่านสุด', '最繁忙的 10% 街道'], 'of all walking': ['ของการเดินทั้งหมด', '占全部步行量'],
  'Turns to get around': ['ต้องเลี้ยวกี่ครั้ง', '出行要转几次弯'], '90° turns, average': ['เลี้ยว 90° เฉลี่ย', '个直角弯（平均）'],
  'Average reach': ['ระยะเข้าถึงเฉลี่ย', '平均可达'], 'street sections': ['ช่วงถนน', '段街道'],
  'Streets studied': ['ถนนที่ศึกษา', '研究的街道'],
  'Land with buildings': ['ที่ดินที่มีอาคาร', '建有房屋的土地'], 'of this square': ['ของกรอบนี้', '占方框'],
  'Typical building': ['อาคารทั่วไป', '典型建筑'], 'm² on the ground': ['ตร.ม. บนพื้นดิน', '平方米占地'],
  'Green land': ['พื้นที่สีเขียว', '绿地'], '{n}-min walk covers': ['เดิน {n} นาที ไปได้', '步行 {n} 分钟可达'], 'of the full circle': ['ของวงรัศมีเต็ม', '占整圆'],
  'Walking detour': ['เดินอ้อมแค่ไหน', '步行绕路'], 'times a straight line': ['เท่าของเส้นตรง', '倍直线距离'],
  'Transit stops': ['ป้ายขนส่ง', '公交站点'], 'on the map': ['ในแผนที่', '地图标注'], 'Near green space': ['ใกล้พื้นที่สีเขียว', '靠近绿地'],
  '{o} of {of}': ['อันดับ {o}/{of}', '第 {o}/{of} 名'],
  '2 × 2 km': ['2 × 2 กม.', '2 × 2 公里'], N: ['เหนือ', '北'], NE: ['ตอ.เหนือ', '东北'], E: ['ตะวันออก', '东'], SE: ['ตอ.ใต้', '东南'],
  S: ['ใต้', '南'], SW: ['ตต.ใต้', '西南'], W: ['ตะวันตก', '西'], NW: ['ตต.เหนือ', '西北'],
  central: ['ใจกลาง', '中心'], chosen: ['ที่เลือก', '所选'], there: ['เวลาท้องถิ่น', '当地时间'], 'rank among {n} cities': ['อันดับจาก {n} เมือง', '在 {n} 个城市中排名'],
  // The line under the map.
  'Reading map data…': ['กำลังอ่านข้อมูลแผนที่…', '正在读取地图数据…'],
  'No data came back.': ['ไม่ได้รับข้อมูล', '未获取到数据。'],
  '{p}% traced by machine.': ['{p}% วาดด้วยเครื่อง', '{p}% 由机器描绘。'], 'No land cover data.': ['ไม่มีข้อมูลสิ่งปกคลุมดิน', '无地表覆盖数据。'],
  'Heights for {a} of {b} buildings ({c} estimated), the rest flat.': ['ทราบความสูง {a} จาก {b} อาคาร (ประมาณ {c}) ที่เหลือแสดงราบ', '{b} 栋建筑中 {a} 栋有高度（其中 {c} 栋为估算），其余按平面显示。'],
  'Heights for {a} of {b} buildings, the rest flat.': ['ทราบความสูง {a} จาก {b} อาคาร ที่เหลือแสดงราบ', '{b} 栋建筑中 {a} 栋有高度，其余按平面显示。'],
  'Too few heights here to give a shade figure.': ['ข้อมูลความสูงน้อยเกินไป จึงไม่แสดงตัวเลขร่มเงา', '高度数据太少，无法给出阴影数值。'],
  '{a} of {b} buildings have a height, {c} of them estimated.': ['{a} จาก {b} อาคารมีความสูง โดยเป็นค่าประมาณ {c}', '{b} 栋建筑中 {a} 栋有高度，其中 {c} 栋为估算。'],
  '{a} of {b} buildings have a height.': ['{a} จาก {b} อาคารมีความสูง', '{b} 栋建筑中 {a} 栋有高度。'],
  'The other {a}, grey, are assumed to be low houses of {n} m.': ['อีก {a} อาคาร (สีเทา) ถือเป็นบ้านเตี้ย {n} ม.', '其余 {a} 栋（灰色）按 {n} 米矮房计。'],
  'Trees, hills and buildings outside the square are left out.': ['ไม่รวมต้นไม้ เนินเขา และอาคารนอกกรอบ', '未计树木、山体和方框外建筑。'],
  'Amber: reached on foot. Grey: not reached in time. Ring: with nothing in the way. Small circles: stops.': ['สีอำพัน: เดินถึง สีเทา: เดินไม่ทัน วงประ: ระยะถ้าไม่มีสิ่งกีดขวาง วงเล็ก: ป้ายรถ', '琥珀色：步行可达。灰色：时间内不可达。虚线圆：无阻挡时的范围。小圆点：车站。'],
  'White or black dots: buses, trams.': ['จุดขาวหรือดำ: รถเมล์ รถราง', '白点或黑点：公交、电车。'],
  'White or black dots: bikes to hire.': ['จุดขาวหรือดำ: จักรยานให้เช่า', '白点或黑点：可租单车。'],
  'White or black dots: free taxis.': ['จุดขาวหรือดำ: แท็กซี่ว่าง', '白点或黑点：空出租车。'],
  'A model, not a count: dots walk the ways with the least turning, about 800 m.': ['เป็นแบบจำลอง ไม่ใช่การนับคน: จุดเดินตามเส้นทางที่เลี้ยวน้อยสุด ราว 800 ม.', '这是模型，不是实测：圆点沿转向最少的路线行走，约 800 米。'],
  'A model, not a count. Colour: how little turning leads to a street from about 800 m around. Dots still walk through.': ['เป็นแบบจำลอง ไม่ใช่การนับคน สี: ถนนที่ไปถึงได้โดยเลี้ยวน้อยจากรอบ 800 ม. จุดยังแสดงการเดินผ่าน', '这是模型，不是实测。颜色：从周围约 800 米到达该街道所需转向越少越亮。圆点仍表示穿行。'],
  'Dark: trees. Light: grass, shrubs. ESA 2021. No building outlines.': ['สีเข้ม: ต้นไม้ สีอ่อน: หญ้าและพุ่มไม้ ESA 2021 ไม่มีข้อมูลอาคาร', '深色：树木。浅色：草地、灌木。ESA 2021。无建筑轮廓。'],
  'Dark: trees. Light: grass, shrubs. Near: 300 m from 0.5 ha of green. ESA 2021, Overture Maps.': ['สีเข้ม: ต้นไม้ สีอ่อน: หญ้าและพุ่มไม้ ใกล้: ภายใน 300 ม. จากพื้นที่สีเขียว 0.5 เฮกตาร์ ESA 2021, Overture Maps', '深色：树木。浅色：草地、灌木。邻近：距 0.5 公顷绿地 300 米内。ESA 2021、Overture Maps。'],
  'Building heights: {a} recorded, {b} estimated, {c} unknown and drawn flat. This 2 × 2 km. Overture Maps, {d}.': ['ความสูงอาคาร: บันทึกไว้ {a} ประมาณ {b} ไม่ทราบ {c} (แสดงราบ) พื้นที่ 2 × 2 กม. นี้ Overture Maps {d}', '建筑高度：实录 {a}，估算 {b}，未知 {c}（按平面显示）。本 2 × 2 公里。Overture Maps，{d}。'],
  'Reading building outlines…': ['กำลังอ่านข้อมูลอาคาร…', '正在读取建筑轮廓…'],
  'No building outlines came back. Terrain only.': ['ไม่ได้รับข้อมูลอาคาร แสดงเฉพาะภูมิประเทศ', '未获取到建筑轮廓，仅显示地形。'],
  Retry: ['ลองใหม่', '重试'], 'Try again': ['ลองอีกครั้ง', '再试一次'], 'Views of {name}': ['มุมมองของ{name}', '{name} 的视图'], Ground: ['พื้น', '底图'], 'On top': ['ชั้นซ้อน', '叠加层'],
  'Minutes of walking': ['เวลาเดิน (นาที)', '步行分钟数'], 'Hour of the day': ['ชั่วโมงของวัน', '一天中的时刻'], 'Movement read as': ['อ่านการสัญจรแบบ', '移动解读方式'],
  // City image.
  Paths: ['เส้นทาง', '道路'], Edges: ['ขอบเขต', '边界'], Districts: ['ย่าน', '区域'], Nodes: ['จุดรวม', '节点'], Landmarks: ['จุดหมายตา', '地标'],
  'In 4 × 4 km: {p} km of paths, {e} km of edges, {d} districts, {n} nodes, {l} landmarks': ['ใน 4 × 4 กม.: เส้นทาง {p} กม. ขอบเขต {e} กม. {d} ย่าน {n} จุดรวม {l} จุดหมายตา', '4 × 4 公里内：道路 {p} 公里，边界 {e} 公里，{d} 个区域，{n} 个节点，{l} 个地标'],
  // MapLibre's own gesture hints.
  'Use ctrl + scroll to zoom the map': ['กด Ctrl ค้างแล้วเลื่อนเพื่อซูม', '按住 Ctrl 滚动缩放地图'],
  'Use ⌘ + scroll to zoom the map': ['กด ⌘ ค้างแล้วเลื่อนเพื่อซูม', '按住 ⌘ 滚动缩放地图'],
  'Use two fingers to move the map': ['ใช้สองนิ้วเลื่อนแผนที่', '用双指移动地图'],
}

export const embedLang = (search: string): EmbedLang => {
  const l = new URLSearchParams(search).get('lang')?.slice(0, 2).toLowerCase()
  return l === 'th' || l === 'zh' ? l : 'en'
}

/** The embed is read by someone who has never seen the tool, so its figures get plain names. */
export const PLAIN: Record<string, string> = {
  'Busiest 10%': 'Top 10% of streets', 'of walking': 'of all walking', Turning: 'Turns to get around', 'right angles': '90° turns, average',
  'In reach': 'Average reach', 'street pieces': 'street sections', Measured: 'Streets studied', 'Built on': 'Land with buildings', 'of area': 'of this square',
  Typical: 'Typical building', 'm² footprint': 'm² on the ground', Green: 'Green land', 'In {n} min': '{n}-min walk covers', ring: 'of the full circle',
  Detour: 'Walking detour', 'vs line': 'times a straight line', Stops: 'Transit stops', mapped: 'on the map', 'Near green': 'Near green space',
}

export const EMBED = typeof location !== 'undefined' && /^\/embed(\.html)?\/?$/.test(location.pathname)

/** This page's language: only the embed page has one other than English. */
export const LANG: EmbedLang = EMBED ? embedLang(location.search) : 'en'

export function say(lang: EmbedLang, english: string, fill: Record<string, string | number> = {}): string {
  const text = (lang !== 'en' && WORDS[english]?.[lang === 'th' ? 0 : 1]) || english
  return text.replace(/\{(\w+)\}/g, (all, k) => String(fill[k] ?? all))
}

export const t = (english: string, fill?: Record<string, string | number>) => say(LANG, english, fill)
