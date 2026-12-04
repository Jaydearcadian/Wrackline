# Raw evidence.sh outputs

> The unedited readback of the post-audit Cleara and Talos runs.

Generated from [`docs/evidence/post-audit/run-1b-cleara.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/post-audit/run-1b-cleara.txt), [`docs/evidence/post-audit/run-2b-talos.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/post-audit/run-2b-talos.txt) at [`3725f67`](https://github.com/Jaydearcadian/Wrackline/tree/3725f67aca107c2b218ce78dc92f2d83b28a3737) (devtools-webapp, 2026-12-04).

The unedited output of `script/evidence.sh` for the post-audit Cleara and Talos runs. The script reads every hop back from the chains and exits 0 only if every gating row verifies. `NOTE` rows never gate. Re-run it with the command on [Post-audit runs](post-audit.md#reproduce).

## run-1b-cleara.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/post-audit/run-1b-cleara.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-04T17:46:01Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (sepolia) RPC chain id              11155111
OK         0 Lasna RPC chain id                         5318007
OK         0 Base Sepolia RPC chain id                  84532
OK         1 origin tx (sepolia, chain 11155111)        success, block 12270860
OK           origin event emitted                       by 0x52ee91df05783b31d5a12a8636c350499fab4316, key 0x59a1bebd62f6.., log index 185
OK           emitter is one of the watch's origins      0x52ee91df05783b31d5a12a8636c350499fab4316 on chain 11155111, topic 0xd06c6eeb16..
OK           ORIGIN                                     REAL ORIGIN (CLEARA_ADAPTER recorded in origins/deployments/live.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 11155111, 0x52ee91df05783b31d5a12a8636c350499fab4316, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x59a1bebd62f6.., chain 11155111, origin tx, log index 185)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67418014
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0xef929380481f.. key 0x9584e04f2c06.. topic0 0xd06c6eeb16.., origin amount 340000000000000000000000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(11155111, emitter, origin tx, log 185)
OK           proof's key id is this origin's key        keyIdOf(11155111, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0xd06c6eeb16..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67422331
OK           release came after the proof               block 67422331 >= callback block 67418014
OK           Wracklined receipt from the gate           commitment 0xa643e1700574.. event 0xef929380481f..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x798f07d29c8913266d2ab58f8bcca2e58bc4a271  payout 1500000
OK           origin amount reported                     340000000000000000000000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(11155111, emitter, origin tx, log 185)
OK           commitment and proof share the key         keyId 0x9584e04f2c06..
OK           commitment id is this origin's key         commitmentIdOf(11155111, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0000000000..)
OK           state delta (beneficiary balance)          +1500000  (7100000 -> 8600000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2
OK           watch points at this gate                  0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07

ORIGIN: REAL ORIGIN (CLEARA_ADAPTER recorded in origins/deployments/live.env)
RESULT: every hop verified from chain state.
```

## run-2b-talos.txt

[Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/post-audit/run-2b-talos.txt)

```text
# Wrackline evidence readback
# generated: 2026-12-04T17:36:42Z   origin: decided from chain state (see the ORIGIN row and the last line)
# RPCs: sepolia https://ethereum-sepolia-rpc.publicnode.com  base https://sepolia.base.org  lasna https://lasna-rpc.rnk.dev

STATUS     HOP                                          READBACK
------     ---                                          --------
OK         0 origin (base) RPC chain id                 84532
OK         0 Lasna RPC chain id                         5318007
OK         1 origin tx (base, chain 84532)              success, block 67418168
OK           origin event emitted                       by 0x3e371d82d91c9919a41d3e371edf711acf207efe, key 0x0504e6cee1cf.., log index 30
OK           emitter is one of the watch's origins      0x3e371d82d91c9919a41d3e371edf711acf207efe on chain 84532, topic 0x0f94649b9b..
OK           ORIGIN                                     REAL ORIGIN (TALOS_VAULT recorded in origins/deployments/live.env)
OK         2 reactive tx (Lasna 5318007)                success
OK           watch Seen this origin tx                  Seen(chain 84532, 0x3e371d82d91c9919a41d3e371edf711acf207efe, txHash = origin tx)
OK           watch Requested a callback for it          Requested(key 0x0504e6cee1cf.., chain 84532, origin tx, log index 30)
OK           CallbackRequest emitted by system contract 1 request(s)
NOTE       3 system contract getCallbacks record        empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy. The docs say empty means 'not recorded yet'. Delivery is proven by the proxy row below.
OK         4 callback tx (Base Sepolia 84532)           success, block 67418175
OK           delivered through the callback proxy       to proxy 0x476F44b11F5C942c58f4c8E3d0300E5710743585, deliverCallback(0x8d1f0fa1), sent by 0xf9f61c1d3325e2d4abb55dd9e0db84f7a0d914b0, tx gas limit 400000
OK           Proven event from the gate                 event 0xdc36c6375e77.. key 0xc328a944c7f8.. topic0 0x0f94649b9b.., origin amount 114000000
OK           proof names the origin tx we cited         matches
OK           proof's event id is this origin log        eventIdOf(84532, emitter, origin tx, log 30)
OK           proof's key id is this origin's key        keyIdOf(84532, emitter, key)
OK           proof's outcome (topic0) is the origin event's 0x0f94649b9b..
OK           the gate holds the proof now               routed(eventId) = true
OK         5 release tx (Base Sepolia 84532)            success, block 67418511
OK           release came after the proof               block 67418511 >= callback block 67418175
OK           Wracklined receipt from the gate           commitment 0xb6eaf5237e22.. event 0xdc36c6375e77..
OK           beneficiary / token / payout               0x1d771ec828755949f4d3701647667f1f17051239  token 0x798f07d29c8913266d2ab58f8bcca2e58bc4a271  payout 1000000
OK           origin amount reported                     114000000 (origin units, NOT the payout)
OK           direct delivery                            true: beneficiary was paid in this tx
OK           receipt names the origin tx we cited       matches
OK           release used the proof from hop 4          same eventId
OK           event id is this origin log                eventIdOf(84532, emitter, origin tx, log 30)
OK           commitment and proof share the key         keyId 0xc328a944c7f8..
OK           commitment id is this origin's key         commitmentIdOf(84532, emitter, key, sponsor 0xe2959b9fe3a896545e0e19b254fd42c4f63abf6e, topic 0x0f94649b9b..)
OK           state delta (beneficiary balance)          +1000000  (6100000 -> 7100000)  equals the receipt's payout
OK         6 gate trusts exactly this watch             0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2
OK           watch points at this gate                  0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07

ORIGIN: REAL ORIGIN (TALOS_VAULT recorded in origins/deployments/live.env)
RESULT: every hop verified from chain state.
```

## Pre-audit outputs

The same tool's output for the pre-audit runs, on GitHub:

- [`docs/evidence/failure-event-1.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/failure-event-1.txt)
- [`docs/evidence/failure-event-3.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/failure-event-3.txt)
- [`docs/evidence/run-1-cleara.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/run-1-cleara.txt)
- [`docs/evidence/run-2-talos.txt`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/evidence/run-2-talos.txt)
