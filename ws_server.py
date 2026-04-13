"""
小红书爬虫 - Python WebSocket 服务器 (Windows 版)
监听 ws://127.0.0.1:8765
"""

import asyncio
import json
import os
import re
from pathlib import Path
from datetime import datetime
import aiohttp
import websockets

# ============== 配置 ==============
HOST = "127.0.0.1"
PORT = 8765

# 热门阈值
HOT_LIKED_MIN = 5000
HOT_COMMENT_MIN = 500
HOT_COLLECTED_MIN = 5000

# ============== 路径工具 ==============

def get_vault_path() -> Path:
    """获取笔记根目录"""
    base = Path("E:/qiqi-obsidian/XHS")
    base.mkdir(parents=True, exist_ok=True)
    return base

def get_notes_dir() -> Path:
    """获取笔记保存目录: {OBSIDIAN_VAULT}/笔记/"""
    vault = get_vault_path()
    notes_dir = vault / "笔记"
    notes_dir.mkdir(parents=True, exist_ok=True)
    return notes_dir

def get_images_dir(note_id: str) -> Path:
    """获取图片目录: {OBSIDIAN_VAULT}/笔记_images/{note_id}/"""
    vault = get_vault_path()
    img_dir = vault / "笔记_images" / note_id
    img_dir.mkdir(parents=True, exist_ok=True)
    return img_dir

# ============== 热门判定 ==============

def is_hot_note(item) -> bool:
    """判断 item 是否为热门笔记"""
    nc = item.get("note_card") or {}
    liked = int(nc.get("liked_count") or 0)
    comment = int(nc.get("comment_count") or 0)
    collected = int(nc.get("collected_count") or 0)

    hot = (liked >= HOT_LIKED_MIN and
           comment >= HOT_COMMENT_MIN and
           collected >= HOT_COLLECTED_MIN)

    if hot:
        print(f"[HOT] liked={liked}, comment={comment}, collected={collected}")
    return hot

def get_note_id(item) -> str:
    """从 item 中提取 note_id"""
    return (item.get("note_card", {}).get("id")
            or item.get("noteCard", {}).get("id")
            or item.get("id")
            or item.get("note", {}).get("id")
            or "")

def handle_feed_items(items) -> list[str]:
    """检查所有 items，返回热门 note_id 列表"""
    hot_ids = []
    for item in items:
        nid = get_note_id(item)
        if nid and is_hot_note(item):
            hot_ids.append(nid)
    return hot_ids

# ============== 图片下载 ==============

async def download_file(session, url: str, dest: Path, timeout: int = 30):
    """下载单个文件"""
    try:
        async with session.get(url, timeout=aiohttp.ClientTimeout(total=timeout)) as resp:
            if resp.status == 200:
                content = await resp.read()
                with open(dest, "wb") as f:
                    f.write(content)
                return True
            else:
                print(f"[IMG] 下载失败 HTTP {resp.status}: {url}")
                return False
    except Exception as e:
        print(f"[IMG] 下载异常: {e} | URL: {url}")
        return False

async def download_images(note_id: str, urls: list[str]) -> list[str]:
    """下载图片到笔记目录，返回本地相对路径列表"""
    if not urls:
        return []

    img_dir = get_images_dir(note_id)
    local_paths = []

    connector = aiohttp.TCPConnector(limit=5, force_close=True)
    async with aiohttp.ClientSession(connector=connector) as session:
        for i, url in enumerate(urls):
            # 从 URL 提取扩展名
            clean_url = url.split("?")[0]
            ext = clean_url.split(".")[-1] if "." in clean_url else "jpg"
            if ext.lower() not in ("jpg", "jpeg", "png", "webp", "gif"):
                ext = "jpg"

            local_path = img_dir / f"image_{i+1:03d}.{ext}"
            ok = await download_file(session, url, local_path)
            if ok:
                # 返回相对路径（相对于 vault 根目录）
                rel = f"笔记_images/{note_id}/{local_path.name}"
                local_paths.append(rel)
                print(f"[IMG] 下载成功: {local_path.name}")
            else:
                print(f"[IMG] 跳过: {url}")

    return local_paths

# ============== Markdown 保存 ==============

def save_markdown(note_id: str, data: dict, local_images: list[str], stats: dict = None):
    """保存笔记为 Markdown 文件"""
    notes_dir = get_notes_dir()

    # 文件名: 笔记_YYYYMMDD_HHMMSS_{note_id}.md
    timestamp = datetime.fromtimestamp(data.get("ts", 0) / 1000)
    filename = f"笔记_{timestamp.strftime('%Y%m%d_%H%M%S')}_{note_id}.md"
    filepath = notes_dir / filename

    # 构建图片 markdown 部分
    img_markdown = ""
    if local_images:
        img_markdown = "\n\n" + "\n".join(f"![]({p})" for p in local_images)

    # frontmatter
    frontmatter = f"""---
title: "{escape_yaml(data.get('title', ''))}"
url: "{data.get('url', '')}"
note_id: "{note_id}"
timestamp: {timestamp.isoformat()}
stats:
  liked: {stats.get('liked', 0) if stats else 0}
  comment: {stats.get('comment', 0) if stats else 0}
  collected: {stats.get('collected', 0) if stats else 0}
source: "XHS Crawler"
images: {json.dumps(local_images, ensure_ascii=False)}
---

"""

    # 正文
    body = data.get("desc", "").strip()

    content = frontmatter + body + img_markdown

    with open(filepath, "w", encoding="utf-8") as f:
        f.write(content)

    print(f"[SAVE] {filepath}")
    return str(filepath)

def escape_yaml(s: str) -> str:
    """简单转义 YAML 字符串中的引号"""
    return s.replace('"', '\\"').replace('\n', ' ')

# ============== WebSocket 服务器 ==============

async def handler(connection):
    """处理 WebSocket 连接"""
    client_ip = connection.remote_address
    print(f"[WS] 客户端连接: {client_ip}")
    websocket = connection

    try:
        async for raw in websocket:
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                print(f"[WS] JSON 解析失败: {raw[:100]}")
                continue

            msg_type = msg.get("type", "")

            if msg_type == "FEED_ITEMS":
                items = msg.get("items") or []
                print(f"[WS] 收到 FEED_ITEMS: {len(items)} 条")

                hot_ids = handle_feed_items(items)
                print(f"[WS] 热门笔记: {len(hot_ids)} 条")

                for nid in hot_ids:
                    response = json.dumps({
                        "action": "OPEN_NOTE",
                        "url": f"https://www.xiaohongshu.com/explore/{nid}"
                    })
                    await websocket.send(response)
                    print(f"[WS] 发送 OPEN_NOTE: {nid}")

            elif msg_type == "NOTE_CONTENT":
                note_id = msg.get("noteId", "")
                desc = msg.get("desc", "")
                url = msg.get("url", "")
                title = msg.get("title", "")
                ts = msg.get("ts", 0)
                image_urls = msg.get("imageUrls") or []
                source = msg.get("source", "")

                print(f"[WS] 收到 NOTE_CONTENT: {note_id}, 图片: {len(image_urls)} 张")

                if not note_id:
                    print("[WS] noteId 为空，跳过")
                    continue

                if not desc:
                    print("[WS] desc 为空，跳过")
                    continue

                # 从当前已知的信息中提取 stats（FEED_ITEMS 发送时可能有）
                stats = msg.get("stats", {})

                # 下载图片
                local_images = []
                if image_urls:
                    local_images = await download_images(note_id, image_urls)

                # 保存 Markdown
                save_markdown(note_id, {
                    "desc": desc,
                    "url": url,
                    "title": title,
                    "ts": ts,
                    "source": source
                }, local_images, stats)

            else:
                print(f"[WS] 未知消息类型: {msg_type}")

    except websockets.exceptions.ConnectionClosed:
        print(f"[WS] 客户端断开: {client_ip}")
    except Exception as e:
        print(f"[WS] 处理异常: {e}")

async def main():
    """启动服务器"""
    vault_path = get_vault_path()
    print(f"[启动] 笔记保存路径: {vault_path / '笔记'}")
    print(f"[启动] 图片保存路径: {vault_path / '笔记_images'}")

    print(f"[启动] WebSocket 服务器监听 ws://{HOST}:{PORT}")

    async with websockets.serve(handler, HOST, PORT):
        await asyncio.Future()  # 永久运行

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\n[退出] 服务器已停止")
