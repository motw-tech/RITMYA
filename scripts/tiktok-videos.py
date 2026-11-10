#!/usr/bin/env python3
"""
Descarga vídeos de TikTok sin marca de agua y los deja listos para «Vídeos del móvil» de la web (Admin → Web → 2).

Uso:
  python3 scripts/tiktok-videos.py https://vm.tiktok.com/XXXX/ https://www.tiktok.com/@user/video/123 …
  python3 scripts/tiktok-videos.py --file enlaces.txt        (un enlace por línea)
  Opcional: --out carpeta (por defecto videos-web/, que está en .gitignore)

Necesita ffmpeg (brew install ffmpeg). Por cada enlace deja <n>-<usuario>.mp4 (720×1280, H.264 con sonido, ~2 Mbps),
su portada .jpg y LEEME.md con el usuario, el texto, el sonido y las cifras para rellenar el editor.
Lee el vídeo de la propia página de TikTok (la versión de reproducción, que no lleva marca de agua ni la cortinilla
del final). Usa solo vídeos que tengáis permiso para publicar.
"""
import argparse, http.cookiejar, json, os, re, subprocess, sys, urllib.request

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"


def short(n):
    n = int(n)
    if n >= 1_000_000:
        return f"{n / 1e6:.1f}M".replace(".0M", "M")
    if n >= 1_000:
        return f"{n / 1e3:.1f}K".replace(".0K", "K")
    return str(n)


def fetch(url, out_dir, n):
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    page = opener.open(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30)
    html = page.read().decode("utf8", "ignore")
    m = re.search(r'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)</script>', html, re.S)
    if not m:
        raise RuntimeError("TikTok no ha devuelto los datos del vídeo (¿enlace privado o borrado?)")
    item = json.loads(m.group(1))["__DEFAULT_SCOPE__"]["webapp.video-detail"]["itemInfo"]["itemStruct"]
    video = item["video"]
    # La versión de reproducción (playAddr / bitrateInfo) no lleva marca de agua; la de descarga sí.
    cands = [b for b in video.get("bitrateInfo", []) if b.get("PlayAddr", {}).get("Width") in (720, 1080)]
    cands.sort(key=lambda b: (b["PlayAddr"]["Width"] != 720, -b.get("Bitrate", 0)))
    play = cands[0]["PlayAddr"]["UrlList"][0] if cands else video["playAddr"]
    data = opener.open(urllib.request.Request(play, headers={"User-Agent": UA, "Referer": "https://www.tiktok.com/"}), timeout=60).read()
    handle = item["author"]["uniqueId"]
    base = os.path.join(out_dir, f"{n}-{re.sub(r'[^a-zA-Z0-9_.-]', '', handle)}")
    raw = base + ".orig.mp4"
    with open(raw, "wb") as f:
        f.write(data)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-vf", "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280",
                    "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-b:v", "1800k", "-maxrate", "2200k", "-bufsize", "4000k",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", base + ".mp4"], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "1", "-i", base + ".mp4", "-frames:v", "1", "-q:v", "3", base + ".jpg"], check=True)
    os.remove(raw)
    st, music = item["stats"], item.get("music", {})
    return {
        "file": os.path.basename(base) + ".mp4", "url": url, "handle": "@" + handle, "caption": item.get("desc", "").strip(),
        "sound": " · ".join(x for x in [music.get("title", ""), music.get("authorName", "")] if x),
        "likes": short(st["diggCount"]), "comments": short(st["commentCount"]), "shares": short(st["shareCount"]),
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("urls", nargs="*")
    ap.add_argument("--file")
    ap.add_argument("--out", default="videos-web")
    a = ap.parse_args()
    urls = list(a.urls)
    if a.file:
        urls += [l.strip() for l in open(a.file) if l.strip() and not l.startswith("#")]
    if not urls:
        ap.error("Pasa al menos un enlace de TikTok")
    os.makedirs(a.out, exist_ok=True)
    done, lines = [], ["# Vídeos para «Vídeos del móvil» (Admin → Web → 2)", ""]
    for n, u in enumerate(urls, 1):
        try:
            v = fetch(u, a.out, n)
            done.append(v)
            print(f"✓ {n}. {v['handle']} → {v['file']}")
            lines += [f"## {n}. {v['handle']}", f"- Vídeo: {v['file']}", f"- Original: {u}", f"- Texto: {v['caption']}", f"- Sonido: {v['sound']}",
                      f"- Likes / comentarios / compartidos: {v['likes']} / {v['comments']} / {v['shares']}", ""]
        except Exception as e:  # noqa: BLE001 — un enlace roto no para los demás
            print(f"✗ {n}. {u}: {e}", file=sys.stderr)
    with open(os.path.join(a.out, "LEEME.md"), "w") as f:
        f.write("\n".join(lines))
    print(f"\n{len(done)} de {len(urls)} listos en {a.out}/")


if __name__ == "__main__":
    main()
