#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Read-only Tavo MCP -> Float World Bridge v0.1 snapshot exporter.

Uses only initialize, notifications/initialized, tavo_current_chat_get and
tavo_variable_get. No Tavo writes; no token saved in the output file.
Requires Python 3.9+ standard library. Run while Tavo MCP is foreground.
"""
from __future__ import annotations

import getpass
import json
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_MCP = "http://192.168.18.23:7347/mcp"
PROTOCOL = "2024-11-05"
LIMIT = 24_000_000


def decode_rpc(data: bytes) -> dict:
    payload = data.decode("utf-8", errors="replace").strip()
    if not payload:
        return {}
    try:
        obj = json.loads(payload)
        if isinstance(obj, dict):
            return obj
    except ValueError:
        pass
    for line in payload.splitlines():
        if line.startswith("data:"):
            try:
                obj = json.loads(line[5:].strip())
                if isinstance(obj, dict) and ("result" in obj or "error" in obj):
                    return obj
            except ValueError:
                pass
    raise RuntimeError("无法解析 MCP 返回内容（不打印敏感响应）。")


def maybe_json(value):
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return value
    return value


def tool_payload(response: dict):
    if response.get("error"):
        raise RuntimeError("MCP RPC 返回错误（详细响应未显示）。")
    result = response.get("result")
    if not isinstance(result, dict) or result.get("isError"):
        raise RuntimeError("Tavo 工具报告失败（详细响应未显示）。")
    if "structuredContent" in result:
        return result["structuredContent"]
    for block in result.get("content", []):
        if isinstance(block, dict) and block.get("type") == "text":
            return maybe_json(block.get("text"))
    return result


def chat_id_of(value, depth=0):
    if depth > 5:
        return None
    value = maybe_json(value)
    if not isinstance(value, dict):
        return None
    for field in ("chatId", "chat_id", "id"):
        v = value.get(field)
        if type(v) is int and v >= 1:
            return v
    for field in ("chat", "result", "data", "value"):
        if field in value:
            found = chat_id_of(value[field], depth + 1)
            if found:
                return found
    return None


def unwrap_value(value):
    value = maybe_json(value)
    if not isinstance(value, dict):
        return value
    if "value" in value:
        return maybe_json(value["value"])
    if "data" in value and ("scope" in value or "name" in value or len(value) <= 2):
        inner = maybe_json(value["data"])
        if isinstance(inner, dict) and "value" in inner:
            return maybe_json(inner["value"])
        return inner
    return value


def main() -> int:
    print("Float World Bridge v0.1 · Tavo MCP 只读导出器")
    url = input(f"MCP URL [{DEFAULT_MCP}]: ").strip() or DEFAULT_MCP
    if not url.startswith(("http://", "https://")) or not url.endswith("/mcp"):
        raise RuntimeError("MCP 地址必须是包含 /mcp 的 HTTP(S) URL。")
    token = getpass.getpass("Bearer Token（隐藏输入，绝不写入快照）: ").strip()
    if token.lower().startswith("bearer "):
        token = token[7:].strip()
    if not token:
        raise RuntimeError("缺少 Token。")

    session = None
    counter = 0

    def rpc(method: str, params=None, notification=False) -> dict:
        nonlocal session, counter
        body = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            body["params"] = params
        if not notification:
            counter += 1
            body["id"] = counter
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "Authorization": "Bearer " + token,
            "MCP-Protocol-Version": PROTOCOL,
        }
        if session:
            headers["Mcp-Session-Id"] = session
        request = urllib.request.Request(
            url, data=json.dumps(body).encode("utf-8"),
            headers=headers, method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=25) as resp:
                session = resp.headers.get("Mcp-Session-Id", session)
                data = resp.read(LIMIT + 1)
                if len(data) > LIMIT:
                    raise RuntimeError("单次 MCP 响应超过 24 MB，已停止。")
                return decode_rpc(data)
        except urllib.error.HTTPError as exc:
            raise RuntimeError(f"{method} 请求失败：HTTP {exc.code}") from None
        except urllib.error.URLError:
            raise RuntimeError(f"{method} 无法连接。检查 Tavo 是否保持前台及 IP 地址。") from None

    init = rpc("initialize", {
        "protocolVersion": PROTOCOL,
        "capabilities": {},
        "clientInfo": {"name": "float-tavo-world-export", "version": "0.1.0"},
    })
    if init.get("error"):
        raise RuntimeError("MCP initialize 失败。")
    try:
        rpc("notifications/initialized", notification=True)
    except RuntimeError:
        pass

    current = tool_payload(rpc("tools/call", {
        "name": "tavo_current_chat_get", "arguments": {},
    }))
    chat_id = chat_id_of(current)
    if not chat_id:
        raise RuntimeError("无法确认当前 Tavo chatId，已安全停止。")

    def get_chat_variable(name: str):
        response = rpc("tools/call", {
            "name": "tavo_variable_get",
            "arguments": {"scope": "chat", "chatId": chat_id, "name": name},
        })
        return unwrap_value(tool_payload(response))

    bridge = get_chat_variable("tavo_story_memory_v1.bridge")
    if not isinstance(bridge, dict) or not isinstance(bridge.get("memory_context"), dict):
        raise RuntimeError("记忆回廊 Bridge 为空或结构不符，未生成快照。")
    try:
        npc_life = get_chat_variable("tavo_lsf_v1.npc_life_v1")
    except RuntimeError:
        npc_life = None
        print("[注意] NPC Life 当前读取失败；本次仅保留记忆回廊 Bridge。")
    if not isinstance(npc_life, dict):
        npc_life = None

    captured_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    snapshot = {
        "format": "tavo-world-snapshot-v1",
        "chatId": chat_id,
        "capturedAt": captured_at,
        "bridge": bridge,
        "npcLife": npc_life,
    }
    output = Path.home() / "Downloads"
    output.mkdir(parents=True, exist_ok=True)
    suffix = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    path = output / f"Tavo_World_Snapshot_chat{chat_id}_{suffix}.json"
    payload = json.dumps(snapshot, ensure_ascii=False, indent=2)
    path.write_text(payload, encoding="utf-8")
    people = npc_life.get("people", {}) if npc_life else {}
    people_count = len(people) if isinstance(people, (list, dict)) else 0

    print(f"[OK] 已生成：{path}")
    print(f"来源 chatId：{chat_id} | 档案：{len(bridge.get('character_profiles', []))} | NPC Life：{people_count}")
    print(f"文件大小：{path.stat().st_size / 1024:.1f} KB")
    print("文件含私人剧情和人物资料，请仅导入自己的 Float，不要公开上传。")
    print("未将 Bearer Token 写入文件，也未调用任何 Tavo 写入工具。")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (RuntimeError, TimeoutError, KeyboardInterrupt) as exc:
        print("[停止]", exc)
        sys.exit(1)
