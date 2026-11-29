# LiveLaunch skill for AutoGen

Use [`../prompts/system.md`](../prompts/system.md) as `system_message`. That file is the fee wording. Do not retype the percentages.

## Connect

`McpWorkbench` with `StreamableHttpServerParams`. No API key. The same params work with `mcp_server_tools` when you want a list of AutoGen tools instead of a workbench.

```python
from autogen_ext.tools.mcp import McpWorkbench, StreamableHttpServerParams

params = StreamableHttpServerParams(url="https://livelaunch.fun/mcp")
async with McpWorkbench(params) as workbench:
    tools = await workbench.list_tools()
    result = await workbench.call_tool("get_fees", {})
```

Install with `pip install -r requirements.txt` (`autogen-agentchat` and `autogen-ext[mcp]`).

## Tools

The live `tools/list` has 11 tools, in the [repo README](../../README.md#tools). This table is only what the example calls.

| Need | Call |
| --- | --- |
| List tokens | `workbench.call_tool("list_tokens", {"limit": 5, "sort": "new"})` |
| Fees | `workbench.call_tool("get_fees", {})` |
| Launch | `workbench.call_tool("build_launch_tx", {...})` — unsigned. `initialBuySol` is the first buy. Optional `referrer`. |
| Buy | `workbench.call_tool("build_buy_tx", {"mint", "wallet", "solAmount"})` — unsigned. Optional `referrer`. |

Do not send the unsigned transaction back to the MCP server. Broadcast with your own RPC, or use [`../e2e`](../e2e), which sends only when you pass `--send`.

## Run

```bash
python example.py
```

`--agent` needs `OPENAI_API_KEY` and runs `AssistantAgent` with this workbench. The default command does not call a model.

ElizaOS (`plugin-livelaunch`) and Solana Agent Kit (`solana-agent-kit-plugin-livelaunch`) are npm packages linked from the repo README.
