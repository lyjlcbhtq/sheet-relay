# Sheet Relay

Sheet Relay is a campus stock exchange for unused paper and board. A studio posts a finite lot. Another studio requests whole sheets of a specified material and size. A stockroom attendant reserves a quantity, records collections and releases holds or returns unused stock.

## Try the exchange

[Open Sheet Relay](https://lyjlcbhtq.github.io/sheet-relay/)

![A stockroom desk matches surplus sheets and tracks what actually changes hands.](media/sheet-relay-cover.png)

Serve the directory with `python -m http.server 8080` and open `http://localhost:8080/`. The app uses the browser's native JavaScript module loader and stores the desk locally. It has no server-side service, API credentials, analytics or external assets.

The **Practice desk** includes fictional records. **My stockroom** starts empty and keeps a separate ledger. Use studio or group names for the donor and recipient. Other tabs on the same browser see saved changes. A named Web Lock serializes movement entries across those tabs. An explicitly labelled session-only desk is available if safe local persistence is unavailable at startup. If storage fills up while you are using a saved ledger, the desk rejects the movement and lets you retry. Other tabs continue to see the last saved balance.

1. On the practice desk, select **Critique mounts**. The Photo club accepts 240 × 180 mm mount board and allows a quarter-turn.
2. Reserve three **Marigold mounts** from the Screen room. The stock is 180 × 240 mm. The ticket holds three sheets and the at-risk area remains zero.
3. Collect two sheets. The receiving studio now holds 864 cm² of stock marked for recycling. One sheet is still reserved.
4. Return one collected sheet and release the remaining hold. One sheet remains with the receiving studio, representing 432 cm². Three units of the original request are open again.
5. Reserve and collect one **Ivory mounts** sheet. The total now shows two net sheets collected and 432 cm² of at-risk stock. The second donor selected storage as its intended destination.
6. Download the movement audit to reconcile each positive or negative area contribution. The CSV includes ticket, lot and request references, timestamps, material, sheet dimensions, declared destination, quantities and the running balance in square millimetres.

## Rethinking Waste

Usable rectangular stock can reach a studio's recycling bin while a nearby group needs sheets of the same grade and size. The desk matches those groups before disposal. Its reported metric is the area of net collected sheets whose donor declared recycling as the alternative, using measured width × height × quantity. Reservations add zero, collections add area and returns reverse it. The practice data demonstrate the calculation. A campus pilot could label lots, reconcile pickup slips against this audit and weigh recycling bins on comparable studio days to assess actual disposal.

## Implementation and tests

The ledger replays bounded, validated events. Inventory and demand balance independently across partial reservations, collections, returns and releases. Matches require the exact material and whole-sheet dimensions, plus an allowed quarter-turn when needed. The desk rejects transfers within the same studio. Matching lists prioritize eligible lots marked for recycling.

Run `node --test ledger.test.mjs app.test.mjs` for the event model, 18 generated movement histories and simulated storage errors. With Python Playwright and Chrome installed, run `python browser_test.py` for real browser coverage of the forms, ticket actions, CSV contents, reload recovery, concurrent requests, corrupt storage and mobile widths.

The prototype is designed for an attendant's shared stockroom device. A multi-site deployment would need shared persistence, authenticated attendants and a physical handoff confirmation. The current ledger can be edited by its device owner.

## Credits

This project was created for Arbiter Hacks V1 using substantial OpenAI Codex assistance for design, implementation, tests, documentation and the demo. The sample studios and transactions are fictional. The walkthrough records the working application in Chrome, with English open captions and locally synthesized Microsoft Zira narration.
