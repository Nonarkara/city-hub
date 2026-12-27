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
  central: ['ใจกลาง', '中心'], chosen: ['ที่เลือก', '所选'], there: ['เวลาท้องถิ่น', '当地时间'], 'rank among {n} cities': ['อันดับจาก {n} เมือง', '在 {n} 个城市中排名'],
  // The line under the map.
  'Reading map data…': ['กำลังอ่านข้อมูลแผนที่…', '正在读取地图数据…'],
  'No data came back.': ['ไม่ได้รับข้อมูล', '未获取到数据。'],
  'OpenStreetMap, Overture Maps.': ['OpenStreetMap, Overture Maps', 'OpenStreetMap、Overture Maps。'],
  'Heights for {a} of {b} buildings, the rest flat.': ['ทราบความสูง {a} จาก {b} อาคาร ที่เหลือแสดงราบ', '{b} 栋建筑中 {a} 栋有高度，其余按平面显示。'],
  'Unknown heights are assumed low houses of {n} m. Trees and hills left out.': ['อาคารที่ไม่ทราบความสูงถือเป็นบ้านเตี้ย {n} ม. ไม่รวมต้นไม้และเนินเขา', '高度未知的建筑按 {n} 米矮房计。未计树木和山体。'],
  'Amber: reached on foot. Grey: not reached in time. Small circles: stops.': ['สีอำพัน: เดินถึง สีเทา: เดินไม่ทัน วงเล็ก: ป้ายรถ', '琥珀色：步行可达。灰色：时间内不可达。小圆点：车站。'],
  'A model, not a count: movement along the ways with the least turning.': ['เป็นแบบจำลอง ไม่ใช่การนับคน: การสัญจรตามเส้นทางที่เลี้ยวน้อยสุด', '这是模型，不是实测：沿转向最少的路线移动。'],
  'Dark: trees. Light: grass, shrubs. ESA 2021.': ['สีเข้ม: ต้นไม้ สีอ่อน: หญ้าและพุ่มไม้ ข้อมูล ESA 2021', '深色：树木。浅色：草地、灌木。ESA 2021。'],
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

/** This page's language: only the embed page has one other than English. */
export const LANG: EmbedLang = typeof location !== 'undefined' && /^\/embed(\.html)?\/?$/.test(location.pathname) ? embedLang(location.search) : 'en'

export function say(lang: EmbedLang, english: string, fill: Record<string, string | number> = {}): string {
  const text = (lang !== 'en' && WORDS[english]?.[lang === 'th' ? 0 : 1]) || english
  return text.replace(/\{(\w+)\}/g, (all, k) => String(fill[k] ?? all))
}

export const t = (english: string, fill?: Record<string, string | number>) => say(LANG, english, fill)
