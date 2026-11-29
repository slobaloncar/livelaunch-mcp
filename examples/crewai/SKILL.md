# LiveLaunch skill for CrewAI

Use [`../prompts/system.md`](../prompts/system.md) as the agent backstory / system prompt. That file holds the fee wording. Do not retype the percentages.

## Connect

`MCPServerAdapter` speaks Streamable HTTP. The transport string is `streamable-http` (hyphen). No API key.

```python
from crewai_tools import MCPServerAdapter

server = {"url": "https://livelaunch.fun/mcp", "transport": "streamable-http"}
with MCPServerAdapter(server) as tools:
    agent = Agent(role="LiveLaunch operator", goal="...", backstory=open("../prompts/system.md").read(), tools=tools)
```

Keep the `with` block open while the crew runs. The adapter closes the MCP session on exit.

## Tools

The live `tools/list` has 11 tools, in the [repo README](../../README.md#tools). This table is only what the example calls.

| Need | MCP tool |
| --- | --- |
| List tokens | `list_tokens` |
| Fees | `get_fees` |
| Launch | `build_launch_tx` (unsigned; `initialBuySol` is the creator first buy; optional `referrer`) |
| Buy | `build_buy_tx` (unsigned; `solAmount` in SOL; optional `referrer`) |

This pack does not broadcast. Signing and sending, including the link-update message and the creator-fee claim, are in [`../e2e`](../e2e).

## Run

```bash
pip install -r requirements.txt
python example.py
```

`--agent` kicks off a crew and needs `OPENAI_API_KEY`. The default command only calls `list_tokens` and `get_fees`.

ElizaOS and Solana Agent Kit stay on npm: `plugin-livelaunch` and `solana-agent-kit-plugin-livelaunch`.
