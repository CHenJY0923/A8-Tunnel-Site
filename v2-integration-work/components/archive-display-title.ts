const translations: Record<string, string> = {
  "Rabbit Hole": "兔子洞",
  "The Wedding Party": "婚宴",
  "San Fernando Tunnel, S.P.R.R.": "南太平洋铁路圣费尔南多隧道",
  "Torqued Ellipses": "扭曲的椭圆",
  "Line Describing a Cone": "描绘圆锥的线",
  "Corridor Installation (Nick Wilder Installation)": "走廊装置（尼克·怀尔德装置）",
  "Test Site": "试验场",
  "Roden Crater": "罗登火山口",
  "Your blind passenger": "你的盲行旅伴",
  "One-way colour tunnel": "单向色彩隧道",
  "La Caverne du Pont Neuf": "新桥洞穴",
  "Passage": "穿行",
  "The Slide": "滑梯",
  "Breaking through many paper screens": "穿越重重纸屏",
  "Full Circle": "完整的圆",
  "Deep Connections": "深层联结",
  "Install": "安装",
  "Cu Chi Tunnels（古芝地道）": "古芝地道",
  "Burro Schmidt Tunnel（驴子施密特隧道）": "驴子施密特隧道",
  "Freedom Tunnel": "自由隧道",
  "Spirit Tunnel": "灵魂隧道",
  "Priceless": "无价",
  "Tube Shelter Perspective: The Liverpool Street Extension": "地铁避难所透视图：利物浦街延伸段",
  "New York Underground": "纽约地下",
  "The Tube Train": "地铁列车",
  "This Side of Brightness": "光明的这一侧",
  "Labyrinth": "迷宫",
  "The Tunnel Under the World": "世界之下的隧道",
  "Tunnel Vision": "隧道视野",
  "Wall of Oil Barrels—The Iron Curtain": "油桶墙：铁幕",
  "Carceri d’invenzione": "想象的监狱",
  "EXODO": "出走",
  "Echolyse": "回声消解",
  "Tunnel under the Atlantic": "大西洋下的隧道",
  "Cosmic Generator": "宇宙发生器",
  "Your spiral view": "你的螺旋视野",
  "The Light Inside": "内在之光",
  "Mt. Fuji Seen Through a Tunnel": "透过隧道看富士山",
  "Life After Life": "生命之后的生命",
  "越战“Tunnel Rats”": "越战地道鼠",
  "运河隧道 Legging": "运河隧道蹬壁行船",
  "Bourbon Tunnel 多重身份": "波旁隧道的多重身份",
  "Presidio Tunnel Tops 隧道顶公园": "普雷西迪奥隧道顶公园",
  "Noclip 穿模": "穿模",
  "Street View 隧道断点": "街景隧道断点"
};

export function archiveDisplayTitle(title: string): string {
  const clean = title.replace(/[《》〈〉]/g, '').trim();
  if (Object.hasOwn(translations, clean)) return translations[clean];
  // Keep names and abbreviations in Chinese titles. Drop repeated foreign subtitles.
  return /\p{Script=Han}/u.test(clean)
    ? clean.replace(/\s*[（(][A-Za-z][^()（）\p{Script=Han}]*[）)]/gu, '').trim()
    : clean;
}
