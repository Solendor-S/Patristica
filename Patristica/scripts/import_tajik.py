"""
Tajik Bible (Kitobi Muqaddas 1992, Bachaev, Institute for Bible Translation, Stockholm) ->
translation pack + online JSON. Promised on GitHub issue #2.

Licence: CC BY-NC-ND 4.0. Patristica is free with no ads (NC), and the wording is never edited
(ND): only markup, cross-reference markers and section headings are dropped, and verses are
renumbered. CC 4.0 allows sharing the work "in part" and format changes.

Source: IBT's own EPUB (osis-converters output, one <span id="v_Book.C.V"> per verse).
It uses Russian Synodal versification (Psalms in LXX numbering, Job 40-41, Rom 14:24-26, ...);
the app is KJV-numbered, so verses go Synodal -> Original -> English via the Paratext
rsc.vrs / eng.vrs maps (SIL libpalaso, MIT). Psalm titles land on verse 0 and are folded
into verse 1. A Synodal verse that spans two English verses is stored at the first one.

Run from Patristica/: python scripts/import_tajik.py
Outputs: temp/packs/tgk.db, data/online/tgk/<Book>/<chapter>.json
"""
import html
import os
import re
import sqlite3
import sys
import urllib.request
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from import_webc import CORE_DB, USFM_TO_BOOK, fetch_zip, write_chapters  # noqa: E402

EPUB_URL = "https://ibtrussia.org/sites/default/files/ebm/ebook/657c9akuv/tgk_cyrillic_compilation.epub"
VRS_URL = "https://raw.githubusercontent.com/sillsdev/libpalaso/master/SIL.Scripture/Resources/{}.vrs.txt"
SLUG, CODE = "tgk", "TGK"

OSIS_TO_USFM = {
    "Gen": "GEN", "Exod": "EXO", "Lev": "LEV", "Num": "NUM", "Deut": "DEU", "Josh": "JOS",
    "Judg": "JDG", "Ruth": "RUT", "1Sam": "1SA", "2Sam": "2SA", "1Kgs": "1KI", "2Kgs": "2KI",
    "1Chr": "1CH", "2Chr": "2CH", "Ezra": "EZR", "Neh": "NEH", "Esth": "EST", "Job": "JOB",
    "Ps": "PSA", "Prov": "PRO", "Eccl": "ECC", "Song": "SNG", "Isa": "ISA", "Jer": "JER",
    "Lam": "LAM", "Ezek": "EZK", "Dan": "DAN", "Hos": "HOS", "Joel": "JOL", "Amos": "AMO",
    "Obad": "OBA", "Jonah": "JON", "Mic": "MIC", "Nah": "NAM", "Hab": "HAB", "Zeph": "ZEP",
    "Hag": "HAG", "Zech": "ZEC", "Mal": "MAL", "Matt": "MAT", "Mark": "MRK", "Luke": "LUK",
    "John": "JHN", "Acts": "ACT", "Rom": "ROM", "1Cor": "1CO", "2Cor": "2CO", "Gal": "GAL",
    "Eph": "EPH", "Phil": "PHP", "Col": "COL", "1Thess": "1TH", "2Thess": "2TH", "1Tim": "1TI",
    "2Tim": "2TI", "Titus": "TIT", "Phlm": "PHM", "Heb": "HEB", "Jas": "JAS", "1Pet": "1PE",
    "2Pet": "2PE", "1John": "1JN", "2John": "2JN", "3John": "3JN", "Jude": "JUD", "Rev": "REV",
}

ANCHOR = re.compile(r'<span id="v_([A-Za-z0-9]+)\.(\d+)\.(\d+)"[^>]*></span>')
DROP = [
    re.compile(r'<div class="xsl-footnote-section">.*', re.S),         # footnotes: always at file end
    re.compile(r"<h(\d)\b.*?</h\1>", re.S),                             # chapter/section headings
    re.compile(r'<div class="xsl-inline-toc">.*?</ul></div></div>', re.S),
    re.compile(r'<div[^>]*class="xsl-toc-entry"[^>]*>.*?</div>', re.S),
    re.compile(r'<sup class="xsl-verse-number">\d+</sup>'),
    re.compile(r'<span class="xsl-chapter-number\d?">\d+</span>'),
    re.compile(r"<sup[^>]*>\s*<a[^>]*osis-note[^>]*>.*?</a>\s*</sup>", re.S),  # "+" cross-ref marker
]
MAP_LINE = re.compile(r"^(\w{3}) (\d+):(\d+)(?:-(\d+))? = (\w{3}) (\d+):(\d+)(?:-(\d+))?\s*$")


def parse_epub(path: str) -> dict:
    """{(usfm, chapter, verse): text} in the source's own (Synodal) numbering."""
    verses = {}
    with zipfile.ZipFile(path) as z:
        for name in sorted(z.namelist()):
            if not re.search(r"xhtml/TJIBT_[A-Za-z0-9]+(_split_\d+)?\.xhtml$", name):
                continue
            body = z.read(name).decode("utf-8")
            for rx in DROP:
                body = rx.sub("", body)
            parts = ANCHOR.split(body)  # [pre, book, c, v, text, book, c, v, text, ...]
            for i in range(1, len(parts), 4):
                text = html.unescape(re.sub(r"<[^>]+>", " ", parts[i + 3]))
                text = re.sub(r"\s+", " ", text).strip()
                key = (OSIS_TO_USFM[parts[i]], int(parts[i + 1]), int(parts[i + 2]))
                assert key not in verses, f"duplicate {key}"
                verses[key] = text
    return verses


def load_vrs(name: str) -> tuple[dict, list]:
    """({(book, chapter): last verse}, [((book, c, v), (book, c, v) in Original numbering)]).
    Pairs, not a dict: "PSA 51:0 = PSA 51:1-2" maps one verse to two, and both directions matter."""
    with urllib.request.urlopen(VRS_URL.format(name), timeout=60) as r:
        lines = r.read().decode("utf-8-sig").splitlines()
    counts, mapping = {}, []
    for line in lines:
        line = line.split("#", 1)[0].strip()
        m = MAP_LINE.match(line)
        if m:
            b1, c1, v1, e1, b2, c2, v2, e2 = m.groups()
            lhs = [(b1, int(c1), v) for v in range(int(v1), int(e1 or v1) + 1)]
            rhs = [(b2, int(c2), v) for v in range(int(v2), int(e2 or v2) + 1)]
            if len(lhs) == len(rhs):
                mapping += zip(lhs, rhs)
            else:  # one-to-many either way
                mapping += [(a, b) for a in lhs for b in rhs]
        elif line and "=" not in line and re.match(r"^\w{3} \d+:\d+", line):
            book, *chs = line.split()
            for ch in chs:
                c, v = ch.split(":")
                counts[(book, int(c))] = int(v)
    return counts, mapping


def main():
    epub = os.path.join("temp", "tgk.epub")
    fetch_zip(EPUB_URL, epub)
    src = parse_epub(epub)

    rsc_counts, rsc_pairs = load_vrs("rsc")
    _, eng_pairs = load_vrs("eng")
    def pick(pairs):  # a verse spanning several targets lands on the first that isn't a title (v0)
        out = {}
        for src_ref, dst in pairs:
            if src_ref not in out or (out[src_ref][2] == 0 and dst[2] != 0):
                out[src_ref] = dst
        return out
    rsc_to_org = pick(rsc_pairs)
    org_to_eng = pick((o, e) for e, o in eng_pairs)
    # IBT's Ps 89:1 is title + "Lord, thou hast been our dwelling place", not title only as rsc.vrs
    # assumes, so its Ps 89 is the Hebrew Ps 90 verse for verse.
    for v in range(0, 18):
        rsc_to_org[("PSA", 89, v)] = ("PSA", 90, v)

    # The source must really be Synodal, chapter for chapter, or the remap is wrong.
    got = {}
    for b, c, v in src:
        got[(b, c)] = max(got.get((b, c), 0), v)
    off = {k: (n, rsc_counts.get(k)) for k, n in got.items() if rsc_counts.get(k) != n}
    print(f"chapters whose last verse differs from rsc.vrs: {len(off)} {sorted(off.items())[:20]}")
    assert len(off) < 15, "source isn't Synodal-numbered"

    out, titles = {}, 0
    for ref, text in sorted(src.items(), key=lambda kv: (list(OSIS_TO_USFM.values()).index(kv[0][0]), kv[0][1], kv[0][2])):
        org = rsc_to_org.get(ref, ref)
        b, c, v = org_to_eng.get(org, org)
        if v == 0:  # Psalm title: fold into verse 1 rather than drop, so no wording is ever lost (ND)
            titles, v = titles + 1, 1
        key = (USFM_TO_BOOK[b], c, v)
        out[key] = f"{out[key]} {text}" if key in out else text  # Synodal verse split in two

    books = {}
    for (b, c, v), t in out.items():
        assert t and "<" not in t and "+" not in t, f"{b} {c}:{v}: {t[:80]}"
        books.setdefault(b, {})[(c, v)] = t
    assert len(books) == 66, len(books)

    core = sqlite3.connect(CORE_DB)
    kjv = set(core.execute("SELECT book, chapter, verse FROM bible_verses"))
    core.close()
    missing = sorted(kjv - set(out))
    extra = sorted(set(out) - kjv)

    pack = os.path.join("temp", "packs", f"{SLUG}.db")
    if os.path.exists(pack):
        os.remove(pack)
    db = sqlite3.connect(pack)
    db.execute("""CREATE TABLE bible_translations (
        translation TEXT NOT NULL, book TEXT NOT NULL, chapter INTEGER NOT NULL, verse INTEGER NOT NULL,
        text TEXT NOT NULL, PRIMARY KEY (translation, book, chapter, verse))""")
    db.executemany("INSERT INTO bible_translations VALUES (?,?,?,?,?)",
                   [(CODE, b, c, v, t) for (b, c, v), t in out.items()])
    db.commit()
    db.execute("VACUUM")
    db.close()
    files = sum(write_chapters(f"data/online/{SLUG}/{b}", vs) for b, vs in books.items())

    print(f"{len(src)} source verses -> {len(out)} verses, {titles} Psalm titles folded into verse 1, {files} chapter files")
    print(f"{pack}: {os.path.getsize(pack) / 1048576:.1f} MB")
    print(f"KJV verses not in this edition ({len(missing)}): {missing[:40]}")
    print(f"Verses the KJV lacks ({len(extra)}): {extra[:40]}")
    for ref in [("Genesis", 1, 1), ("Psalms", 23, 1), ("Malachi", 4, 6), ("Romans", 16, 27), ("John", 3, 16)]:
        print(ref, out.get(ref, "MISSING")[:70])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
