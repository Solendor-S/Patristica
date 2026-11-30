// Japanese book names (新共同訳 / 聖書協会共同訳 naming, the names most Japanese readers know).
// Display only: the English name stays the key everywhere (DB, cache, navigation).
// DRAFT — needs native-speaker review. Unlisted books (Meqabyan, early texts) stay English.

export const BOOK_NAMES_JA: Record<string, string> = {
  // Old Testament
  'Genesis': '創世記', 'Exodus': '出エジプト記', 'Leviticus': 'レビ記', 'Numbers': '民数記',
  'Deuteronomy': '申命記', 'Joshua': 'ヨシュア記', 'Judges': '士師記', 'Ruth': 'ルツ記',
  '1 Samuel': 'サムエル記上', '2 Samuel': 'サムエル記下', '1 Kings': '列王記上', '2 Kings': '列王記下',
  '1 Chronicles': '歴代誌上', '2 Chronicles': '歴代誌下', 'Ezra': 'エズラ記', 'Nehemiah': 'ネヘミヤ記',
  'Esther': 'エステル記', 'Job': 'ヨブ記', 'Psalms': '詩編', 'Proverbs': '箴言',
  'Ecclesiastes': 'コヘレトの言葉', 'Song of Solomon': '雅歌', 'Isaiah': 'イザヤ書', 'Jeremiah': 'エレミヤ書',
  'Lamentations': '哀歌', 'Ezekiel': 'エゼキエル書', 'Daniel': 'ダニエル書', 'Hosea': 'ホセア書',
  'Joel': 'ヨエル書', 'Amos': 'アモス書', 'Obadiah': 'オバデヤ書', 'Jonah': 'ヨナ書',
  'Micah': 'ミカ書', 'Nahum': 'ナホム書', 'Habakkuk': 'ハバクク書', 'Zephaniah': 'ゼファニヤ書',
  'Haggai': 'ハガイ書', 'Zechariah': 'ゼカリヤ書', 'Malachi': 'マラキ書',
  // New Testament
  'Matthew': 'マタイによる福音書', 'Mark': 'マルコによる福音書', 'Luke': 'ルカによる福音書',
  'John': 'ヨハネによる福音書', 'Acts': '使徒言行録', 'Romans': 'ローマの信徒への手紙',
  '1 Corinthians': 'コリントの信徒への手紙一', '2 Corinthians': 'コリントの信徒への手紙二',
  'Galatians': 'ガラテヤの信徒への手紙', 'Ephesians': 'エフェソの信徒への手紙',
  'Philippians': 'フィリピの信徒への手紙', 'Colossians': 'コロサイの信徒への手紙',
  '1 Thessalonians': 'テサロニケの信徒への手紙一', '2 Thessalonians': 'テサロニケの信徒への手紙二',
  '1 Timothy': 'テモテへの手紙一', '2 Timothy': 'テモテへの手紙二', 'Titus': 'テトスへの手紙',
  'Philemon': 'フィレモンへの手紙', 'Hebrews': 'ヘブライ人への手紙', 'James': 'ヤコブの手紙',
  '1 Peter': 'ペトロの手紙一', '2 Peter': 'ペトロの手紙二', '1 John': 'ヨハネの手紙一',
  '2 John': 'ヨハネの手紙二', '3 John': 'ヨハネの手紙三', 'Jude': 'ユダの手紙', 'Revelation': 'ヨハネの黙示録',
  // Deuterocanon / Apocrypha
  'Tobit': 'トビト記', 'Judith': 'ユディト記', 'Wisdom of Solomon': '知恵の書', 'Sirach': 'シラ書',
  'Baruch': 'バルク書', '1 Maccabees': 'マカバイ記一', '2 Maccabees': 'マカバイ記二',
  '3 Maccabees': 'マカバイ記三', '4 Maccabees': 'マカバイ記四',
  'Prayer of Azariah': 'アザルヤの祈り', 'Susanna': 'スザンナ', 'Bel and the Dragon': 'ベルと竜',
  '1 Esdras': 'エズラ記（ギリシア語）', '2 Esdras': 'エズラ記（ラテン語）',
  'Prayer of Manasseh': 'マナセの祈り', 'Psalm 151': '詩編151', '1 Enoch': 'エノク書', 'Jubilees': 'ヨベル書',
}

// Compact forms for tight slots (reader header, cross-ref chips). Books not listed use the full name.
export const BOOK_SHORT_JA: Record<string, string> = {
  'Ecclesiastes': 'コヘレト', '1 Samuel': 'サムエル上', '2 Samuel': 'サムエル下',
  'Matthew': 'マタイ', 'Mark': 'マルコ', 'Luke': 'ルカ', 'John': 'ヨハネ', 'Romans': 'ローマ',
  '1 Corinthians': '一コリント', '2 Corinthians': '二コリント', 'Galatians': 'ガラテヤ',
  'Ephesians': 'エフェソ', 'Philippians': 'フィリピ', 'Colossians': 'コロサイ',
  '1 Thessalonians': '一テサロニケ', '2 Thessalonians': '二テサロニケ',
  '1 Timothy': '一テモテ', '2 Timothy': '二テモテ', 'Titus': 'テトス', 'Philemon': 'フィレモン',
  'Hebrews': 'ヘブライ', 'James': 'ヤコブ', '1 Peter': '一ペトロ', '2 Peter': '二ペトロ',
  '1 John': '一ヨハネ', '2 John': '二ヨハネ', '3 John': '三ヨハネ', 'Jude': 'ユダ', 'Revelation': '黙示録',
  '1 Esdras': 'エズラ（ギ）', '2 Esdras': 'エズラ（ラ）',
}
