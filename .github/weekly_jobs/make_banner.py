"""지난 주차 배너에서 주차 글자만 바꿔 새 배너를 만든다 (대표 배너가 아직 없을 때 임시용).
사용: python3 make_banner.py 원본.jpg "2026년 12월 4주" "신규간호사 채용공고" 저장.jpg"""
import sys, os
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont

FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "Jua-Regular.ttf")


def make(src, line1, line2, out):
    im = cv2.imread(src); h, w = im.shape[:2]
    reg = im[:, : int(w * 0.68)]
    gray = cv2.cvtColor(reg, cv2.COLOR_BGR2GRAY)
    dark = (gray < 90).astype(np.uint8)
    ys, xs = np.where(dark)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    mask = np.zeros((h, w), np.uint8)
    mask[: reg.shape[0], : reg.shape[1]] = cv2.dilate(dark, np.ones((9, 9), np.uint8))
    clean = cv2.inpaint(im, mask, 7, cv2.INPAINT_TELEA)
    img = Image.fromarray(cv2.cvtColor(clean, cv2.COLOR_BGR2RGB))
    d = ImageDraw.Draw(img)
    lh = (y1 - y0) / 2.15
    size = int(lh * 1.05)
    while True:
        f = ImageFont.truetype(FONT, size)
        if max(d.textlength(line1, font=f), d.textlength(line2, font=f)) <= (x1 - x0) * 1.05 or size < 10: break
        size -= 1
    sw = max(2, size // 14)
    rows = np.where(dark.sum(1) > 0)[0]
    cut = rows[np.argmax(np.diff(rows))] + 1          # 두 줄 사이 빈 곳
    for t, (a, b) in zip((line1, line2), ((y0, cut), (cut, y1))):
        r = rows[(rows >= a) & (rows <= b)]
        cy = (r.min() + r.max()) / 2
        d.text((x0, cy), t, font=f, fill=(20, 20, 20), stroke_width=sw, stroke_fill=(255, 255, 255), anchor="lm")
    img.save(out, quality=92)


if __name__ == "__main__":
    make(*sys.argv[1:5])
