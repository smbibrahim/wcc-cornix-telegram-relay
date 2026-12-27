# TradingView alert setup for the WCC Cornix relay

Create a strategy alert with **Order fills only**. Set the Webhook URL to:

```text
https://YOUR-RENDER-SERVICE.onrender.com/webhook
```

Set the alert dialog Message field to this exact JSON template:

```json
{"ticker":"{{ticker}}","price":"{{strategy.order.price}}","time":"{{timenow}}","order_id":"{{strategy.order.id}}","message":"{{strategy.order.alert_message}}"}
```

Use the Pine strategy's existing alert_message payload. Do not put TradingView placeholders inside Pine alert_message strings.

## Payload contract

Entry messages retain this order:

```text
WCC_LONG|<external TP percent>|<external SL percent>|<leverage>|<margin mode>|<entry multiplier>|<formatted long template>
WCC_SHORT|<external TP percent>|<external SL percent>|<leverage>|<margin mode>|<entry multiplier>|<formatted short template>
```

Margin mode is Isolated or Cross. Templates use ~ for line breaks and {margin}, {leverage}, {entry}, {tp}, {sl} placeholders.

Exit messages are WCC_CLOSE_LONG|/close BASE/QUOTE or WCC_CLOSE_SHORT|/close BASE/QUOTE.

Create one TradingView strategy alert per chart symbol, all targeting the same webhook URL. Configure Cornix to accept every intended USDT futures pair.

## Queue limitations

The queue and duplicate history are in memory and are lost on restart/deploy/crash. Run one service instance. Telegram sendMessage has no idempotency key, so an ambiguous network failure can cause a duplicate. HTTP 202 means queued in memory, not delivered. No webhook secret is configured as requested.
