#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Float -> Tavo Memory Gallery v1.9.52 proof-of-path submitter.

Default behavior is READ ONLY (validate, inspect chat, check Outbox).
Actual write requires --send AND typing the exact confirmation phrase.
Only writes the EXISTING 'tavo_social_phone_v1.outbox' chat variable after
merging the previous batches; never touches Gallery main state or bridge.
"""
from __future__ import annotations
import argparse
import getpass
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

DEFAULT_URL = "http://192.168.18.23:7347/mcp"
PROTOCOL = "2024-11-05"
OUTBOX = "tavo_social_phone_v1.outbox"
MAX_BYTES = 8_000_000


def maybe_json(value):
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return value
    return value


def decode_rpc(data):
    text = data.decode("utf-8", errors="replace").strip()
    try:
        body = json.loads(text)
        if isinstance(body, dict): return body
    except ValueError:
        pass
    for line in text.splitlines():
        if line.startswith("data:"):
            try:
                body = json.loads(line[5:].strip())
                if isinstance(body, dict) and ("result" in body or "error" in body): return body
            except ValueError:
                continue
    raise RuntimeError("无法解析 MCP 响应（原文已隐藏）。")


def tool_payload(resp):
    if resp.get("error"): raise RuntimeError("MCP RPC 返回错误（详情不显示）。")
    res = resp.get("result")
    if not isinstance(res, dict) or res.get("isError"):
        raise RuntimeError("Tavo 工具拒绝调用或返回错误（详情不显示）。")
    if "structuredContent" in res: return res["structuredContent"]
    for item in res.get("content", []):
        if isinstance(item, dict) and item.get("type") == "text":
            return maybe_json(item.get("text"))
    return res


def unwrap_variable(value):
    value = maybe_json(value)
    if isinstance(value, dict) and "value" in value: return maybe_json(value["value"])
    if isinstance(value, dict) and "data" in value and (
        "scope" in value or "name" in value or len(value) <= 2
    ):
        inner = maybe_json(value["data"])
        if isinstance(inner, dict) and "value" in inner: return maybe_json(inner["value"])
        return inner
    return value


def find_chat_id(value, depth=0):
    if depth > 6: return None
    value = maybe_json(value)
    if not isinstance(value, dict): return None
    for key in ("chatId", "chat_id", "id"):
        raw = value.get(key)
        if type(raw) is int and raw > 0: return raw
    for key in ("chat", "data", "result", "value"):
        if key in value:
            nested = find_chat_id(value[key], depth + 1)
            if nested: return nested
    return None


class Mcp:
    def __init__(self, url, token):
        self.url, self.token = url, token
        self.session = None
        self.serial = 0

    def rpc(self, method, params=None, notification=False):
        body = {"jsonrpc": "2.0", "method": method}
        if params is not None: body["params"] = params
        if not notification:
            self.serial += 1
            body["id"] = self.serial
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "Authorization": "Bearer " + self.token,
            "MCP-Protocol-Version": PROTOCOL,
        }
        if self.session: headers["Mcp-Session-Id"] = self.session
        req = urllib.request.Request(
            self.url, data=json.dumps(body).encode(), headers=headers, method="POST"
        )
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                self.session = r.headers.get("Mcp-Session-Id", self.session)
                data = r.read(MAX_BYTES + 1)
                if len(data) > MAX_BYTES: raise RuntimeError("MCP 响应超出 8MB，已停止。")
                return decode_rpc(data)
        except urllib.error.HTTPError as exc:
            raise RuntimeError(f"HTTP {exc.code}（请求：{method}）。") from None
        except urllib.error.URLError:
            raise RuntimeError("MCP 无法连接：请确认 Tavo 前台运行、同局域网。") from None

    def initialize(self):
        data = self.rpc("initialize", {
            "protocolVersion": PROTOCOL,
            "capabilities": {},
            "clientInfo": {"name": "float-to-tavo-outbox", "version": "0.2"},
        })
        if data.get("error"): raise RuntimeError("MCP 初始化失败。")
        try:
            self.rpc("notifications/initialized", notification=True)
        except RuntimeError:
            pass

    def call(self, name, arguments):
        return tool_payload(self.rpc("tools/call", {"name": name, "arguments": arguments}))


def valid_package(value):
    if not isinstance(value, dict) or value.get("format") != "float-tavo-outbox-v1":
        raise RuntimeError("文件不是 Float v0.2 单轮回传格式。")
    cid = value.get("chatId")
    if type(cid) is not int or cid <= 0: raise RuntimeError("缺少来源 Tavo chatId。")
    batch = value.get("batch")
    if not isinstance(batch, dict) or batch.get("status") != "pending":
        raise RuntimeError("回传批次格式或初始状态不符合要求。")
    if not str(batch.get("batch_id", "")).startswith("float_"):
        raise RuntimeError("批次缺少 Float 来源 ID。")
    events = batch.get("events")
    if not isinstance(events, list) or len(events) != 1:
        raise RuntimeError("仅允许提交 1 条经玩家审核的事件。")
    event = events[0]
    if not isinstance(event, dict) or event.get("category") != "npc_event":
        raise RuntimeError("测试版仅允许 NPC 私聊归档，不接受 char_event 等其他类型。")
    if event.get("event_id") != batch["batch_id"] + "_event1":
        raise RuntimeError("事件 ID 与批次不匹配。")
    participants = event.get("participants", [])
    if not isinstance(participants, list) or len(participants) != 2:
        raise RuntimeError("事件参与者数量异常。")
    if not isinstance(event.get("summary"), str) or len(event["summary"].strip()) < 8:
        raise RuntimeError("事件摘要为空。")
    if len(json.dumps(value, ensure_ascii=False)) > 100_000:
        raise RuntimeError("单轮回传文件过大（大于 100KB），已拒绝。")
    return cid, batch


def list_tools(mcp):
    result = mcp.rpc("tools/list", {})
    if result.get("error"): raise RuntimeError("无法获取 Tavo MCP 工具列表。")
    tools = result.get("result", {}).get("tools", [])
    return {t.get("name"): t for t in tools if isinstance(t, dict)}


def check_set_schema(schema):
    if not isinstance(schema, dict): return False
    cases = schema.get("oneOf") or schema.get("anyOf") or [schema]
    for case in cases:
        if not isinstance(case, dict): continue
        props = case.get("properties", {})
        required = set(case.get("required", []))
        if {"scope", "chatId", "name", "value"}.issubset(props) and (
            props.get("scope", {}).get("const") in (None, "chat")
        ) and {"scope", "chatId", "name", "value"}.issubset(required):
            return True
    return False


def main():
    arg = argparse.ArgumentParser(description="Dry-run by default. --send writes to Tavo after confirmation.")
    arg.add_argument("file", help="Float_To_Tavo_chat*_*.json in Downloads")
    arg.add_argument("--send", action="store_true", help="Explicitly allow one Outbox update after user confirmation")
    args = arg.parse_args()
    file = Path(args.file).expanduser()
    if not file.is_file() or file.stat().st_size > 150_000:
        raise RuntimeError("回传文件不存在或过大。")
    package = json.loads(file.read_text(encoding="utf-8"))
    expected_chat, batch = valid_package(package)
    print("Float → Tavo 单轮交接｜" + ("准备写入模式" if args.send else "只读预检模式"))
    print("来源 chatId：", expected_chat, "| batchId：", batch["batch_id"])
    print("来源人物：", package.get("boundNpc", "?"), "| 原文条数：",
          len(batch.get("continuity", {}).get("recent_chats", [{}])[0].get("messages", [])))
    url = input(f"MCP URL [{DEFAULT_URL}]: ").strip() or DEFAULT_URL
    token = getpass.getpass("Bearer Token（隐藏输入）: ").strip()
    if token.lower().startswith("bearer "): token = token[7:].strip()
    if not token: raise RuntimeError("缺少 Token。")
    mcp = Mcp(url, token)
    mcp.initialize()
    current_chat = find_chat_id(mcp.call("tavo_current_chat_get", {}))
    if current_chat != expected_chat:
        raise RuntimeError(f"当前 Tavo chatId={current_chat}，但回传文件要求 chatId={expected_chat}；拒绝跨会话写入。")
    out = unwrap_variable(mcp.call("tavo_variable_get", {
        "scope": "chat", "chatId": current_chat, "name": OUTBOX,
    }))
    if not isinstance(out, dict):
        if out not in (None, "", {}):
            raise RuntimeError("现有 Outbox 类型不是对象，已停止。")
        out = {}
    previous = [out] if out.get("batch_id") and not isinstance(out.get("batches"), list) else out.get("batches", [])
    if not isinstance(previous, list):
        raise RuntimeError("Outbox batches 结构异常。")
    rows = [x for x in previous if isinstance(x, dict)]
    already = next((x for x in rows if x.get("batch_id") == batch["batch_id"]), None)
    if already:
        print("[已存在] 相同 batchId 已进入 Tavo，状态：", already.get("status", "?"))
        if already.get("receipt"): print("记忆回廊回执：", {
            k: v for k, v in already["receipt"].items()
            if k in ("consumer", "events", "recent_chats", "branch_invalidated", "continuity_received", "consumed_at")
        })
        return 0
    in_flight = [x for x in rows if x.get("status") in ("pending", "processing", "error", "paused")]
    if in_flight:
        raise RuntimeError(f"现有 Echo/Float Outbox 有 {len(in_flight)} 个待处理/错误批次，避免覆盖或抢占，本次停止。")
    if len(rows) >= 19: raise RuntimeError("Outbox 已接近容量限制，暂不追加以免挤掉历史回执。")
    print("[OK] 当前会话确认，Outbox 无冲突，可以安全追加 1 条审核事件。")
    if not args.send:
        print("此轮为只读预检；未调用任何修改工具。确认后使用相同文件加 --send。")
        return 0
    tool = list_tools(mcp).get("tavo_variable_set")
    if not tool or not check_set_schema(tool.get("inputSchema")):
        raise RuntimeError("MCP tavo_variable_set 参数结构未经识别；未写入。请把工具参数 Schema 发给开发者核对。")
    confirm = input(f"即将把单轮手机聊天提交记忆回廊。输入 SEND {current_chat} 才会写入：").strip()
    if confirm != f"SEND {current_chat}":
        print("用户取消。没有写入。")
        return 0
    out = {"schema_version": 6, "updated_at": int(__import__("time").time() * 1000),
           "batches": rows + [batch]}
    mcp.call("tavo_variable_set", {
        "scope": "chat", "chatId": current_chat, "name": OUTBOX, "value": out,
    })
    print("[已调用写入] Outbox 追加完成；这不代表记忆回廊已确认。")
    print("返回 Tavo 打开记忆回廊，观察「手机 → 回廊」队列与回执。")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (RuntimeError, ValueError, KeyboardInterrupt) as exc:
        print("[停止]", exc)
        sys.exit(1)
