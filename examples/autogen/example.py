#!/usr/bin/env python3
"""AutoGen prompt pack for LiveLaunch.

Connects to https://livelaunch.fun/mcp with autogen_ext.tools.mcp.McpWorkbench
and StreamableHttpServerParams. The default run lists tokens and reads fees.
--launch and --buy build unsigned transactions and do not broadcast.

The system prompt is examples/prompts/system.md.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import sys
from pathlib import Path
from typing import Any

from autogen_ext.tools.mcp import McpWorkbench, StreamableHttpServerParams

MCP_URL = "https://livelaunch.fun/mcp"
PROMPT_PATH = Path(__file__).resolve().parents[1] / "prompts" / "system.md"
PUBKEY = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")
NEEDED = ("list_tokens", "get_fees", "build_launch_tx", "build_buy_tx")


def system_prompt() -> str:
    if not PROMPT_PATH.is_file():
        raise SystemExit(f"Missing system prompt: {PROMPT_PATH}")
    return PROMPT_PATH.read_text(encoding="utf-8")


def pubkey(label: str, value: str | None) -> str:
    if not value or not PUBKEY.match(value):
        raise SystemExit(f"{label} must be a base58 public key. Do not pass a private key.")
    return value


def as_text(result: Any) -> str:
    if isinstance(result, str):
        return result
    # McpWorkbench.call_tool returns ToolResult(result=[TextResultContent(content=...)]).
    blocks = getattr(result, "result", None)
    if isinstance(blocks, list) and blocks:
        parts = [block.content for block in blocks if isinstance(getattr(block, "content", None), str)]
        if parts:
            return "\n".join(parts)
    content = getattr(result, "content", None)
    if content is None and isinstance(result, dict):
        content = result.get("content")
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
                continue
            text = getattr(block, "text", None)
            if text is None and isinstance(block, dict):
                text = block.get("text")
            parts.append(text if isinstance(text, str) else json.dumps(block, default=str))
        return "\n".join(parts)
    return json.dumps(result, default=str)


def summarize(name: str, text: str) -> str:
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return text[:4000]
    if isinstance(data, dict) and "transaction" in data:
        tx = data.get("transaction")
        data = {
            **data,
            "transaction": f"<unsigned base64, {len(tx)} chars, not sent>" if isinstance(tx, str) else tx,
        }
    if name == "list_tokens" and isinstance(data, dict):
        rows = []
        for row in data.get("tokens") or []:
            if isinstance(row, dict):
                rows.append(
                    {
                        "symbol": row.get("symbol"),
                        "name": row.get("name"),
                        "mint": row.get("mint"),
                        "marketCapSol": row.get("marketCapSol"),
                        "currentFeeBps": row.get("currentFeeBps"),
                        "protectionEndsAt": row.get("protectionEndsAt"),
                    }
                )
        data = {"total": data.get("total"), "nextCursor": data.get("nextCursor"), "tokens": rows}
    return json.dumps(data, indent=2)


def tool_names(listed: Any) -> list[str]:
    items = listed if isinstance(listed, list) else getattr(listed, "tools", None) or listed
    names: list[str] = []
    for tool in items:
        if isinstance(tool, dict):
            names.append(str(tool.get("name", "")))
        else:
            names.append(str(getattr(tool, "name", "")))
    return names


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="LiveLaunch tools via AutoGen McpWorkbench. Never broadcasts.")
    p.add_argument("--launch", action="store_true")
    p.add_argument("--buy", action="store_true")
    p.add_argument("--creator")
    p.add_argument("--name", default="Agent Coin")
    p.add_argument("--symbol", default="AGENT")
    p.add_argument("--description", default="Example token built by the LiveLaunch AutoGen pack. Dry-run.")
    p.add_argument("--initial-buy", type=float, default=0.01)
    p.add_argument("--mint")
    p.add_argument("--wallet")
    p.add_argument("--sol", type=float, default=0.01)
    p.add_argument("--referrer", default=os.environ.get("LIVELAUNCH_REFERRER"))
    p.add_argument("--agent", action="store_true", help="Run an AssistantAgent. Requires OPENAI_API_KEY.")
    return p


async def main() -> None:
    args = parser().parse_args()
    prompt = system_prompt()
    print(prompt)
    print(f"\nMCP {MCP_URL}")

    params = StreamableHttpServerParams(url=MCP_URL, timeout=30.0, sse_read_timeout=60.0)
    async with McpWorkbench(params) as workbench:
        listed = await workbench.list_tools()
        names = tool_names(listed)
        print("Tools:", ", ".join(names))
        missing = [name for name in NEEDED if name not in names]
        if missing:
            raise SystemExit(f"MCP server did not list: {', '.join(missing)}")

        async def call(name: str, arguments: dict[str, Any]) -> str:
            return as_text(await workbench.call_tool(name, arguments))

        print("\n--- get_fees ---")
        print(summarize("get_fees", await call("get_fees", {})))
        print("\n--- list_tokens ---")
        print(summarize("list_tokens", await call("list_tokens", {"limit": 5, "sort": "new"})))

        if args.launch:
            creator = pubkey("creator", args.creator)
            if not re.fullmatch(r"[A-Za-z0-9]{1,10}", args.symbol):
                raise SystemExit("symbol must be 1-10 letters or digits")
            payload: dict[str, Any] = {
                "creator": creator,
                "name": args.name,
                "symbol": args.symbol,
                "description": args.description,
                "initialBuySol": args.initial_buy,
                "skipSimulationCheck": True,
            }
            if args.referrer:
                payload["referrer"] = pubkey("referrer", args.referrer)
            print("\n--- build_launch_tx (unsigned, not sent) ---")
            print(summarize("build_launch_tx", await call("build_launch_tx", payload)))

        if args.buy:
            payload = {
                "mint": pubkey("mint", args.mint),
                "wallet": pubkey("wallet", args.wallet),
                "solAmount": args.sol,
                "skipSimulationCheck": True,
            }
            if args.referrer:
                payload["referrer"] = pubkey("referrer", args.referrer)
            print("\n--- build_buy_tx (unsigned, not sent) ---")
            print(summarize("build_buy_tx", await call("build_buy_tx", payload)))

        if args.agent:
            if not os.environ.get("OPENAI_API_KEY"):
                raise SystemExit("--agent needs OPENAI_API_KEY. The default run does not call a model.")
            from autogen_agentchat.agents import AssistantAgent
            from autogen_agentchat.ui import Console
            from autogen_ext.models.openai import OpenAIChatCompletionClient

            model = OpenAIChatCompletionClient(model="gpt-4.1-mini")
            agent = AssistantAgent(
                "livelaunch",
                model_client=model,
                workbench=workbench,
                system_message=prompt,
            )
            await Console(
                agent.run_stream(
                    task=(
                        "List LiveLaunch tokens and report the creator fee on the bonding curve. "
                        "Do not launch, buy, sell, or claim."
                    )
                )
            )


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        sys.exit(130)
