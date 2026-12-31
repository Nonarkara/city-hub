/** New compare strings in English, Thai and Chinese. Missing keys stay English. */
import { say, type EmbedLang } from './embed-words'

const COPY: Record<string, [th: string, zh: string]> = {
  Method: ['วิธีวัด', '方法'],
  GeoJSON: ['GeoJSON', 'GeoJSON'],
  JSON: ['JSON', 'JSON'],
  PNG: ['PNG', 'PNG'],
  'Walked at 4.8 km/h along streets; the ring is the straight-line reach.': [
    'เดินที่ 4.8 กม./ชม. ตามถนน วงคือระยะเส้นตรง',
    '沿街道以 4.8 公里/小时步行；圆环是直线可达范围。',
  ],
  'The walk stops at 12 minutes: 15 minutes is 1,200 m, and this 2 × 2 km square only holds 1,000 m from the centre to the edge.': [
    'การเดินหยุดที่ 12 นาที: 15 นาทีคือ 1,200 ม. แต่กรอบ 2 × 2 กม. นี้มีเพียง 1,000 ม. จากจุดกลางถึงขอบ',
    '步行止于 12 分钟：15 分钟为 1,200 米，而此 2 × 2 公里方框从中心到边缘只有 1,000 米。',
  ],
  min: ['นาที', '分钟'],
  '5 min': ['5 นาที', '5 分钟'],
  '10 min': ['10 นาที', '10 分钟'],
  '15 min': ['15 นาที', '15 分钟'],
  '{n} of {k}': ['{n} จาก {k}', '{n} / {k}'],
  'none mapped': ['ไม่มีในแผนที่', '地图未标注'],
  'not reached in 12 min': ['ไม่ถึงใน 12 นาที', '12 分钟内未到达'],
  'Daily needs': ['สิ่งจำเป็นรายวัน', '日常所需'],
  'Shop or market': ['ร้านหรือตลาด', '商店或市场'],
  School: ['โรงเรียน', '学校'],
  'Clinic or pharmacy': ['คลินิกหรือร้านยา', '诊所或药店'],
  Hospital: ['โรงพยาบาล', '医院'],
  Park: ['สวน', '公园'],
  'Transit stop': ['ป้ายขนส่ง', '公交站点'],
  'no height on record': ['ไม่มีความสูงในบันทึก', '无高度记录'],
  'under 8 m': ['ต่ำกว่า 8 ม.', '低于 8 米'],
  '8–16 m': ['8–16 ม.', '8–16 米'],
  '16–32 m': ['16–32 ม.', '16–32 米'],
  '32 m and over': ['32 ม. ขึ้นไป', '32 米及以上'],
  '{n} buildings': ['{n} อาคาร', '{n} 栋建筑'],
  'Reading daily needs…': ['กำลังอ่านสิ่งจำเป็นรายวัน…', '正在读取日常所需…'],
  'Daily needs could not be read.': ['อ่านสิ่งจำเป็นรายวันไม่ได้', '未能读取日常所需。'],
  'Take GeoJSON': ['ดาวน์โหลด GeoJSON', '下载 GeoJSON'],
  'Take PNG': ['ดาวน์โหลด PNG', '下载 PNG'],
  'What this lens measures': ['เลนส์นี้วัดอะไร', '此图层测量什么'],
  Measured: ['สิ่งที่วัด', '测量内容'],
  Scale: ['ขนาด', '尺度'],
  'Cannot say': ['บอกไม่ได้', '不能说明'],
  Contours: ['เส้นชั้น', '等高线'],
  'CAD (DXF)': ['CAD (DXF)', 'CAD (DXF)'],
  Download: ['ดาวน์โหลด', '下载'],
  Cancel: ['ยกเลิก', '取消'],
  'On terrain': ['บนภูมิประเทศ', '贴地形'],
  'Flat base': ['ฐานราบ', '平底'],
  'Terrain data missing': ['ไม่มีข้อมูลภูมิประเทศ', '缺少地形数据'],
  'No contour lines at this interval': ['ไม่มีเส้นชั้นที่ช่วงนี้', '此等高距下没有等高线'],
  'elevation data, not a survey': ['ข้อมูลความสูง ไม่ใช่การสำรวจ', '高程数据，不是测量成果'],
  'CAD file contains mapped data only.': ['ไฟล์ CAD มีเฉพาะข้อมูลในแผนที่', 'CAD 文件只含地图数据。'],
  'Terrain does not cover the whole square, so only a flat base is available and the file has no contour lines.': [
    'ภูมิประเทศไม่คลุมทั้งกรอบ จึงใช้ได้เฉพาะฐานราบ และไฟล์ไม่มีเส้นชั้น',
    '地形未覆盖整个方框，因此只能用平底，文件中没有等高线。',
  ],
  'Reading terrain…': ['กำลังอ่านภูมิประเทศ…', '正在读取地形…'],
  'Download remaining layers': ['ดาวน์โหลดชั้นที่เหลือ', '下载其余图层'],
  'Could not build the CAD file.': ['สร้างไฟล์ CAD ไม่ได้', '无法生成 CAD 文件。'],
  Retry: ['ลองอีกครั้ง', '重试'],
  Export: ['ส่งออก', '导出'],
}

export function copy(lang: EmbedLang, english: string, fill: Record<string, string | number> = {}): string {
  const pair = COPY[english]
  const text = pair && lang === 'th' ? pair[0] : pair && lang === 'zh' ? pair[1] : null
  // The embed speaks more languages than these three: ask its own list next.
  return text === null ? say(lang, english, fill) : text.replace(/\{(\w+)\}/g, (all, k) => String(fill[k] ?? all))
}
