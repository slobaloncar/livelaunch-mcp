# LiveLaunch skill for the OpenAI Agents SDK

Use [`../prompts/system.md`](../prompts/system.md) as the `Agent` instructions. That file is the fee wording. Do not retype the percentages.

## Connect

`MCPServerStreamableHttp` points at the public server. No API key on the LiveLaunch side. The model key is only used if you run the agent.

```python
from agents import Agent
from agents.mcp import MCPServerStreamableHttp

async with MCPServerStreamableHttp(
    name="LiveLaunch",
    params={"url": "https://livelaunch.fun/mcp", "timeout": 30},
) as server:
    agent = Agent(name="LiveLaunch", instructions=open("../prompts/system.md").read(), mcp_servers=[server])
```

## Tools the example calls directly

The live `tools/list` has 11 tools, in the [repo README](../../README.md#tools). This table is only what the example calls.

| Need | `server.call_tool` |
| --- | --- |
| List tokens | `("list_tokens", {"limit": 5, "sort": "new"})` |
| Fees | `("get_fees", {})` |
| Launch | `("build_launch_tx", {"creator", "name", "symbol", "initialBuySol", "referrer"})` |
| Buy | `("build_buy_tx", {"mint", "wallet", "solAmount", "referrer"})` |

Both build tools return an unsigned base64 versioned transaction. Sign it locally. This pack does not broadcast. [`../e2e`](../e2e) sends only with `--send`, through your RPC, and still passes `referrer` at build time.

## Run

```bash
pip install -r requirements.txt
python example.py
```

`--agent` needs `OPENAI_API_KEY`. The default command calls `list_tools`, `list_tokens`, and `get_fees` only.

ElizaOS and Solana Agent Kit are the npm packages `plugin-livelaunch` and `solana-agent-kit-plugin-livelaunch`.
