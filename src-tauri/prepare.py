"""EXE에 넣을 웹 화면(www)과 글꼴 목록(fonts.css)을 만든다. 사용: python prepare.py <작업 폴더>"""
import re, shutil, sys
from pathlib import Path
from PIL import ImageFont

web, work = Path(__file__).resolve().parent.parent, Path(sys.argv[1])
www, fonts = web / "src-tauri" / "www", work / "offline" / "fonts"
css = ['@font-face{font-family:"Pretendard";font-weight:45 920;src:url("PretendardVariable.woff2") format("woff2")}']
fams = set()
for f in sorted(fonts.glob("*.ttf")):
    ft = ImageFont.truetype(str(f), 20)
    fam = {"Nanum Pen": "Nanum Pen Script"}.get(ft.getname()[0], ft.getname()[0])
    fams.add(fam)
    wt = "100 900"
    if "wght" in f.name:
        ax = [a for a in ft.get_variation_axes() if a["maximum"] >= 400]
        wt = f'{int(ax[-1]["minimum"])} {int(ax[-1]["maximum"])}'
    elif not fam.startswith(("Gaegu", "Gowun")):
        wt = "400"
    it = "italic" if "-Italic" in f.name else "normal"
    css.append(f'@font-face{{font-family:"{fam}";font-style:{it};font-weight:{wt};font-display:block;src:url("{f.name}")}}')
(fonts / "fonts.css").write_text("\n".join(css), encoding="utf-8")

if www.exists():
    shutil.rmtree(www)
www.mkdir(parents=True)
for d in ("css", "js", "icons"):
    shutil.copytree(web / d, www / d)
shutil.copy(web / "src-tauri/desk/desk.js", www / "js/desk.js")
h = (web / "index.html").read_text(encoding="utf-8")
want = {x.replace("+", " ") for x in re.findall(r"family=([A-Za-z0-9+]+)", h)}
missing = want - fams
if missing:
    sys.exit(f"같이 넣을 글꼴이 없어요: {sorted(missing)}")
h = re.sub(r'<link rel="(?:manifest|preconnect)"[^>]*>\s*', "", h)
h = re.sub(r'<link rel="stylesheet" href="https://[^>]*>\s*', "", h)
h = h.replace('<link rel="stylesheet" href="css/app.css">', '<link rel="stylesheet" href="http://w4k.localhost/fonts/fonts.css">\n<link rel="stylesheet" href="css/app.css">\n<script src="js/desk.js"></script>')
assert "https://" not in h and "desk.js" in h
(www / "index.html").write_text(h, encoding="utf-8")
print("www 준비 완료,", len(css), "글꼴")
