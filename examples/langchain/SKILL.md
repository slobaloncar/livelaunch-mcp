# LiveLaunch skill for LangChain

Use the system prompt in [`../prompts/system.md`](../prompts/system.md) as the agent's system prompt. That file is the fee wording for every pack in this repo. Load it; do not retype the percentages.

## Connect

Remote MCP, stateless Streamable HTTP, no API key:

`https://livelaunch.fun/mcp`

```python
from langchain_mcp_adapters.client import MultiServerMCPClient

client = MultiServerMCPClient(
    {"livelaunch": {"transport": "http", "url": "https://livelaunch.fun/mcp"}}
)
tools = await client.get_tools()
```

`http` is the Streamable HTTP transport in `langchain-mcp-adapters`.

## Tools this pack calls

The live `tools/list` has 11 tools, in the [repo README](../../README.md#tools). This table is only what the example calls.

| Need | MCP tool | Notes |
| --- | --- | --- |
| List tokens | `list_tokens` | `limit`, `cursor`, `creator`, `sort` (`new`, `marketCap`, `progress`) |
| Fees | `get_fees` | Live new-launch config. No arguments. |
| Launch | `build_launch_tx` | Unsigned. Required: `creator`, `name`, `symbol`. First buy: `initialBuySol`. Optional `referrer`, `mint`. |
| Buy | `build_buy_tx` | Unsigned. Required: `mint`, `wallet`. `solAmount` is decimal SOL. Optional `referrer`. |

Sign locally. This pack does not broadcast. The end-to-end script that can send is [`../e2e`](../e2e).

## Run

```bash
pip install -r requirements.txt
python example.py
python example.py --launch --creator <PUBKEY> --symbol AGENT
python example.py --buy --mint <MINT> --wallet <PUBKEY> --sol 0.01
```

`--launch` and `--buy` build an unsigned transaction and stop. Pass a public key only.

`--agent` also runs a LangChain agent and needs `OPENAI_API_KEY`. The default command does not call a model.

ElizaOS (`plugin-livelaunch`) and Solana Agent Kit (`solana-agent-kit-plugin-livelaunch`) are separate npm packages. See the repo README.
