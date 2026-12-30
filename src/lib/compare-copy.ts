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
}

export function copy(lang: EmbedLang, english: string, fill: Record<string, string | number> = {}): string {
  const pair = COPY[english]
  const text = pair && lang === 'th' ? pair[0] : pair && lang === 'zh' ? pair[1] : null
  // The embed speaks more languages than these three: ask its own list next.
  return text === null ? say(lang, english, fill) : text.replace(/\{(\w+)\}/g, (all, k) => String(fill[k] ?? all))
}
