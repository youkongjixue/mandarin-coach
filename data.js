// 前鼻音(-n)/ 后鼻音(-ng)训练数据
// 每组都是「最小对立对」:声母 + 声调完全相同,只差韵尾 n / ng,
// 这样才能精准练「区分」能力。
// 字段:
//   n   : 前鼻音字  { hanzi, pinyin, word }   word=含该字的常用词,帮助语音识别命中
//   ng  : 后鼻音字  { hanzi, pinyin, word }
//   tip : 该组的发音要点提示

const NASAL_GROUPS = [
  {
    key: "an_ang",
    label: "an / ang",
    tip: "前鼻音 an:舌尖顶住上齿龈,气流从口腔出。后鼻音 ang:舌根抬起贴软腭,声音在鼻腔后部共鸣,口型更开。",
    pairs: [
      { n: { hanzi: "单", pinyin: "dān", word: "单独" }, ng: { hanzi: "当", pinyin: "dāng", word: "当然" } },
      { n: { hanzi: "山", pinyin: "shān", word: "山峰" }, ng: { hanzi: "商", pinyin: "shāng", word: "商量" } },
      { n: { hanzi: "反", pinyin: "fǎn", word: "反对" }, ng: { hanzi: "仿", pinyin: "fǎng", word: "模仿" } },
      { n: { hanzi: "谈", pinyin: "tán", word: "谈话" }, ng: { hanzi: "堂", pinyin: "táng", word: "课堂" } },
      { n: { hanzi: "兰", pinyin: "lán", word: "兰花" }, ng: { hanzi: "郎", pinyin: "láng", word: "新郎" } },
      { n: { hanzi: "干", pinyin: "gān", word: "干净" }, ng: { hanzi: "钢", pinyin: "gāng", word: "钢铁" } },
      { n: { hanzi: "看", pinyin: "kàn", word: "看见" }, ng: { hanzi: "抗", pinyin: "kàng", word: "抵抗" } },
      { n: { hanzi: "班", pinyin: "bān", word: "上班" }, ng: { hanzi: "帮", pinyin: "bāng", word: "帮忙" } }
    ]
  },
  {
    key: "en_eng",
    label: "en / eng",
    tip: "前鼻音 en:舌尖抵上齿龈,口型偏闭。后鼻音 eng:舌根后缩抬高,鼻腔共鸣明显,像把声音送到后脑勺。",
    pairs: [
      { n: { hanzi: "真", pinyin: "zhēn", word: "真的" }, ng: { hanzi: "争", pinyin: "zhēng", word: "争论" } },
      { n: { hanzi: "陈", pinyin: "chén", word: "陈旧" }, ng: { hanzi: "成", pinyin: "chéng", word: "成功" } },
      { n: { hanzi: "身", pinyin: "shēn", word: "身体" }, ng: { hanzi: "生", pinyin: "shēng", word: "生活" } },
      { n: { hanzi: "分", pinyin: "fēn", word: "分开" }, ng: { hanzi: "风", pinyin: "fēng", word: "风景" } },
      { n: { hanzi: "奔", pinyin: "bēn", word: "奔跑" }, ng: { hanzi: "崩", pinyin: "bēng", word: "崩溃" } },
      { n: { hanzi: "跟", pinyin: "gēn", word: "跟随" }, ng: { hanzi: "耕", pinyin: "gēng", word: "耕地" } },
      { n: { hanzi: "盆", pinyin: "pén", word: "花盆" }, ng: { hanzi: "朋", pinyin: "péng", word: "朋友" } },
      { n: { hanzi: "闷", pinyin: "mèn", word: "闷热" }, ng: { hanzi: "梦", pinyin: "mèng", word: "梦想" } }
    ]
  },
  {
    key: "in_ing",
    label: "in / ing",
    tip: "前鼻音 in:发完 i 后舌尖抵上齿龈收音。后鼻音 ing:发完 i 后舌根抬起,鼻音拖长一点,如「英」要有明显鼻腔回响。",
    pairs: [
      { n: { hanzi: "林", pinyin: "lín", word: "树林" }, ng: { hanzi: "灵", pinyin: "líng", word: "灵活" } },
      { n: { hanzi: "民", pinyin: "mín", word: "人民" }, ng: { hanzi: "明", pinyin: "míng", word: "明天" } },
      { n: { hanzi: "心", pinyin: "xīn", word: "心情" }, ng: { hanzi: "星", pinyin: "xīng", word: "星星" } },
      { n: { hanzi: "信", pinyin: "xìn", word: "相信" }, ng: { hanzi: "姓", pinyin: "xìng", word: "姓名" } },
      { n: { hanzi: "金", pinyin: "jīn", word: "黄金" }, ng: { hanzi: "京", pinyin: "jīng", word: "北京" } },
      { n: { hanzi: "亲", pinyin: "qīn", word: "亲人" }, ng: { hanzi: "青", pinyin: "qīng", word: "青年" } },
      { n: { hanzi: "因", pinyin: "yīn", word: "因为" }, ng: { hanzi: "英", pinyin: "yīng", word: "英雄" } },
      { n: { hanzi: "宾", pinyin: "bīn", word: "宾馆" }, ng: { hanzi: "兵", pinyin: "bīng", word: "士兵" } },
      { n: { hanzi: "进", pinyin: "jìn", word: "进步" }, ng: { hanzi: "净", pinyin: "jìng", word: "干净" } }
    ]
  }
];

// 句子 / 绕口令:前后鼻音混合,练连续语流里的区分
const SENTENCES = [
  { text: "红凤凰,粉凤凰,红粉凤凰花凤凰。", focus: "ang 后鼻音密集" },
  { text: "门前一群人,人人有精神。", focus: "en / in / ing 混合" },
  { text: "陈家种橙,程家种藤;陈家的橙撑断了程家的藤。", focus: "en / eng 对比" },
  { text: "今年银行新来了一名年轻人。", focus: "in / ing / an 混合" },
  { text: "蓝天上,白云飘,房前栽满兰花草。", focus: "an / ang 对比" },
  { text: "心里想着新项目,星期一就要交方案。", focus: "in / ing / ang 混合(路演场景)" },
  { text: "本轮增长稳健,盈利能力持续提升。", focus: "en / eng / in / ing(路演用语)" },
  { text: "今年成长动能强劲,长期价值清晰明确。", focus: "en / eng / ang / ing(路演用语)" }
];
