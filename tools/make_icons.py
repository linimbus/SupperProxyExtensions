#!/usr/bin/env python3
"""生成扩展图标（纯 PIL，无外部资源）。"""
from PIL import Image, ImageDraw

S = 1024
TOP = (99, 102, 241)
BOTTOM = (67, 56, 202)
WHITE = (255, 255, 255, 255)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def build() -> Image.Image:
    grad = Image.new("RGB", (S, S))
    gd = ImageDraw.Draw(grad)
    for y in range(S):
        gd.line([(0, y), (S, y)], fill=lerp(TOP, BOTTOM, y / (S - 1)))

    mask = Image.new("L", (S, S), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.24), fill=255)

    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    img.paste(grad, (0, 0), mask)

    d = ImageDraw.Draw(img)
    width = int(S * 0.105)
    head = int(S * 0.135)
    left = int(S * 0.205)
    right = int(S * 0.695)
    y_top = int(S * 0.375)
    y_bottom = int(S * 0.625)

    # 上箭头：向右
    d.line([(left, y_top), (right, y_top)], fill=WHITE, width=width)
    d.polygon(
        [
            (right + head, y_top),
            (right - head * 0.12, y_top - head * 0.72),
            (right - head * 0.12, y_top + head * 0.72),
        ],
        fill=WHITE,
    )

    # 下箭头：向左
    mirror_left = S - left
    mirror_right = S - right
    d.line([(mirror_left, y_bottom), (mirror_right, y_bottom)], fill=WHITE, width=width)
    d.polygon(
        [
            (mirror_right - head, y_bottom),
            (mirror_right + head * 0.12, y_bottom - head * 0.72),
            (mirror_right + head * 0.12, y_bottom + head * 0.72),
        ],
        fill=WHITE,
    )

    # 圆角线帽
    r = width // 2
    for x, y in ((left, y_top), (mirror_left, y_bottom)):
        d.ellipse([x - r, y - r, x + r, y + r], fill=WHITE)

    return img


def build_simple() -> Image.Image:
    """16px 使用更简单的单箭头，缩小后更清晰。"""
    img = build()
    d = ImageDraw.Draw(img)
    # 擦掉原图案，重新画一个更大的单箭头
    mask = Image.new("L", (S, S), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.24), fill=255)
    grad = Image.new("RGB", (S, S))
    gd = ImageDraw.Draw(grad)
    for y in range(S):
        gd.line([(0, y), (S, y)], fill=lerp(TOP, BOTTOM, y / (S - 1)))
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)

    width = int(S * 0.15)
    head = int(S * 0.21)
    left = int(S * 0.17)
    right = int(S * 0.62)
    y = int(S * 0.5)
    d.line([(left, y), (right, y)], fill=WHITE, width=width)
    d.polygon(
        [
            (right + head, y),
            (right - head * 0.05, y - head * 0.62),
            (right - head * 0.05, y + head * 0.62),
        ],
        fill=WHITE,
    )
    r = width // 2
    d.ellipse([left - r, y - r, left + r, y + r], fill=WHITE)
    return img


def main() -> None:
    icon = build()
    simple = build_simple()
    for size in (128, 48, 32):
        resized = icon.resize((size, size), Image.LANCZOS)
        resized.save(f"icons/icon{size}.png")
    simple.resize((16, 16), Image.LANCZOS).save("icons/icon16.png")


if __name__ == "__main__":
    main()
