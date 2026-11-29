#!/usr/bin/env python3
"""CrewAI prompt pack for LiveLaunch.

Connects to https://livelaunch.fun/mcp with crewai_tools.MCPServerAdapter
(transport "streamable-http", no API key). The default run lists tokens and
reads fees. --launch and --buy build unsigned transactions and do not broadcast.

The system prompt is examples/prompts/system.md.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path
from typing import Any

from crewai_tools import MCPServerAdapter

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


def tool_name(tool: Any) -> str:
    name = str(getattr(tool, "name", ""))
    short = name.split("__")[-1]
    if short.startswith("livelaunch_"):
        short = short[len("livelaunch_") :]
    return short or name


def call_tool(tool: Any, arguments: dict[str, Any]) -> str:
    """Call a CrewAI MCP tool.

    BaseTool.run validates against the schema and includes omitted optional
    fields as null. LiveLaunch rejects null for string fields, so drop them.
    """
    schema = getattr(tool, "args_schema", None)
    payload = arguments
    if schema is not None:
        payload = schema.model_validate(arguments).model_dump(exclude_none=True)
    return as_text(tool._run(**payload))


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="LiveLaunch tools via CrewAI MCPServerAdapter. Never broadcasts.")
    p.add_argument("--launch", action="store_true", help="Build an unsigned launch transaction. Does not send.")
    p.add_argument("--buy", action="store_true", help="Build an unsigned buy transaction. Does not send.")
    p.add_argument("--creator")
    p.add_argument("--name", default="Agent Coin")
    p.add_argument("--symbol", default="AGENT")
    p.add_argument("--description", default="Example token built by the LiveLaunch CrewAI pack. Dry-run.")
    p.add_argument("--initial-buy", type=float, default=0.01)
    p.add_argument("--mint")
    p.add_argument("--wallet")
    p.add_argument("--sol", type=float, default=0.01)
    p.add_argument("--referrer", default=os.environ.get("LIVELAUNCH_REFERRER"))
    p.add_argument("--agent", action="store_true", help="Run a CrewAI crew. Requires OPENAI_API_KEY.")
    return p


def main() -> None:
    args = parser().parse_args()
    prompt = system_prompt()
    print(prompt)
    print(f"\nMCP {MCP_URL}")

    server = {"url": MCP_URL, "transport": "streamable-http"}
    with MCPServerAdapter(server, connect_timeout=60) as tools:
        by_name = {tool_name(tool): tool for tool in tools}
        print("Tools:", ", ".join(sorted(by_name)))
        missing = [name for name in NEEDED if name not in by_name]
        if missing:
            raise SystemExit(f"MCP server did not list: {', '.join(missing)}")

        print("\n--- get_fees ---")
        print(summarize("get_fees", call_tool(by_name["get_fees"], {})))
        print("\n--- list_tokens ---")
        print(summarize("list_tokens", call_tool(by_name["list_tokens"], {"limit": 5, "sort": "new"})))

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
            print(summarize("build_launch_tx", call_tool(by_name["build_launch_tx"], payload)))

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
            print(summarize("build_buy_tx", call_tool(by_name["build_buy_tx"], payload)))

        if args.agent:
            if not os.environ.get("OPENAI_API_KEY"):
                raise SystemExit("--agent needs OPENAI_API_KEY. The default run does not call a model.")
            from crewai import Agent, Crew, Process, Task

            agent = Agent(
                role="LiveLaunch operator",
                goal="List tokens and report the creator fee from the LiveLaunch tools.",
                backstory=prompt,
                tools=list(tools),
                verbose=True,
            )
            task = Task(
                description=(
                    "Call the LiveLaunch tools to list tokens and read the fee schedule. "
                    "Do not launch, buy, sell, or claim."
                ),
                expected_output="The token list and the bonding-curve creator fee.",
                agent=agent,
            )
            crew = Crew(agents=[agent], tasks=[task], process=Process.sequential, verbose=True)
            print(crew.kickoff())


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(130)
