#!/usr/bin/env python3
"""널스탐방 사진의 얼굴 위치 찾기 → data/faces.json

널스탐방(인터뷰) 기사 사진은 목록·첫 화면에서 네모·동그라미로 잘려 보입니다.
이 스크립트가 사진마다 얼굴 가운데 위치(가로·세로 비율)를 찾아 적어 두면,
js/main.js 가 화면 칸 모양에 맞춰 얼굴이 가운데 오도록 사진 위치를 맞춥니다.

- 대상: visit.html 의 모든 기사 사진 + index.html 의 널스탐방 칸 사진
- 한 번 본 사진은 다시 보지 않음 (새 사진, 또는 같은 이름으로 바뀐 사진만 검사)
- 적는 값: [가로 가운데, 세로 가운데, 얼굴 폭, 얼굴 높이, 파일 크기] (비율 0~1)
- 얼굴을 못 찾은 사진(그림 등)은 [파일 크기] 만 적고 원래대로 보임
- 얼굴 찾기: OpenCV YuNet (.github/scripts/face_yunet.onnx, Apache-2.0, opencv_zoo)

실행: python3 .github/scripts/faces.py  (opencv-python-headless 필요)
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MODEL = os.path.join(ROOT, ".github", "scripts", "face_yunet.onnx")
OUT = os.path.join(ROOT, "data", "faces.json")


def sources():
    srcs = []
    def add(s):
        s = s.split("?")[0]
        if s.startswith("/news/") and s not in srcs:
            srcs.append(s)
    v = open(os.path.join(ROOT, "visit.html"), encoding="utf-8").read()
    for s in re.findall(r'<img[^>]+src="([^"]+)"', v):
        add(s)
    i = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
    m = re.search(r'<section class="today".*?</section>', i, re.S)
    if m:
        for s in re.findall(r'<img[^>]+src="([^"]+)"', m.group(0)):
            add(s)
    for card in re.findall(r'<a class="ring-card"[^>]*data-theme="널스탐방"[^>]*>.*?</a>', i, re.S):
        for s in re.findall(r'<img[^>]+src="([^"]+)"', card):
            add(s)
    return srcs


def main():
    import cv2, numpy as np
    data = {}
    if os.path.exists(OUT):
        data = json.load(open(OUT, encoding="utf-8"))
    det = None
    new = 0
    for src in sources():
        path = os.path.join(ROOT, src.lstrip("/"))
        if not os.path.exists(path):
            continue
        size = os.path.getsize(path)
        old = data.get(src)
        if isinstance(old, list) and old and old[-1] == size:
            continue
        img = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            continue
        h, w = img.shape[:2]
        s = min(1.0, 640 / max(w, h))
        if s < 1:
            img = cv2.resize(img, (max(1, int(w * s)), max(1, int(h * s))))
        H, W = img.shape[:2]
        if det is None:
            det = cv2.FaceDetectorYN.create(MODEL, "", (W, H), 0.6, 0.3, 50)
        det.setInputSize((W, H))
        _, faces = det.detect(img)
        if faces is None or len(faces) == 0:
            data[src] = [size]
        else:
            # 가장 큰 얼굴과 비슷한 크기(60% 이상)의 얼굴들을 모두 담는 상자의 가운데
            big = max(f[2] * f[3] for f in faces)
            fs = [f for f in faces if f[2] * f[3] >= big * 0.6]
            x0 = min(f[0] for f in fs); y0 = min(f[1] for f in fs)
            x1 = max(f[0] + f[2] for f in fs); y1 = max(f[1] + f[3] for f in fs)
            data[src] = [round(float((x0 + x1) / 2 / W), 3), round(float((y0 + y1) / 2 / H), 3),
                         round(float((x1 - x0) / W), 3), round(float((y1 - y0) / H), 3), size]
        new += 1
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"새로 검사한 사진 {new}장, 전체 {len(data)}장")


if __name__ == "__main__":
    main()
