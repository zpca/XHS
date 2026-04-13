# 小红书知识库爬虫 - Windows 版

基于 Chrome 扩展 + Python WebSocket 服务器的热门笔记采集工具，监控小红书首页 Feed，发现热门笔记（点赞≥5000 & 评论≥500 & 收藏≥5000）自动抓取正文和图片，保存为 Obsidian 友好的 Markdown 文件。

---

## 文件结构

```
XHS/
├── ws_server.py              ← Python WebSocket 服务器（Windows 原生）
├── requirements.txt           ← Python 依赖
├── run.bat                   ← Windows 一键启动脚本
├── xhs_extension/
│   ├── manifest.json         ← Chrome 扩展配置
│   ├── background.js         ← 消息中转（content.js → WS）
│   ├── feed_injector.js       ← 首页 Feed 监控，直连 WS
│   └── content.js            ← 笔记详情页内容提取（含图片）
└── README.md
```

---

## 快速开始

### 1. 安装 Python 依赖

```bash
pip install -r requirements.txt
```

### 2. 设置笔记保存路径

笔记默认保存到 `E:\xhs-md`，如需修改请编辑 `ws_server.py` 中的 `get_vault_path()` 函数。

```python
def get_vault_path() -> Path:
    base = Path("E:/xhs-md")  # ← 修改这里
    base.mkdir(parents=True, exist_ok=True)
    return base
```

### 3. 安装 Chrome 扩展

1. Chrome 打开 `chrome://extensions/`
2. 开启右上角 **「开发者模式」**
3. 点 **「加载已解压的扩展程序」**
4. 选择本目录下的 `xhs_extension/` 文件夹

### 4. 启动 Python 服务器

```bash
python ws_server.py
```

或双击 `run.bat`。

### 5. 打开小红书

- 首页监控：`https://www.xiaohongshu.com/`
- 笔记详情页（自动抓取正文）：`https://www.xiaohongshu.com/explore/*`

---

## 工作原理

```
小红书首页 (feed_injector.js)
    │
    ├── 每 2 秒轮询 window.__INITIAL_STATE__.feed.feeds
    ├── 检测新 Feed Items
    └── WebSocket 直连 ws://127.0.0.1:8765
              │
              ▼
         ws_server.py
              │
              ├── 热门判定：点赞≥5000, 评论≥500, 收藏≥5000
              └── 热门笔记 → 发送 OPEN_NOTE 命令
                          │
                          ▼
              浏览器自动打开笔记详情页 (content.js)
                          │
                          ├── 提取正文 (DOM / __INITIAL_STATE__)
                          ├── 提取图片 URLs (两路: STATE + DOM)
                          └── chrome.runtime.sendMessage
                                    │
                                    ▼
                           background.js (中转)
                                    │
                                    ▼
                           ws_server.py
                                    │
                                    ├── 下载图片到 E:\xhs-md\笔记_images\{note_id}\
                                    └── 保存 MD 到 E:\xhs-md\笔记\
```

---

## 输出格式

### Markdown 文件

保存路径：`E:\xhs-md\笔记\笔记_YYYYMMDD_HHMMSS_{note_id}.md`

```markdown
---
title: "小红书笔记标题"
url: "https://www.xiaohongshu.com/explore/abc123"
note_id: "abc123"
timestamp: 2026-04-10T14:30:52
stats:
  liked: 12500
  comment: 832
  collected: 6200
source: "XHS Crawler"
images: ["笔记_images/abc123/image_001.jpg", "笔记_images/abc123/image_002.jpg"]
---

这是笔记的正文内容...

![](笔记_images/abc123/image_001.jpg)
![](笔记_images/abc123/image_002.jpg)
```

### 图片文件

保存路径：`E:\xhs-md\笔记_images\{note_id}\image_001.jpg`

- 文件名按序号编排：`image_001.jpg`, `image_002.jpg`, ...
- 原始 URL 不写入 MD，仅本地路径引用

---

## ws_server.py 核心逻辑

### 热门判定

```python
HOT_LIKED_MIN = 5000
HOT_COMMENT_MIN = 500
HOT_COLLECTED_MIN = 5000
```

```python
def is_hot_note(item) -> bool:
    nc = item.get("note_card") or {}
    liked    = int(nc.get("liked_count")    or 0)
    comment  = int(nc.get("comment_count")  or 0)
    collected = int(nc.get("collected_count") or 0)
    return (liked >= HOT_LIKED_MIN and
            comment >= HOT_COMMENT_MIN and
            collected >= HOT_COLLECTED_MIN)
```

### WebSocket 消息类型

**FEED_ITEMS**（feed_injector.js → ws_server.py）：

```json
{
  "type": "FEED_ITEMS",
  "items": [{
    "note_card": {
      "id": "abc123",
      "liked_count": 12500,
      "comment_count": 832,
      "collected_count": 6200
    }
  }],
  "pageUrl": "https://www.xiaohongshu.com/",
  "ts": 1712745600000,
  "source": "__INITIAL_STATE__"
}
```

**NOTE_CONTENT**（content.js → background.js → ws_server.py）：

```json
{
  "type": "NOTE_CONTENT",
  "noteId": "abc123",
  "desc": "笔记正文内容...",
  "url": "https://www.xiaohongshu.com/explore/abc123",
  "title": "小红书笔记标题",
  "source": "DOM:#detail-desc",
  "ts": 1712745600000,
  "imageUrls": [
    "https://sns-img.xiaohongshu.com/xxx.jpg",
    "https://sns-img.xiaohongshu.com/yyy.jpg"
  ]
}
```

---

## xhs_extension/content.js 图片提取

content.js 有两路图片提取：

**第一路 — `__INITIAL_STATE__`**（优先）：

```javascript
const m = window.__INITIAL_STATE__?.note?.noteDetailMap;
const images = n?.imageList || n?.images || [];
const urls = images.map(img =>
  img?.urlOriginal || img?.url || img?.webpUrl || img?.thumbnailUrl || img?.src || ''
).filter(Boolean);
```

**第二路 — DOM 降级**（兜底）：

```javascript
const domSelectors = [
  '.note-content img',
  '.note-content .image img',
  '[class*="gallery"] img',
  '[class*="imageItem"] img',
  '#detail-desc img',
  '.interact-img img',
  'img[width][height]'
];
```

---

## 配置说明

| 配置项 | 位置 | 默认值 | 说明 |
|--------|------|--------|------|
| 笔记保存路径 | `ws_server.py` 第 27 行 | `E:\xhs-md` | 修改 `get_vault_path()` |
| WS 服务器地址 | `ws_server.py` 第 16-17 行 | `ws://127.0.0.1:8765` | 一般不需修改 |
| 热门点赞阈值 | `ws_server.py` 第 20 行 | 5000 | 修改 `HOT_LIKED_MIN` |
| 热门评论阈值 | `ws_server.py` 第 21 行 | 500 | 修改 `HOT_COMMENT_MIN` |
| 热门收藏阈值 | `ws_server.py` 第 22 行 | 5000 | 修改 `HOT_COLLECTED_MIN` |

---

## 调试命令

Chrome 控制台（F12）：

```javascript
// 确认 feed_injector 运行
window.__xhs_injector_alive  // 应输出 true

// 查看 feeds 数据
JSON.stringify({
  isArray: Array.isArray(window.__INITIAL_STATE__?.feed?.feeds),
  len: window.__INITIAL_STATE__?.feed?.feeds?._rawValue?.length,
  keys: Object.keys(window.__INITIAL_STATE__?.feed?.feeds || {}).slice(0,8)
})
```

服务器控制台日志前缀：

| 前缀 | 含义 |
|------|------|
| `[WS]` | WebSocket 连接状态 |
| `[HOT]` | 检测到热门笔记 |
| `[IMG]` | 图片下载日志 |
| `[SAVE]` | 笔记保存成功 |
| `[启动]` | 服务器启动信息 |

---

## 常见问题

### 扩展已连接但收不到 FEED

1. `window.__xhs_injector_alive` 是 `undefined` → 扩展未正确加载，重新加载一次
2. feeds len 是 0 或 undefined → 等 3-5 秒再试（`__INITIAL_STATE__` 需要时间初始化）
3. 服务器终端无 `[WS] 客户端连接` → 检查服务器是否在运行

### 报错 "No module named 'websockets'"

```bash
pip install websockets aiohttp
```

### 图片下载失败

小红书图片可能有 referrer 限制。服务器端会打印 `[IMG] 下载异常`，失败的图片会被跳过，笔记正文仍会保存。
