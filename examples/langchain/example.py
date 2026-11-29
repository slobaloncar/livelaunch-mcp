#!/usr/bin/env python3
"""LangChain prompt pack for LiveLaunch.

Connects to the public MCP server at https://livelaunch.fun/mcp with
langchain-mcp-adapters (Streamable HTTP, no API key). The default run lists
tokens and reads the fee schedule. --launch and --buy call the unsigned
transaction tools and do not broadcast.

The system prompt, including fees, is examples/prompts/system.md.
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

from langchain_mcp_adapters.client import MultiServerMCPClient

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


def unwrap(text: str) -> str:
    """LangChain returns MCP text as a JSON list of content blocks. Use the inner text."""
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        return text
    if isinstance(parsed, list) and parsed and all(isinstance(block, dict) and isinstance(block.get("text"), str) for block in parsed):
        return "\n".join(str(block["text"]) for block in parsed)
    return text


def summarize(name: str, text: str) -> str:
    text = unwrap(text)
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
        txs = data.get("transactions")
        if isinstance(txs, list):
            data["transactions"] = f"<{len(txs)} unsigned transactions, not sent>"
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


def index_tools(tools: list[Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for tool in tools:
        name = str(getattr(tool, "name", ""))
        out[name] = tool
        short = name.split("__")[-1]
        if short.startswith("livelaunch_"):
            short = short[len("livelaunch_") :]
        out.setdefault(short, tool)
    return out


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="LiveLaunch tools via LangChain MCP adapters. Never broadcasts.")
    p.add_argument("--launch", action="store_true", help="Build an unsigned launch transaction. Does not send.")
    p.add_argument("--buy", action="store_true", help="Build an unsigned buy transaction. Does not send.")
    p.add_argument("--creator", help="Launch creator public key.")
    p.add_argument("--name", default="Agent Coin")
    p.add_argument("--symbol", default="AGENT")
    p.add_argument("--description", default="Example token built by the LiveLaunch LangChain pack. Dry-run.")
    p.add_argument("--initial-buy", type=float, default=0.01, help="Creator first buy in SOL, inside the launch tx.")
    p.add_argument("--mint", help="Token mint for --buy.")
    p.add_argument("--wallet", help="Buyer public key for --buy.")
    p.add_argument("--sol", type=float, default=0.01, help="SOL to spend on --buy.")
    p.add_argument("--referrer", default=os.environ.get("LIVELAUNCH_REFERRER"), help="Referrer public key.")
    p.add_argument("--agent", action="store_true", help="Also run a LangChain agent. Requires OPENAI_API_KEY.")
    return p


async def main() -> None:
    args = parser().parse_args()
    prompt = system_prompt()
    print(prompt)
    print(f"\nMCP {MCP_URL}")

    client = MultiServerMCPClient(
        {
            "livelaunch": {
                "transport": "http",
                "url": MCP_URL,
            }
        }
    )
    tools = await client.get_tools()
    by_name = index_tools(list(tools))
    print("Tools:", ", ".join(sorted({str(getattr(t, "name", "")) for t in tools})))
    missing = [name for name in NEEDED if name not in by_name]
    if missing:
        raise SystemExit(f"MCP server did not list: {', '.join(missing)}")

    async def call(name: str, arguments: dict[str, Any]) -> str:
        result = await by_name[name].ainvoke(arguments)
        return as_text(result)

    print("\n--- get_fees ---")
    print(summarize("get_fees", await call("get_fees", {})))
    print("\n--- list_tokens ---")
    print(summarize("list_tokens", await call("list_tokens", {"limit": 5, "sort": "new"})))

    if args.launch:
        creator = pubkey("creator", args.creator)
        if not re.fullmatch(r"[A-Za-z0-9]{1,10}", args.symbol):
            raise SystemExit("symbol must be 1-10 letters or digits")
        if not (1 <= len(args.name) <= 32):
            raise SystemExit("name must be 1-32 characters")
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
        from langchain.agents import create_agent

        agent = create_agent("openai:gpt-4.1-mini", tools, system_prompt=prompt)
        result = await agent.ainvoke(
            {
                "messages": (
                    "List the LiveLaunch tokens and quote the creator fee on the bonding curve "
                    "from get_fees. Do not launch, buy, sell, or claim."
                )
            }
        )
        print("\n--- agent ---")
        print(result)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        sys.exit(130)
