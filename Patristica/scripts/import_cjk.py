"""
Build the Japanese Kougo-yaku and Korean Revised Version packs + online JSON.

  kougo  口語訳 (Japan Bible Society, NT 1954 / OT 1955). Japanese copyright expired
         1 Jan 2006. Source: CrossWire SWORD module JapKougo 1.1 (2008, from the
         bible.50webs.org OSIS), read with zlib below. It lacks 18 whole chapters, which are
         filled from ja.wikisource history (see KOUGO_FILL). getbible.net's "japkougo" is
         the same module badly converted (it glues verses together): don't use it.
  krv    개역한글판 (Korean Bible Society, 1961). Korean copyright expired 2012.
         Source: ko.wikisource.org/wiki/개역한글판/<book>.

Both are probably still under US copyright (URAA restoration, 95 years from
publication), which is why ja.wikisource blanked the 口語訳. The maintainer accepted
that risk on 2026-11-30. Wording is never edited; only markup is removed.

Run from Patristica/: python scripts/import_cjk.py kougo   (or: krv)
Downloads are cached under temp/, then validated and written by
import_webc.save_edition (same checks, pack schema and JSON layout as the USFM editions).
"""

import html
import io
import os
import re
import sqlite3
import struct
import sys
import time
import urllib.parse
import urllib.request
import zipfile
import zlib

sys.path.insert(0, os.path.dirname(__file__))
from import_webc import save_edition  # noqa: E402

UA = {"User-Agent": "bible-text-importer/1.0"}

# Protestant order, matching BOOKS in src/data/books.ts.
BOOK_ORDER = [
    "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth",
    "1 Samuel", "2 Samuel", "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra",
    "Nehemiah", "Esther", "Job", "Psalms", "Proverbs", "Ecclesiastes", "Song of Solomon",
    "Isaiah", "Jeremiah", "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel", "Amos",
    "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk", "Zephaniah", "Haggai", "Zechariah",
    "Malachi", "Matthew", "Mark", "Luke", "John", "Acts", "Romans", "1 Corinthians",
    "2 Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians", "1 Thessalonians",
    "2 Thessalonians", "1 Timothy", "2 Timothy", "Titus", "Philemon", "Hebrews", "James",
    "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation",
]

KRV_PAGES = [
    "창세기", "출애굽기", "레위기", "민수기", "신명기", "여호수아", "사사기", "룻기", "사무엘상",
    "사무엘하", "열왕기상", "열왕기하", "역대상", "역대하", "에스라", "느헤미야", "에스더", "욥기",
    "시편", "잠언", "전도서", "아가", "이사야", "예레미야", "예레미야애가", "에스겔", "다니엘",
    "호세아", "요엘", "아모스", "오바댜", "요나", "미가", "나훔", "하박국", "스바냐", "학개",
    "스가랴", "말라기", "마태복음", "마가복음", "누가복음", "요한복음", "사도행전", "로마서",
    "고린도전서", "고린도후서", "갈라디아서", "에베소서", "빌립보서", "골로새서", "데살로니가전서",
    "데살로니가후서", "디모데전서", "디모데후서", "디도서", "빌레몬서", "히브리서", "야고보서",
    "베드로전서", "베드로후서", "요한1서", "요한2서", "요한3서", "유다서", "요한계시록",
]


def fetch_bytes(url: str, path: str) -> bytes:
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        print(f"Downloading {url} ...")
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
            data = r.read()
        with open(path, "wb") as f:
            f.write(data)
        time.sleep(0.5)  # be polite to Wikimedia
    with open(path, "rb") as f:
        return f.read()


def fetch(url: str, path: str) -> str:
    return fetch_bytes(url, path).decode("utf-8")


def sword_ztext(zip_bytes: bytes, data_path: str) -> dict:
    """Read a SWORD zText module (BlockType=BOOK, KJV versification) -> {(book, ch, v): raw OSIS}.
    Index layout per testament: [0] module heading, [1] testament heading, then per book a
    book heading, and per chapter a chapter heading followed by its verses."""
    z = zipfile.ZipFile(io.BytesIO(zip_bytes))
    kjv = {}
    with sqlite3.connect("assets/db/bible.db") as core:
        for b, c, v in core.execute("SELECT book, chapter, MAX(verse) FROM bible_verses GROUP BY book, chapter"):
            kjv.setdefault(b, {})[c] = v
    # The core DB splits these one verse longer than SWORD's KJV versification.
    for b, c, v in [("1 Samuel", 20, 42), ("1 Kings", 22, 53), ("3 John", 1, 14), ("Revelation", 12, 17)]:
        kjv[b][c] = v

    out = {}
    for testament, books in (("ot", BOOK_ORDER[:39]), ("nt", BOOK_ORDER[39:])):
        bzs, bzv, bzz = (z.read(f"{data_path}{testament}.{ext}") for ext in ("bzs", "bzv", "bzz"))
        blocks = {}

        def entry(idx):
            blk, off, size = struct.unpack_from("<IIH", bzv, idx * 10)
            if blk not in blocks:
                b_off, b_size, _ = struct.unpack_from("<III", bzs, blk * 12)
                blocks[blk] = zlib.decompress(bzz[b_off:b_off + b_size])
            return blocks[blk][off:off + size].decode("utf-8") if size else ""

        idx = 2
        for book in books:
            idx += 1
            for ch in range(1, len(kjv[book]) + 1):
                idx += 1
                for v in range(1, kjv[book][ch] + 1):
                    out[(book, ch, v)] = entry(idx)
                    idx += 1
        assert idx * 10 == len(bzv), f"{testament}: index has {len(bzv) // 10} slots, layout used {idx}"
    return out


def tidy(text: str) -> str:
    text = html.unescape(text).replace(" ", " ")   # &#x2015; dashes, &nbsp; in both sources
    return re.sub(r"\s+", " ", text).strip()


# ── 口語訳 ────────────────────────────────────────────────────────────────────

# getbible's copy lacks whole chapters. They are filled from the last full ja.wikisource
# revision before the pages were blanked (2023-05) over the US-copyright question.
# Both trace back to the same bible.salterrae.net transcription (domain now expired).
KOUGO_FILL = {
    "Psalms":  ("詩篇(口語訳)", 187713),
    "Proverbs": ("箴言(口語訳)", 115200),
    "Matthew": ("マタイによる福音書 (口語訳)", 194598),
    "John":    ("ヨハネによる福音書 (口語訳)", 192995),
    "Romans":  ("ローマ人への手紙 (口語訳)", 192961),
}
# NT pages mark verses "==== 25:1 ====", OT pages "{{verse|1|1}}".
WS_VERSE = re.compile(r"^(?:=+\s*(\d+):(\d+)\s*=+|\{\{verse\|(\d+)\|(\d+)\}\})$")
SELAH    = re.compile(r"\s*〔[^〕]*セラ〕.*$")   # Selah marker and anything after it (Wikisource drops both)

OSIS_TITLE = re.compile(r"<title[^>]*>.*?</title>", re.S)          # Psalm superscriptions: dropped, as for every edition
OSIS_RUBY  = re.compile(r'<w gloss="[^"]*">([^<]*)</w>')            # furigana: keep the base text
OSIS_SMALL = re.compile(r'<hi type="x-small">\[([^<]*)</hi>')       # "[セラ" printed small -> 〔セラ〕
OSIS_TAG   = re.compile(r"<[^>]+>")


def osis_plain(raw: str) -> str:
    text = OSIS_TITLE.sub("", raw)
    text = OSIS_RUBY.sub(r"\1", text)
    text = OSIS_SMALL.sub(r" 〔\1〕 ", text)
    text = OSIS_TAG.sub("", text)
    assert "<" not in text and ">" not in text, text[:80]
    return tidy(text)


def ws_kougo(wikitext: str) -> dict:
    verses, key = {}, None
    for line in wikitext.splitlines():
        line = line.strip()
        m = WS_VERSE.match(line)
        if m:
            c, v = (m.group(1), m.group(2)) if m.group(1) else (m.group(3), m.group(4))
            key = (int(c), int(v))
            verses[key] = ""
        elif line.startswith("="):
            key = None                       # chapter heading
        elif key and line and not line.startswith(("{{", "[[", "<")):
            verses[key] += " " + line
    return {k: tidy(v) for k, v in verses.items()}


def kougo() -> dict:
    module = fetch_bytes("https://www.crosswire.org/ftpmirror/pub/sword/packages/rawzip/JapKougo.zip",
                         "temp/cjk/JapKougo.zip")
    books, doubled = {name: {} for name in BOOK_ORDER}, []
    for (book, c, v), raw in sword_ztext(module, "modules/texts/ztext/japkougo/").items():
        text = osis_plain(raw)
        # The module repeats some verses verbatim ("A A", e.g. most of Proverbs 20): a transcription
        # slip, collapsed here. Wikisource's independent copy has each verse once.
        half = text[:len(text) // 2].strip()
        if half and text == f"{half} {half}":
            text = half
            doubled.append(f"{book} {c}:{v}")
        if text:
            books[book][(c, v)] = text
    print(f"Collapsed {len(doubled)} verses the module repeats verbatim: {doubled}")

    for name, (title, revid) in KOUGO_FILL.items():
        ws = ws_kougo(fetch(f"https://ja.wikisource.org/w/index.php?oldid={revid}&action=raw",
                            f"temp/cjk/kougo_ws/{revid}.txt"))
        have = {c for c, _ in books[name]}
        filled = sorted({c for c, _ in ws} - have)
        # The two copies must agree where they overlap, or the fill isn't the same text.
        # Neither is pristine: Wikisource drops Psalm "Selah" (and any text after it) and
        # modernised some spellings; getbible has a few edits of its own. Hence getbible is
        # the base and Wikisource only fills whole missing chapters (Ps 130-139 have no Selah).
        shared = [k for k in ws if k[0] in have and k in books[name]]
        same = sum(SELAH.sub("", ws[k]) == SELAH.sub("", books[name][k]) for k in shared)
        # ~94-99% identical verse-for-verse: same text, with Wikisource's spelling modernisations.
        assert shared and same / len(shared) > 0.93, f"{name}: sources agree on only {same}/{len(shared)}"
        for k, text in ws.items():
            if k[0] in filled:
                books[name][k] = text
        print(f"{name}: filled chapters {filled} from {title} rev {revid} (sources agree {same}/{len(shared)})")
    return books


# ── 개역한글판 ─────────────────────────────────────────────────────────────────

CHAPTER_HEAD = re.compile(r"^==\s*(\d+)\s*[장편]\s*==\s*$")
# {{절|1|1}} first verse, {{절||5}} later verses, {{절|2|}} opens chapter 2 at verse 1.
VERSE_LINE   = re.compile(r"^\{\{절\|(\d*)\|(\d*)(?:-(\d+))?\}\}\s*(.*)$")
LINK         = re.compile(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]")
REF          = re.compile(r"<ref[^>/]*(?:/>|>.*?</ref>)", re.S)
TAG          = re.compile(r"<[^>]+>")
TEMPLATE     = re.compile(r"\{\{[^{}]*\}\}")


def krv_clean(text: str) -> str:
    text = REF.sub("", text)
    text = LINK.sub(r"\1", text)
    text = TEMPLATE.sub("", text)
    text = TAG.sub("", text).replace("'''", "").replace("''", "")
    return tidy(text)


def krv() -> dict:
    books, ranges = {}, []
    for name, page in zip(BOOK_ORDER, KRV_PAGES):
        url = ("https://ko.wikisource.org/w/index.php?action=raw&title="
               + urllib.parse.quote(f"개역한글판/{page}"))
        wikitext = fetch(url, f"temp/cjk/krv/{BOOK_ORDER.index(name) + 1:02d}.txt")
        verses, chapter, last = {}, None, None
        for line in wikitext.splitlines():
            line = line.strip()
            m = CHAPTER_HEAD.match(line)
            if m:
                chapter, last = int(m.group(1)), None
                continue
            m = VERSE_LINE.match(line)
            if m:
                if m.group(1):
                    chapter = int(m.group(1))
                assert chapter, f"{name}: verse before any chapter: {line[:60]}"
                verse = int(m.group(2)) if m.group(2) else 1
                assert m.group(2) or m.group(1), f"{name}: verse template with no numbers: {line[:60]}"
                last = (chapter, verse)
                assert last not in verses, f"{name} {chapter}:{verse} appears twice"
                if m.group(3):
                    ranges.append(f"{name} {chapter}:{m.group(2)}-{m.group(3)}")
                verses[last] = krv_clean(m.group(4))
            elif last and line and not line.startswith(("{{", "}}", "|", "<div", "[[분류", "==")):
                verses[last] += " " + krv_clean(line)   # verse text wrapped onto a new line
        books[name] = {k: tidy(v) for k, v in verses.items()}
    print(f"KRV verse ranges stored at their first number: {ranges}")
    return books


def main():
    slug = sys.argv[1]
    if slug == "kougo":
        save_edition("kougo", "KOUGO", kougo(), 66, 12)
    elif slug == "krv":
        save_edition("krv", "KRV", krv(), 66, 12)
    else:
        sys.exit("usage: import_cjk.py kougo|krv")


if __name__ == "__main__":
    main()
